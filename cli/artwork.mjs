import { deflateSync, crc32 } from "node:zlib";
import { random } from "../dist/world.js";

function chunk(tag, data) {
  const result = Buffer.alloc(data.length + 12);
  result.writeUInt32BE(data.length);
  result.write(tag, 4, 4, "ascii");
  data.copy(result, 8);
  result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4);
  return result;
}
function png(width, height, pixel) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = width * 4 + 1;
  const rows = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const rgba = pixel(x, y);
      if (!rgba) continue;
      const offset = y * stride + 1 + x * 4;
      for (let c = 0; c < 3; c++)
        rows[offset + c] = Math.max(0, Math.min(255, Math.round(rgba[c])));
      rows[offset + 3] = 255;
    }
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
function rgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
export function atlas(sprite) {
  const { frames, palette, pivot, fps } = sprite;
  const width = frames[0][0].length,
    height = frames[0].length;
  const colors = Object.fromEntries(
    Object.entries(palette).map(([key, c]) => [key, rgb(c)]),
  );
  const image = png(
    width * frames.length,
    height,
    (x, y) => colors[frames[Math.floor(x / width)][y][x % width]],
  );
  return {
    image,
    clip: {
      width,
      height,
      pivot,
      fps,
      frames: frames.length,
      duration: frames.length / fps,
    },
  };
}
export function material(m, seed, contrast = 0.7, compress) {
  const rng = random(seed),
    n = m.size,
    color = rgb(m.color);
  const heights = Float32Array.from({ length: n * n }, () => rng());
  const h = (x, y) => heights[((y + n) % n) * n + ((x + n) % n)];
  const smooth = (x, y) =>
    (4 * h(x, y) + h(x + 1, y) + h(x - 1, y) + h(x, y + 1) + h(x, y - 1)) / 8;
  const tint = (x, y) =>
    color.map((c) => c * (1 - contrast / 2 + contrast * smooth(x, y)));
  return {
    ...(compress ? { albedo_bc1: compress(n, tint) } : {}),
    albedo: png(n, n, tint),
    roughness: png(n, n, (x, y) =>
      Array(3).fill(255 * (m.roughness + 0.25 * (smooth(x, y) - 0.5))),
    ),
    normal: png(n, n, (x, y) => {
      const a = smooth(x - 1, y) - smooth(x + 1, y),
        b = smooth(x, y - 1) - smooth(x, y + 1);
      const f = 127.5 / Math.hypot(a, b, 1);
      return [127.5 + a * f, 127.5 + b * f, 127.5 + f];
    }),
  };
}
