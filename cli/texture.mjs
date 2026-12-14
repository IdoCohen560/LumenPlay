// Encode opaque material colors, using the darkest and lightest projected colors
// as endpoints. Each 4x4 block holds two RGB565 colors and 16 two-bit selectors.
function rgb565([r, g, b]) {
  return (
    (Math.round((r * 31) / 255) << 11) |
    (Math.round((g * 63) / 255) << 5) |
    Math.round((b * 31) / 255)
  );
}
function unpack(word) {
  return [
    ((word >> 11) * 255) / 31,
    (((word >> 5) & 63) * 255) / 63,
    ((word & 31) * 255) / 31,
  ];
}
function block(out, offset, pixels) {
  let lo = 65535,
    hi = 0;
  for (const c of pixels) {
    const v = rgb565(c);
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  if (hi === lo) {
    if (hi < 65535) hi++;
    else lo--;
  }
  const a = unpack(hi),
    b = unpack(lo);
  const colors = [
    a,
    b,
    a.map((v, i) => (2 * v + b[i]) / 3),
    b.map((v, i) => (v + 2 * b[i]) / 3),
  ];
  let bits = 0;
  for (let i = 0; i < 16; i++) {
    const p = pixels[i];
    let best = Infinity,
      index = 0;
    for (let j = 0; j < 4; j++) {
      const c = colors[j];
      const error =
        (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
      if (error < best) {
        best = error;
        index = j;
      }
    }
    bits |= index << (2 * i);
  }
  out.writeUInt16LE(hi, offset);
  out.writeUInt16LE(lo, offset + 2);
  out.writeUInt32LE(bits >>> 0, offset + 4);
}
export function encodeBC1(size, pixel) {
  const header = Buffer.alloc(64);
  header.write("ab4b5458203131bb0d0a1a0a", "hex");
  const fields = [
    0x04030201,
    0,
    1,
    0,
    0x83f0,
    0x1907,
    size,
    size,
    0,
    0,
    1,
    Math.log2(size) + 1,
    0,
  ];
  fields.forEach((v, i) => header.writeUInt32LE(v, 12 + 4 * i));
  const chunks = [header];
  let colors = Array.from({ length: size * size }, (_, i) =>
    pixel(i % size, Math.floor(i / size)).map((v) =>
      Math.max(0, Math.min(255, Math.round(v))),
    ),
  );
  for (let n = size; n >= 1; n /= 2) {
    const out = Buffer.alloc(4 + Math.ceil(n / 4) ** 2 * 8);
    out.writeUInt32LE(out.length - 4);
    let at = 4;
    for (let y = 0; y < n; y += 4)
      for (let x = 0; x < n; x += 4) {
        const pixels = [];
        for (let j = 0; j < 4; j++)
          for (let i = 0; i < 4; i++)
            pixels.push(
              colors[Math.min(n - 1, y + j) * n + Math.min(n - 1, x + i)],
            );
        block(out, at, pixels);
        at += 8;
      }
    chunks.push(out);
    if (n === 1) break;
    const half = [];
    for (let i = 0; i < colors.length; i += n * 2)
      for (let x = i; x < i + n; x += 2)
        half.push(
          colors[x].map(
            (v, c) =>
              (v + colors[x + 1][c] + colors[x + n][c] + colors[x + n + 1][c]) /
              4,
          ),
        );
    colors = half;
  }
  return Buffer.concat(chunks);
}
