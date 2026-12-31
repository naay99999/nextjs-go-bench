export const dynamic = "force-dynamic";

// Does no work, so its latency shows how long a request waits for the server.
export function GET() {
  return Response.json({ ok: true });
}
