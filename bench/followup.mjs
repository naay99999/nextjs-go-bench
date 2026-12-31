// Usage: bun run build && node bench/followup.mjs
// 1. Does a busy report route make other routes wait?
// 2. What does a concurrency limit do to the Go thumbnail route?
import { writeFileSync } from "node:fs";
import autocannon from "autocannon";
import { base, measure, median, ROUNDS, SECONDS, sleep, startNext, stop, waitFor } from "./lib.mjs";

const percentile = (xs, p) => xs.toSorted((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))];

// Sends requests on a fixed schedule, evenly spaced, and times each one.
// autocannon's rate limit releases requests in one burst per second, which
// would make other requests wait for the burst and not for the steady load.
async function pace(url, perSecond, seconds) {
  const pending = [];
  const start = performance.now();
  for (let i = 0; i < perSecond * seconds; i++) {
    await sleep(Math.max(0, start + (i * 1000) / perSecond - performance.now()));
    const sent = performance.now();
    // A new connection each time: reusing one that a busy server has just
    // closed fails with EPIPE. A failure is counted, not thrown.
    pending.push(fetch(url, { headers: { connection: "close" } }).then(async (res) => {
      await res.arrayBuffer();
      return { ms: performance.now() - sent, ok: res.ok };
    }).catch(() => ({ ms: performance.now() - sent, ok: false })));
  }
  const done = await Promise.all(pending);
  return { done, seconds: (performance.now() - start) / 1000 };
}

const LOADS = {
  idle: null,
  // Same amount of report work for both languages.
  "100 reports/s": { perSecond: 100 },
  // As many reports as the server can take.
  "50 connections": { connections: 50 },
};

async function probe(load, report, target) {
  const server = await startNext();
  await waitFor(`${base}/${target}/ping`);
  await waitFor(`${base}/${report}/report`);
  const url = `${base}/${report}/report`;
  const { perSecond, connections } = LOADS[load] ?? {};
  const paced = perSecond && pace(url, perSecond, SECONDS + 4);
  const flood = connections && autocannon({ url, connections, duration: SECONDS + 4, timeout: 60 });
  await sleep(2000);
  // One ping every 50 ms.
  const { done } = await pace(`${base}/${target}/ping`, 20, SECONDS);
  const steady = paced && (await paced);
  const burst = flood && (await flood);
  stop(server);
  await sleep(1000);
  const times = done.filter((d) => d.ok).map((d) => d.ms);
  let reportsPerSecond = 0;
  let failed = done.filter((d) => !d.ok).length;
  if (steady) {
    reportsPerSecond = steady.done.length / steady.seconds;
    failed += steady.done.filter((d) => !d.ok).length;
  }
  if (burst) {
    reportsPerSecond = burst.requests.total / burst.duration;
    failed += burst.errors + burst.non2xx;
  }
  return { p50: percentile(times, 0.5), p99: percentile(times, 0.99), reportsPerSecond, failed };
}

const probes = [];
const thumbs = [];
for (let round = 1; round <= ROUNDS; round++) {
  for (const load of Object.keys(LOADS)) {
    for (const report of load === "idle" ? ["ts"] : ["ts", "go"]) {
      for (const target of ["ts", "go"]) {
        const result = await probe(load, report, target);
        probes.push({ round, load, report: load === "idle" ? "-" : report, ping: target, ...result });
        console.log("ping", round, load, report, target, JSON.stringify(result));
      }
    }
  }
  // 0 means no limit. "sharp" is the unchanged TypeScript route for reference.
  for (const limit of [0, 4, 10, 20, "sharp"]) {
    process.env.THUMBNAIL_LIMIT = String(limit);
    const result = await measure(limit === "sharp" ? "ts/thumbnail" : "go/thumbnail", 50);
    thumbs.push({ round, limit, ...result });
    console.log("thumbnail", round, limit, JSON.stringify(result));
  }
}

function summarize(runs, keys, values) {
  const groups = Map.groupBy(runs, (r) => keys.map((k) => r[k]).join("|"));
  return [...groups.values()].map((same) => {
    const row = Object.fromEntries(keys.map((k) => [k, same[0][k]]));
    for (const v of values) row[v] = Number(median(same.map((r) => r[v])).toFixed(2));
    row.failed = same.reduce((n, r) => n + r.failed, 0);
    return row;
  });
}
const summary = {
  probes: summarize(probes, ["load", "report", "ping"], ["p50", "p99", "reportsPerSecond"]),
  thumbnail: summarize(thumbs, ["limit"], ["rps", "p50", "p99", "cpuMs", "rssMb"]),
};
writeFileSync("results/followup.json", JSON.stringify({ date: new Date().toISOString(), seconds: SECONDS, rounds: ROUNDS, summary, probes, thumbs }, null, 2));
console.table(summary.probes);
console.table(summary.thumbnail);
process.exit(0);
