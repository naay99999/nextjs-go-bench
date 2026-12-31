export const dynamic = "force-dynamic";

export async function GET() {
  const res = await fetch("http://127.0.0.1:4100/", { cache: "no-store" });
  return Response.json(await res.json());
}
