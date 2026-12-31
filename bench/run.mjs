// Usage: bun run build && node bench/run.mjs
// SECONDS and ROUNDS can be overridden from the environment.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import os from "node:os";
import { isDeepStrictEqual } from "node:util";
import sharp from "sharp";
import { base, measure, median, ROUNDS, SECONDS, sleep, start, startNext, stop, waitFor } from "./lib.mjs";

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
