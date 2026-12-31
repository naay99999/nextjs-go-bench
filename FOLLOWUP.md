# Follow-up: two questions from readers

Same machine and versions as the [main benchmark](README.md): Apple M4 (10 cores), Node 26.13.0, Next.js 16.5.3, Go 1.27.3. Each number is the median of 3 runs of 15 seconds.

## 1. Does the TypeScript sales report make other routes wait?

Yes, once the server is saturated. At a moderate load it hardly does.

I timed a route that does no work (`/api/ts/ping`) while the report route was under load. A new connection was opened for each ping, 20 per second.

| Report load | Ping p50 / p99, report in TS | Ping p50 / p99, report in Go |
|---|---|---|
| None | 5.5 / 9.7 ms | 5.5 / 9.7 ms |
| 100 reports per second | 6.2 / 8.3 ms | 3.8 / 8.6 ms |
| 50 connections, as many as possible | 11,807 / 15,196 ms, 44% failed | 3.1 / 30 ms, none failed |

The percentiles cover successful pings only.

The size of the wait depends on the connection. Repeating the saturated case with one connection that stays open:

| Report in | Ping p50 | Ping p99 | Pings completed in 15 s |
|---|---|---|---|
| TypeScript | 420 ms | 3,401 ms | 28 |
| Go | under 1 ms | 7 ms | 13,698 |

Go route handlers were affected too: with the report in TypeScript, `/api/go/ping` waited 12,088 ms (p50, new connections). Under `next start`, requests for Go routes still pass through the Node server.

The likely reason is that the report is a synchronous loop on Node's main thread. I did not profile it to confirm that.

At 100 reports per second the TypeScript server was at a bit over half of what it could handle (about 170 per second), and a ping took about as long as on an idle server. The idle figure itself moved between 3.7 and 5.5 ms across runs.

## 2. What does a concurrency limit do to the Go thumbnail route?

It controls memory well. It does not close the gap with `sharp`.

50 connections. `THUMBNAIL_LIMIT` caps how many images the Go route resizes at once.

| Limit | Requests per second | p99 latency | Peak memory | CPU per request |
|---|---|---|---|---|
| None | 53 | 1,260 ms | 1,814 MB | 171 ms |
| 4 | 31 | 1,752 ms | 354 MB | 131 ms |
| 10 | 48 | 1,179 ms | 608 MB | 186 ms |
| 20 | 43 | 1,364 ms | 944 MB | 216 ms |
| `sharp` (TypeScript) | 243 | 231 ms | 304 MB | 18 ms |

A limit of 10, the number of cores, used a third of the memory for slightly fewer requests per second and a similar p99. A limit of 4 got memory close to `sharp`, at about an eighth of its throughput.

`sharp` has a limit of its own: by default Node's thread pool lets it work on 4 images at a time.

The limit of 20 was the least stable, between 27 and 45 requests per second across runs. `sharp` was also slower here than in the main benchmark (243 against 325), so compare numbers within this table only.

## Run it

```bash
bun run build
node bench/followup.mjs            # about 16 minutes
node bench/followup-keepalive.mjs  # about 2 minutes
```

Raw numbers: [`results/followup.json`](results/followup.json) and [`results/followup-keepalive.json`](results/followup-keepalive.json).
