export interface Burst {
  seed: number;
  count: number;
  life: number;
  speed: number;
  gravity: number;
  color: string;
  radius: readonly number[];
  opacity: readonly number[];
}
function validCurve(values: readonly number[], max: number) {
  return (
    values.length >= 2 &&
    values.length <= 16 &&
    values.every((v) => v >= 0 && v <= max && Number.isFinite(v))
  );
}
function sample(values: readonly number[], t: number) {
  const f = t * (values.length - 1),
    k = Math.floor(f);
  return values[k] + (values[k + 1] - values[k]) * (f - k);
}
export function particles(
  recipe: Burst,
  width: number,
  height: number,
  tier: "low" | "high",
) {
  if (![width, height].every((v) => Number.isInteger(v) && v > 0 && v <= 4096))
    throw RangeError("viewport");
  const { life, speed, gravity, count, color } = recipe;
  let seed = recipe.seed;
  if (
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 2048 ||
    !Number.isInteger(life) ||
    life < 1 ||
    life > 600 ||
    !Number.isFinite(speed) ||
    speed < 0 ||
    speed > 64 ||
    !Number.isFinite(gravity) ||
    Math.abs(gravity) > 8 ||
    !/^#[0-9a-f]{6}$/i.test(color) ||
    !validCurve(recipe.radius, 64) ||
    !validCurve(recipe.opacity, 1)
  )
    throw RangeError("burst");
  const radius = recipe.radius.slice(),
    opacity = recipe.opacity.slice();
  const capacity = tier === "high" ? 1024 : 128,
    overlap = tier === "high" ? 24 : 6;
  const stride = Math.ceil(width / 16),
    coverage = new Uint8Array(stride * Math.ceil(height / 16));
  const slots = Array.from({ length: capacity }, () => ({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    age: life,
  }));
  let live = 0;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function burst(x: number, y: number) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw RangeError("origin");
    const emitted = Math.min(count, capacity - live);
    for (let k = 0; k < emitted; k++) {
      const p = slots[live++],
        angle = random() * Math.PI * 2,
        s = speed * (0.25 + 0.75 * random());
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * s;
      p.vy = Math.sin(angle) * s;
      p.age = 0;
    }
    return emitted;
  }
  function step() {
    for (let i = live - 1; i >= 0; i--) {
      const p = slots[i];
      if (++p.age >= life) {
        slots[i] = slots[--live];
        slots[live] = p;
        continue;
      }
      p.x += p.vx;
      p.y += p.vy;
      p.vy += gravity;
    }
  }
  function frame(
    draw?: (
      x: number,
      y: number,
      radius: number,
      alpha: number,
      color: string,
    ) => void,
  ) {
    coverage.fill(0);
    let drawn = 0,
      peak = 0;
    outer: for (let k = 0; k < live; k++) {
      const p = slots[k],
        age = p.age / life,
        r = sample(radius, age),
        alpha = sample(opacity, age);
      if (r <= 0 || alpha <= 0) continue;
      // Conservative 16px coverage bins include a pixel of antialiasing.
      const left = Math.max(0, Math.floor((p.x - r - 1) / 16)),
        right = Math.floor(Math.min(width - 1, p.x + r + 1) / 16);
      const top = Math.max(0, Math.floor((p.y - r - 1) / 16)),
        bottom = Math.floor(Math.min(height - 1, p.y + r + 1) / 16);
      if (left > right || top > bottom) continue;
      for (let j = top; j <= bottom; j++)
        for (let i = left; i <= right; i++)
          if (coverage[j * stride + i] >= overlap) continue outer;
      for (let j = top; j <= bottom; j++)
        for (let i = left; i <= right; i++)
          peak = Math.max(peak, ++coverage[j * stride + i]);
      drawn++;
      draw?.(p.x, p.y, r, alpha, color);
    }
    return { live, drawn, peak };
  }
  return { burst, step, frame, capacity, overlap };
}
