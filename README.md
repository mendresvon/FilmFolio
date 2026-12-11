# FilmFolio

A movie watchlist app with TMDB search, built so my sister and I stop losing track of what we want to watch together.

[Live](https://filmfolio-mu.vercel.app/) · [Demo](https://youtu.be/T5hhrOQvQP8) · [Portfolio](https://von-mendres-portfolio.vercel.app/#work)

![FilmFolio landing page with its login card over a wall of movie posters](docs/screenshot.jpg)

## Context

My baby sister was 3 when I moved to Taiwan in November 2022, and watching movies together has been one of our favorite things since she was little. She always says, "Kuya Von, let's watch this when you come back" (Kuya means older brother). Those titles used to go into a notepad. FilmFolio replaces it: search TMDB, save a movie to a named list, and see the poster instead of a line of text.

The app is deliberately small: accounts, watchlists and search. It also gave me a real project to practice full-stack architecture, caching and cloud deployment end to end, so most of the engineering went into the API, the cache and the deploy pipeline.

## How it works

```mermaid
flowchart LR
    UI["React SPA<br/>(Vercel)"] -->|"JWT, REST"| API["Express API<br/>(Cloud Run, asia-east1)"]
    API --> DB[("MongoDB Atlas<br/>users, watchlists")]
    API -->|"search, 1 h TTL"| R[("Redis")]
    API -->|"cache miss or Redis down"| TMDB["TMDB API"]
```

1. The user registers or logs in. The API hashes passwords with bcryptjs and returns a JWT that expires after 5 hours. The client keeps it in `localStorage` and signs out when it expires.
2. On a watchlist page, the search box waits for a 500 ms pause in typing, then calls `GET /api/movies/search`. The API checks Redis, calls TMDB on a miss, and caches the trimmed result (id, title, poster path, release date) for one hour.
3. Adding a movie stores its TMDB id, title and poster path inside the watchlist document, so a list renders without calling TMDB again.

## Engineering notes

**Debounced search, measured.** The 500 ms trailing debounce keeps per-keystroke requests from reaching the API. Each new term also aborts the previous request, but that only discards stale responses: an aborted request has usually reached the backend already. I tested it with Playwright on production builds with and without the debounce, using 25 queries, three typing speeds and three seeds. It cut search requests by 85.8% overall and by 81.1% for the slowest typists, and every run still sent the final search term. Slow typists gain less because any pause over 500 ms fires a request for a partial term. These are lab numbers from synthetic typing, not production traffic. Method, raw data and caveats: [benchmarks/debounce/REPORT.md](benchmarks/debounce/REPORT.md).

**Redis cache-aside that fails open.** Search results are keyed by page and lowercased query and expire after an hour. The Redis client uses a 5 s connect timeout and a 3 s command timeout, so when Redis is unreachable a search falls through to TMDB instead of failing. The client stops reconnecting after two retries, so after an outage longer than about a second, an instance runs without the cache, and with per-instance rate limits, until it restarts. A cached entry that fails validation is deleted and treated as a miss. TMDB calls are aborted after 7 s and return `504`, while other TMDB failures return `502`. The trade-off is that cached results can be up to an hour old, which is fine for movie metadata.

**Atomic watchlist writes.** The add route first reads the list to return clear errors, but the write itself is one `findOneAndUpdate`, whose filter requires that the list belongs to the user, does not already contain the movie (`$ne`) and has fewer than 500 movies, and its update is a `$push`. Two concurrent adds of the same movie cannot both succeed, and there is no read-modify-write window. Removal is a single `$pull`.

**Deploys only shift traffic after a health check.** Every pull request runs the tests and boots the Docker image against a `mongo:8` container. On `main`, Cloud Build builds an image tagged with the commit SHA, and Cloud Run deploys it as a tagged revision with no traffic. The job then calls `/api/keep-alive`, which returns 200 only once MongoDB is connected, and moves 100% of traffic only if that passes. GitHub authenticates to Google Cloud with Workload Identity Federation, with the older service-account key kept as a fallback during the migration.

**Rate limits that survive a Redis outage.** Login and registration allow 10 attempts per IP every 15 minutes, and search allows 60 requests per user per minute. Counters are incremented with a Lua script in Redis, so they are shared across Cloud Run instances. If Redis is down, each instance falls back to its own in-memory counter, which makes the limit looser but keeps it in place.

## Project layout

```
FilmFolio/
  frontend/     submodule: React 19 + Vite client (filmfolio-frontend)
  backend/      submodule: Express 5 + Mongoose API (filmfolio-backend)
  benchmarks/
    debounce/   Playwright harness, raw runs and report for the search debounce
  docs/         README screenshot
```

Each submodule has its own README, tests and history: [filmfolio-frontend](https://github.com/mendresvon/filmfolio-frontend) and [filmfolio-backend](https://github.com/mendresvon/filmfolio-backend).

## Running locally

Requires Node.js 24, MongoDB, and a [TMDB API key](https://www.themoviedb.org/settings/api). Redis is optional.

```bash
git clone --recurse-submodules https://github.com/mendresvon/FilmFolio.git
cd FilmFolio/backend
npm ci
```

Create `backend/.env`:

```env
PORT=3001
MONGO_URI=mongodb://localhost:27017/filmfolio
JWT_SECRET=change-me
TMDB_API_KEY=your_tmdb_key
REDIS_URL=redis://localhost:6379
```

```bash
npm run dev                 # API on http://localhost:3001

# second terminal
cd FilmFolio/frontend
npm ci
npm run dev                 # app on http://localhost:5173
```

Vite proxies `/api` to the local backend. Run `npm test` in either submodule for its tests.

## Status & boundaries

- **Working and deployed.** The frontend is live on Vercel and the API on Cloud Run. The backend has 71 tests and the frontend has 7.
- **One owner per list.** Watchlists belong to a single account. There is no sharing or collaboration yet.
- **Changes wait for the server.** Adding or removing a movie updates the list after the API confirms it. The UI does not update optimistically.
- **Redis reconnects only on restart.** See the cache note above. Search keeps working, but a long Redis outage leaves an instance without the cache until Cloud Run replaces it.
- **Token in `localStorage`.** This is simple, but it leaves the JWT readable by any script running on the page. There is no refresh token, so users log in again after 5 hours.
- **No frontend CI.** Vercel builds the frontend. Its lint and tests run locally only.
- **Next:** a discovery feed for my sister, so she can browse instead of searching by title.
