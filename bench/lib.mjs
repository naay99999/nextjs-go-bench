// Shared by run.mjs and followup.mjs: start servers, apply load, read CPU and memory.
import { execFileSync, spawn } from "node:child_process";
import autocannon from "autocannon";

export const SECONDS = Number(process.env.SECONDS ?? 15);
export const ROUNDS = Number(process.env.ROUNDS ?? 3);
export const PORT = 4200;
export const base = `http://127.0.0.1:${PORT}/api`;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const children = new Set();
export function start(cmd, args) {
  const child = spawn(cmd, args, { stdio: "ignore", detached: true });
  children.add(child);
  return child;
}
export function stop(child) {
  if (!children.delete(child)) return;
  try { process.kill(-child.pid, "SIGKILL"); } catch {}
}
process.on("exit", () => { for (const c of [...children]) stop(c); });
// Without this, Ctrl+C or kill skips "exit" and leaves the servers running.
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(1));

export async function waitFor(url) {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url)).ok) return; } catch {}
    await sleep(100);
  }
  throw new Error(`not ready: ${url}`);
}

export async function startNext() {
  const server = start(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)]);
  // 404 is enough to know the server is listening.
  for (let i = 0; i < 100; i++) {
    try { await fetch(`http://127.0.0.1:${PORT}/`); return server; } catch {}
    await sleep(100);
  }
  throw new Error("next start did not come up");
}

// CPU seconds and resident memory of the server and all its children (the Go process included).
export function usage(rootPid) {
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

export const load = (url, connections, duration) => autocannon({ url, connections, duration, timeout: 60 });

export async function measure(path, connections) {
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

export const median = (xs) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)];
