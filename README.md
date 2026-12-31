# route.go vs route.ts

Three Next.js API routes, each written in TypeScript and in Go (experimental `route.go`, Next.js 16.5), with a script that benchmarks them.

| Job | CPU per request, 1 connection (TS / Go) | Requests per second, 50 connections (TS / Go) |
|---|---|---|
| Sales report over 200,000 orders | 5.86 ms / 1.10 ms | 176 / 4,685 |
| Resize a 2400×1600 JPEG (`sharp` / pure Go) | 10.8 ms / 88.7 ms | 325 / 54 |
| Call an API that takes 100 ms | 4.49 ms / 2.96 ms | 457 / 473 |

Measured on an Apple M4 (10 cores) with Node 26.13.0, Next.js 16.5.3 and Go 1.27.3; median of 3 runs of 15 seconds. The load generator ran on the same machine, so treat the ratios as a guide. Raw numbers are in [`results/results.json`](results/results.json).

## Follow-up

[FOLLOWUP.md](FOLLOWUP.md): whether the report route makes other routes wait, and what a concurrency limit does to the Go thumbnail route.

## Run it

Needs Bun, Node and Go 1.24 or newer. Ports 4100 and 4200 must be free.

```bash
bun install
go mod download
bun run build
node bench/run.mjs
```

A full run takes about 13 minutes. For a quick check: `SECONDS=2 ROUNDS=1 node bench/run.mjs`. Either command overwrites `results/`.

## Layout

- `app/api/ts/*` and `app/api/go/*`: the route pairs
- `bench/run.mjs`: checks that both versions agree, then measures them
- `bench/lib.mjs`: server, load and measurement helpers
- `bench/followup*.mjs`: the follow-up experiments
- `bench/upstream.mjs`: the 100 ms API
- `bench/make-photo.mjs`: generates the test image
