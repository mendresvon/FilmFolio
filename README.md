# FilmFolio

> A movie manager built for staying connected across distance.

When I left the Philippines to study in Taiwan, my little sister was three years old. She is turning eight this year. I do not get to go home often, but whenever I return, watching movies is one of our favorite things to do together.

I built FilmFolio for her—a place where we can discover movies, save the ones we want to watch, and keep track of the films we have shared.

## What it does

- **Discover movies** through search powered by [The Movie Database (TMDB)](https://www.themoviedb.org/).
- **Create and manage watchlists** for movies we want to watch together.
- **Keep the experience responsive** with debounced search, optimistic updates, and a mobile-friendly interface.
- **Protect user accounts** with JWT authentication, bcrypt password hashing, request validation, and environment-based configuration.

## Why I built it

FilmFolio started as a personal problem rather than a technical exercise: distance makes it easy to lose track of the small things you share with someone.

The app gave me a reason to design a complete product around a real relationship. The engineering came afterward—building a reliable API, adding caching, containerizing the services, and deploying the system to the cloud.

## Architecture

FilmFolio is organized as a React frontend and an Express backend connected through a REST API.

- **Frontend:** React with Vite, React Router, Axios, Framer Motion, and Tailwind CSS
- **Backend:** Node.js with Express 5.1, Mongoose, JWT, bcryptjs, and express-validator
- **Data:** MongoDB Atlas for application data; TMDB for movie metadata
- **Caching:** Redis with a cache-aside strategy and a one-hour TTL; requests fall back to TMDB when cached data is unavailable
- **Deployment:** Docker and GitHub Actions for CI/CD; backend deployed to Google Cloud Run in `asia-east1`, with the frontend deployed on Vercel

## Engineering highlights

### Cache-aside movie search

Movie search results are checked in Redis before the application calls TMDB. Successful responses are cached for one hour, reducing repeated external requests. If Redis is unavailable, the backend continues by requesting the data directly from TMDB.

### Search and interface performance

The frontend debounces search input so it does not issue a request for every keystroke. A Playwright benchmark found that the 500 ms debounce cuts search requests by 81% for slow typists and 85.8% overall ([method and results](benchmarks/debounce/REPORT.md)). Optimistic updates make watchlist interactions feel immediate while the backend processes the request.

### Authentication and security

- Stateless JWT authentication
- Password hashing with bcryptjs
- Request validation with express-validator
- CORS protection
- Environment variables for secrets and deployment configuration

### Cloud delivery

The services are containerized with Docker. GitHub Actions builds images tagged with the commit SHA and deploys the backend to Cloud Run, giving the project a repeatable path from code change to production deployment.

## Repository structure

This repository connects the application’s two main services as Git submodules:

- [`frontend/`](https://github.com/mendresvon/filmfolio-frontend) — React single-page application
- [`backend/`](https://github.com/mendresvon/filmfolio-backend) — Express REST API
- `.gitmodules` — submodule configuration

## Getting started

### Prerequisites

- Node.js 24 LTS. The frontend and backend `.nvmrc` files specify the tested version.
- A MongoDB instance, local or hosted
- A Redis instance (optional; the backend falls back to direct TMDB requests)
- A [TMDB API key](https://www.themoviedb.org/settings/api)

### Clone the project

```bash
git clone --recurse-submodules https://github.com/mendresvon/FilmFolio.git
cd FilmFolio
```

### Run the backend

```bash
cd backend
npm ci
```

Create a `.env` file:

```env
PORT=3001
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_jwt_secret_key
TMDB_API_KEY=your_tmdb_api_key
REDIS_URL=your_redis_url
```

Then start the development server:

```bash
npm run dev
```

### Run the frontend

In a second terminal:

```bash
cd frontend
npm ci
npm run dev
```

The development servers run at:

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:3001`

Vite forwards `/api` requests to the local backend. Set `VITE_API_URL` in `frontend/.env.local` to use a different API. Include `/api` at the end of the URL.

The [public app](https://filmfolio-mu.vercel.app/) uses the production API. For Vercel preview builds, use a separate staging API.

## Roadmap

- User reviews and ratings
- Personalized movie recommendations
- Social sharing for watchlists
- Progressive Web App support

## License

This project is licensed under the ISC License.

## Built by

[Von Breznev A. Mendres](https://github.com/mendresvon)
