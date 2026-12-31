// Usage: bun run build && node bench/run.mjs
// SECONDS and ROUNDS can be overridden from the environment.
import { execFileSync, spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import os from "node:os";
import { isDeepStrictEqual } from "node:util";
import autocannon from "autocannon";
import sharp from "sharp";

const SECONDS = Number(process.env.SECONDS ?? 15);
const ROUNDS = Number(process.env.ROUNDS ?? 3);
const PORT = 4200;
const base = `http://127.0.0.1:${PORT}/api`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const children = new Set();
function start(cmd, args) {
  const child = spawn(cmd, args, { stdio: "ignore", detached: true });
  children.add(child);
  return child;
}
function stop(child) {
  if (!children.delete(child)) return;
  try { process.kill(-child.pid, "SIGKILL"); } catch {}
}
process.on("exit", () => { for (const c of [...children]) stop(c); });

async function waitFor(url) {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url)).ok) return; } catch {}
    await sleep(100);
  }
  throw new Error(`not ready: ${url}`);
}

async function startNext() {
  const server = start(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)]);
  // 404 is enough to know the server is listening.
  for (let i = 0; i < 100; i++) {
    try { await fetch(`http://127.0.0.1:${PORT}/`); return server; } catch {}
    await sleep(100);
  }
  throw new Error("next start did not come up");
}

// CPU seconds and resident memory of the server and all its children (the Go process included).
function usage(rootPid) {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid=,rss=,time="]).toString().trim().split("\n")
    .map((l) => l.trim().split(/\s+/));
  const tree = new Set([String(rootPid)]);
  for (let size = 0; size !== tree.size; ) {
    size = tree.size;
    for (const [pid, ppid] of rows) if (tree.has(ppid)) tree.add(pid);
  }
  let cpu = 0;
  let rss = 0;
  for (const [pid, , kb, time] of rows) {
    if (!tree.has(pid)) continue;
    cpu += time.split(":").reduce((acc, part) => acc * 60 + Number(part), 0);
    rss += Number(kb) / 1024;
  }
  return { cpu, rss };
}

const load = (url, connections, duration) => autocannon({ url, connections, duration, timeout: 60 });

async function measure(path, connections) {
  const server = await startNext();
  const url = `${base}/${path}`;
  await waitFor(url);
  await load(url, connections, 3);
  await sleep(500);
  const before = usage(server.pid);
  let peak = before.rss;
  const sampler = setInterval(() => { peak = Math.max(peak, usage(server.pid).rss); }, 500);
  const res = await load(url, connections, SECONDS);
  clearInterval(sampler);
  const after = usage(server.pid);
  stop(server);
  await sleep(1000);
  return {
    rps: res.requests.total / res.duration,
    p50: res.latency.p50,
    p99: res.latency.p99,
    cpuMs: ((after.cpu - before.cpu) * 1000) / res.requests.total,
    rssMb: peak,
    failed: res.errors + res.non2xx,
  };
}

// Refuse to compare two routes that do not return the same thing.
async function checkParity() {
  const server = await startNext();
  for (const name of ["report", "upstream"]) {
    await waitFor(`${base}/ts/${name}`);
    const [a, b] = await Promise.all(["ts", "go"].map((l) => fetch(`${base}/${l}/${name}`).then((r) => r.json())));
    if (!isDeepStrictEqual(a, b)) throw new Error(`${name}: ts and go disagree`);
  }
  const thumbs = {};
  for (const lang of ["ts", "go"]) {
    const bytes = Buffer.from(await (await fetch(`${base}/${lang}/thumbnail`)).arrayBuffer());
    const { width, height, format } = await sharp(bytes).metadata();
    thumbs[lang] = { width, height, format, bytes: bytes.length };
    writeFileSync(`results/thumbnail-${lang}.jpg`, bytes);
  }
  if (thumbs.ts.width !== thumbs.go.width || thumbs.ts.height !== thumbs.go.height) throw new Error("thumbnail size differs");
  stop(server);
  await sleep(1000);
  return thumbs;
}

const median = (xs) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)];

start(process.execPath, ["bench/upstream.mjs"]);
await waitFor("http://127.0.0.1:4100/");
const thumbs = await checkParity();
console.log("parity ok", thumbs);

const runs = [];
for (let round = 1; round <= ROUNDS; round++) {
  for (const name of ["report", "thumbnail", "upstream"]) {
    for (const connections of [1, 50]) {
      // Alternate which language goes first so thermal drift does not favour one.
      for (const lang of round % 2 ? ["ts", "go"] : ["go", "ts"]) {
        const result = await measure(`${lang}/${name}`, connections);
        runs.push({ round, name, lang, connections, ...result });
        console.log(round, name, lang, connections, JSON.stringify(result));
      }
    }
  }
}

const summary = [];
for (const name of ["report", "thumbnail", "upstream"]) {
  for (const connections of [1, 50]) {
    for (const lang of ["ts", "go"]) {
      const same = runs.filter((r) => r.name === name && r.lang === lang && r.connections === connections);
      const row = { name, lang, connections };
      for (const k of ["rps", "p50", "p99", "cpuMs", "rssMb"]) row[k] = Number(median(same.map((r) => r[k])).toFixed(2));
      row.failed = same.reduce((n, r) => n + r.failed, 0);
      summary.push(row);
    }
  }
}
const env = {
  date: new Date().toISOString(),
  cpu: os.cpus()[0].model,
  cores: os.cpus().length,
  node: process.version,
  next: (await import("next/package.json", { with: { type: "json" } })).default.version,
  go: execFileSync("go", ["version"]).toString().trim(),
  seconds: SECONDS,
  rounds: ROUNDS,
};
writeFileSync("results/results.json", JSON.stringify({ env, thumbs, summary, runs }, null, 2));
console.table(summary);
process.exit(0);
