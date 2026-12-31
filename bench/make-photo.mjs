// Deterministic 2400x1600 test photo: gradients plus grain, so JPEG has real work to do.
import sharp from "sharp";

const [w, h] = [2400, 1600];
const raw = Buffer.alloc(w * h * 3);
let seed = 7;
for (let y = 0, i = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    seed = (seed * 48271) % 2147483647;
    const grain = (seed % 31) - 15;
    for (const v of [(x / w) * 255, (y / h) * 255, 128 + 100 * Math.sin((x + y) / 90)]) {
      raw[i++] = Math.max(0, Math.min(255, v + grain));
    }
  }
}
await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 90 }).toFile("app/api/go/thumbnail/photo.jpg");
