import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

export const dynamic = "force-dynamic";

const source = readFileSync(join(process.cwd(), "app/api/go/thumbnail/photo.jpg"));
// Without this, libvips caches the decoded result and repeat requests skip the work.
sharp.cache(false);

export async function GET() {
  const out = await sharp(source).resize({ width: 320 }).jpeg({ quality: 80 }).toBuffer();
  return new Response(new Uint8Array(out), { headers: { "Content-Type": "image/jpeg" } });
}
