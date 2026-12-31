// Usage: bun run build && node bench/followup-keepalive.mjs
// followup.mjs opens a new connection for every ping. This repeats the saturated
// case with one connection that stays open, which waits far less.
import { writeFileSync } from "node:fs";
import autocannon from "autocannon";
import { base, median, ROUNDS, SECONDS, sleep, startNext, stop, waitFor } from "./lib.mjs";

const runs = [];
for (let round = 1; round <= ROUNDS; round++) {
  for (const report of ["ts", "go"]) {
    const server = await startNext();
    await waitFor(`${base}/ts/ping`);
    await waitFor(`${base}/${report}/report`);
    const flood = autocannon({ url: `${base}/${report}/report`, connections: 50, duration: SECONDS + 4, timeout: 60 });
    await sleep(2000);
    const ping = await autocannon({ url: `${base}/ts/ping`, connections: 1, duration: SECONDS, timeout: 60 });
    await flood;
    stop(server);
    await sleep(1000);
    const result = { p50: ping.latency.p50, p99: ping.latency.p99, pings: ping.requests.total, failed: ping.errors + ping.non2xx };
    runs.push({ round, report, ...result });
    console.log(round, report, JSON.stringify(result));
  }
}
const summary = ["ts", "go"].map((report) => {
  const same = runs.filter((r) => r.report === report);
  const row = { report };
  for (const k of ["p50", "p99", "pings"]) row[k] = median(same.map((r) => r[k]));
  row.failed = same.reduce((n, r) => n + r.failed, 0);
  return row;
});
writeFileSync("results/followup-keepalive.json", JSON.stringify({ date: new Date().toISOString(), seconds: SECONDS, rounds: ROUNDS, summary, runs }, null, 2));
console.table(summary);
process.exit(0);
