# FilmFolio search debounce: measured request reduction

**Result:** the shipped debounce cuts movie-search API requests by **81 to 89%, depending on typing speed**. That is **85.8% overall**, and **81.1% for the slowest profile**, which is the conservative figure. The lowest single run was 79.8%.

## What the app does (filmfolio-frontend @ 855ca8b)
- The search box is on `src/pages/WatchlistDetailPage.jsx`, route `/watchlist/:id`, and requires auth.
- `useDebounce(searchTerm, 500)` in `src/hooks/useDebounce.js` is a trailing `setTimeout` debounce. **The delay is 500 ms, not 300 ms.**
- `searchTerm = searchQuery.trim()`. An empty term never sends a request. Whitespace-only edits (such as typing a space) don't change the term, so they don't send a request in either build. There is no minimum-length guard: "up" searches.
- A request goes to `GET /api/movies/search?query=…&page=1` when the debounced term equals the current term. Each new term aborts the previous in-flight request with an `AbortController`.

## Method
- Both builds are production `vite build` output served with `vite preview` (no StrictMode double effects).
  - **A** is the app as shipped (debounced).
  - **B** is the same code with `useDebounce(...)` replaced by `searchTerm`. This is a two-line patch in `nodebounce.patch`, so B sends a request on every change.
- Playwright (Chromium headless) sets a fake unexpired JWT in `localStorage` and mocks every `/api/**` route. The search mock returns 2 fake movies after 120 ms of latency. **Requests are counted in the route handler**, so a request counts as soon as the browser issues it, even if the app aborts it later.
- **Query set:** 25 titles, from "up" to "everything everywhere all at once". Three of them include a typo followed by Backspace corrections. That is 297 keystrokes per pass.
- **Typing model** (seeded Mulberry32):
  - Log-normal inter-key delay (σ=0.4) around a target mean of 80, 150 or 250 ms.
  - After a space, a 20% chance of an extra 200 to 700 ms pause.
  - A 250 to 600 ms pause before a correcting Backspace.
- **Between queries:** a 1.5 s pause to read results, then select-all + Backspace, then a 0.8 s pause.
- **Runs:** 3 profiles × 3 seeds × 2 conditions = 18 runs. A and B use the same seed, so their key timing is identical.
- **Measured inter-key gaps** include Playwright's per-key overhead and the hesitation pauses. They averaged 115, 192 and 284 ms for the three profiles.

## Results (sum of 3 seeds × 25 queries per profile)
| Profile (target / measured mean gap) | A: debounced | B: no debounce | Reduction | Per-seed |
|---|---|---|---|---|
| fast (80 / 115 ms)    |  90 |  811 | **88.9%** | 89.6 / 88.9 / 88.2 |
| medium (150 / 192 ms) | 103 |  815 | **87.4%** | 86.8 / 86.8 / 88.6 |
| slow (250 / 284 ms)   | 154 |  816 | **81.1%** | 82.4 / 79.8 / 81.3 |
| **overall**           | 347 | 2442 | **85.8%** | |

Requests per query fall from about 10.9 to 1.2 (fast), 1.4 (medium) and 2.1 (slow).

**Every run in both conditions sent a request for the final query term (25/25),** so the debounce never dropped the search the user actually wanted.

## Caveats
- **Slow typists see a smaller reduction.** With a 500 ms window, any pause of 500 ms or more (word recall, noticing a typo) sends a request for the partial term. Slow runs averaged 2.05 requests per query, against 1.2 for fast runs. A 300 ms window would fire on even more of these pauses, so the reduction would be smaller still. Expect less than 80% for very slow or hunt-and-peck typists.
- **Lab measurement, not production telemetry.** The numbers come from synthetic typing on a fixed query set, not real-user traffic. Paste-to-search, autocomplete and IME input (for example Chinese) would behave differently.
- **"Requests" means frontend → backend calls.** In B, 8 to 78% of requests (rising with typing speed) were aborted mid-flight. The backend still receives them, and an aborted request may or may not reach TMDB depending on timing. The backend's Redis cache would also absorb some of B's repeated prefix queries before they reach TMDB. So the reduction in actual TMDB calls is not measured here.
- **The baseline is the app without its debounce.** The text-input logic is otherwise unchanged: trim, skip empty terms, abort stale requests. A naive implementation that also fired on whitespace changes would make the reduction look larger. This benchmark doesn't count that.

## Files
- `bench/run.mjs`: a single run (`node run.mjs <A|B> <fast|medium|slow> <seed> <outDir>`, with A on :4173 and B on :4174).
- `bench/run-all.sh`: the full matrix.
- `bench/aggregate.mjs`: builds `summary.json`, `summary.csv` and `per-query.csv`.
- `raw/*.json`: per-run data with per-query request counts, the requested terms and measured key-gap stats.
- `nodebounce.patch`: the condition-B patch.
- `summary.json`, `summary.csv`, `per-query.csv`: aggregated results.
- `run-all.log`: console output of the full run.

## Reproduce
1. Clone `filmfolio-frontend` twice, at commit 855ca8b. Apply `nodebounce.patch` to the second copy.
2. In each copy, run `npm ci && npx vite build`. Serve the shipped copy with `npx vite preview --port 4173` and the patched copy with `npx vite preview --port 4174`.
3. In `bench/`, run `npm ci && npx playwright install chromium`, then `./run-all.sh` and `node aggregate.mjs`.

No real backend is needed. Every `/api/**` call is mocked in the browser.
