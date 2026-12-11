// FilmFolio search-debounce benchmark.
// Types a fixed query set into the WatchlistDetailPage search box with seeded,
// human-like timing and counts GET /api/movies/search requests (Playwright route mock).
//
// Usage: node run.mjs <condition A|B> <profile fast|medium|slow> <seed> <outDir>
//   A = shipped build (useDebounce(searchTerm, 500)) served on :4173
//   B = same build with debounce removed (see ../nodebounce.patch) served on :4174
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const [condition, profileName, seedArg, outDir] = process.argv.slice(2);
const PORTS = { A: 4173, B: 4174 };
const PROFILES = { fast: 80, medium: 150, slow: 250 }; // mean inter-key delay, ms
const meanDelay = PROFILES[profileName];
const seed = Number(seedArg);
if (!PORTS[condition] || !meanDelay || !Number.isFinite(seed)) {
  console.error("bad args");
  process.exit(1);
}

// "\b" = Backspace. Typo-and-correct cases mimic a user hitting a wrong key and fixing it.
const QUERIES = [
  "up",
  "her",
  "jaws",
  "alien",
  "dune",
  "parasite",
  "inception",
  "interstellar",
  "the matrix",
  "spirited away",
  "the dark knight",
  "pulp fiction",
  "la la land",
  "the godfather",
  "whiplash",
  "toy story",
  "the lord of the rings",
  "everything everywhere all at once",
  "intersr\btellar",            // typo + 1 backspace
  "the shawshenk\b\bank redemption", // typo + 2 backspaces
  "goodfelas\b\blas",           // typo + 2 backspaces
  "your name",
  "blade runner 2049",
  "mad max fury road",
  "amelie",
];

// Mulberry32 seeded PRNG.
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(seed * 1000 + Object.keys(PROFILES).indexOf(profileName));
function gauss() {
  let u = 0; while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}
// Log-normal inter-key delay with the given mean (sigma 0.4 => ~±40% jitter, right-skewed).
const SIGMA = 0.4;
function keyDelay() {
  const mu = Math.log(meanDelay) - (SIGMA * SIGMA) / 2;
  return Math.max(25, Math.exp(mu + SIGMA * gauss()));
}
// Hesitations: after a space, 20% chance of an extra 200 to 700 ms pause (word recall);
// before a correcting Backspace, a 250 to 600 ms "notice the typo" pause.
const wordPause = () => (rand() < 0.2 ? 200 + rand() * 500 : 0);
const typoPause = () => 250 + rand() * 350;

const RESULT_WAIT_MS = 1500;   // user reads results after finishing a query
const CLEAR_PAUSE_MS = 800;    // pause after clearing before the next query
const MOCK_LATENCY_MS = 120;   // fake backend latency

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Fake HS256-shaped JWT (signature never verified client-side).
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ user: { id: "bench-user" }, exp: Math.floor(Date.now() / 1000) + 86400 })}.sig`;

const browser = await chromium.launch();
const context = await browser.newContext();
await context.addInitScript((t) => localStorage.setItem("token", t), token);
const page = await context.newPage();

let currentQuery = null;
const searchLog = []; // every search request issued
let aborted = 0;

await page.route("**/api/**", async (route) => {
  const url = new URL(route.request().url());
  if (url.pathname.endsWith("/movies/search")) {
    searchLog.push({ queryIdx: currentQuery, q: url.searchParams.get("query"), t: Date.now() });
    await sleep(MOCK_LATENCY_MS);
    try {
      await route.fulfill({
        status: 200,
        headers: { "x-total-pages": "1", "access-control-expose-headers": "x-total-pages" },
        contentType: "application/json",
        body: JSON.stringify([
          { id: 1, title: "Fake Movie One", posterPath: null },
          { id: 2, title: "Fake Movie Two", posterPath: null },
        ]),
      });
    } catch { /* request was aborted by the app's AbortController */ }
    return;
  }
  if (/\/watchlists\/[^/]+$/.test(url.pathname)) {
    return route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({ _id: "bench", name: "Bench List", description: "", movies: [] }),
    });
  }
  return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
});
page.on("requestfailed", (req) => { if (req.url().includes("/movies/search")) aborted++; });

await page.goto(`http://localhost:${PORTS[condition]}/watchlist/bench`);
const input = page.getByRole("textbox", { name: "Search movies" });
await input.waitFor();
await input.click();

const perQuery = [];
const gaps = [];
for (let i = 0; i < QUERIES.length; i++) {
  currentQuery = i;
  const before = searchLog.length;
  const keys = [...QUERIES[i]];
  let lastKeyAt = null;
  for (let k = 0; k < keys.length; k++) {
    const ch = keys[k];
    if (k > 0) {
      let d = keyDelay();
      if (keys[k - 1] === " ") d += wordPause();
      if (ch === "\b" && keys[k - 1] !== "\b") d += typoPause();
      await sleep(d);
    }
    const now = Date.now();
    if (lastKeyAt !== null) gaps.push(now - lastKeyAt);
    lastKeyAt = now;
    if (ch === "\b") await page.keyboard.press("Backspace");
    else await page.keyboard.type(ch);
  }
  const finalValue = await input.inputValue();
  await sleep(RESULT_WAIT_MS);
  // Clear: select-all + delete (empty query never triggers a request in either build).
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await sleep(CLEAR_PAUSE_MS);
  const reqs = searchLog.slice(before);
  perQuery.push({
    idx: i,
    query: QUERIES[i].replace(/\x08/g, "⌫"),
    finalValue,
    keystrokes: keys.length,
    requests: reqs.length,
    requestedTerms: reqs.map((r) => r.q),
  });
}

await browser.close();

gaps.sort((a, b) => a - b);
const result = {
  condition, profile: profileName, meanDelayTargetMs: meanDelay, seed,
  totalRequests: searchLog.length,
  totalKeystrokes: perQuery.reduce((s, q) => s + q.keystrokes, 0),
  abortedRequests: aborted,
  queriesWithFinalResultRequest: perQuery.filter((q) => q.requestedTerms.at(-1) === q.finalValue.trim()).length,
  measuredInterKeyMs: {
    mean: Math.round(gaps.reduce((s, g) => s + g, 0) / gaps.length),
    p50: gaps[Math.floor(gaps.length * 0.5)],
    p90: gaps[Math.floor(gaps.length * 0.9)],
    max: gaps.at(-1),
    over500ms: gaps.filter((g) => g >= 500).length,
    n: gaps.length,
  },
  perQuery,
};
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `${condition}-${profileName}-seed${seed}.json`), JSON.stringify(result, null, 2));
console.log(`${condition} ${profileName} seed${seed}: requests=${result.totalRequests} keystrokes=${result.totalKeystrokes} aborted=${aborted} finalOK=${result.queriesWithFinalResultRequest}/25 gaps=${JSON.stringify(result.measuredInterKeyMs)}`);
