// Aggregates ../raw/*.json into summary.json, summary.csv and per-query.csv.
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const raw = path.join(dir, "raw");
const runs = fs.readdirSync(raw).filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(fs.readFileSync(path.join(raw, f), "utf8")));

const profiles = ["fast", "medium", "slow"];
const seeds = [...new Set(runs.map((r) => r.seed))].sort();
const get = (c, p, s) => runs.find((r) => r.condition === c && r.profile === p && r.seed === s);

const rows = [];
for (const p of profiles) for (const s of seeds) {
  const a = get("A", p, s), b = get("B", p, s);
  if (!a || !b) continue;
  rows.push({
    profile: p, targetMeanMs: a.meanDelayTargetMs, seed: s,
    measuredMeanGapA: a.measuredInterKeyMs.mean, measuredMeanGapB: b.measuredInterKeyMs.mean,
    keystrokes: a.totalKeystrokes,
    requestsA: a.totalRequests, requestsB: b.totalRequests,
    abortedA: a.abortedRequests, abortedB: b.abortedRequests,
    finalResultOK_A: a.queriesWithFinalResultRequest, finalResultOK_B: b.queriesWithFinalResultRequest,
    reductionPct: +(100 * (1 - a.totalRequests / b.totalRequests)).toFixed(1),
  });
}
const pct = (a, b) => +(100 * (1 - a / b)).toFixed(1);
const sum = (xs, k) => xs.reduce((t, r) => t + r[k], 0);
const byProfile = profiles.map((p) => {
  const rs = rows.filter((r) => r.profile === p);
  const A = sum(rs, "requestsA"), B = sum(rs, "requestsB");
  return {
    profile: p, targetMeanMs: rs[0].targetMeanMs, seeds: rs.length,
    measuredMeanGapMs: Math.round(rs.reduce((t, r) => t + r.measuredMeanGapA + r.measuredMeanGapB, 0) / (2 * rs.length)),
    requestsA: A, requestsB: B, reductionPct: pct(A, B),
    perSeedReductionPct: rs.map((r) => r.reductionPct),
    minSeedReductionPct: Math.min(...rs.map((r) => r.reductionPct)),
    requestsPerQueryA: +(A / (25 * rs.length)).toFixed(2),
    requestsPerQueryB: +(B / (25 * rs.length)).toFixed(2),
  };
});
const A = sum(rows, "requestsA"), B = sum(rows, "requestsB");
const summary = {
  debounceDelayMs: 500,
  runs: rows.length * 2,
  overall: { requestsA: A, requestsB: B, reductionPct: pct(A, B) },
  conservativeReductionPct: Math.min(...byProfile.map((p) => p.reductionPct)),
  byProfile, rows,
};
fs.writeFileSync(path.join(dir, "summary.json"), JSON.stringify(summary, null, 2));
const csv = (objs) => [Object.keys(objs[0]).join(","), ...objs.map((o) => Object.values(o).map((v) => JSON.stringify(v)).join(","))].join("\n") + "\n";
fs.writeFileSync(path.join(dir, "summary.csv"), csv(rows));

const pq = [];
for (const r of runs) for (const q of r.perQuery)
  pq.push({ condition: r.condition, profile: r.profile, seed: r.seed, idx: q.idx, query: q.query, keystrokes: q.keystrokes, requests: q.requests });
pq.sort((x, y) => x.profile.localeCompare(y.profile) || x.seed - y.seed || x.idx - y.idx || x.condition.localeCompare(y.condition));
fs.writeFileSync(path.join(dir, "per-query.csv"), csv(pq));
console.log(JSON.stringify({ overall: summary.overall, conservative: summary.conservativeReductionPct, byProfile }, null, 2));
