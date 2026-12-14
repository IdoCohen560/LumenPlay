# Water, particles and atmospheric rendering

These visual simulations are for games. Do not use them for fire prediction, engineering or safety decisions.

## Terminal workflow

Start in the checkout after `npm run build`. Query `schema effects`, `schema water` or `schema volume` with `--json` for field bounds. The independent static previews need a new output directory each time. Both contain only local scripts, styles, data and the MIT license.

```sh
node cli/lumen.mjs effects --file recipes/spray.json --json
node cli/lumen.mjs water --file recipes/water.json --dry-run --json
node cli/lumen.mjs water --file recipes/water.json --out pond --json
node cli/lumen.mjs volume --file recipes/volume.json --dry-run --json
node cli/lumen.mjs volume --file recipes/volume.json --out sky --json
python3 -m http.server 8765 --bind 127.0.0.1 --directory pond
```

Visit [the local preview](http://127.0.0.1:8765/). Tap the water or choose Add ripple. Stop the server and serve `sky` to switch between fire, smoke, cloud and fog. Try a fixed camera at different quality levels before enabling playback. Use HTTPS for deployed WebGPU previews. Production pages require no launch flags. Keep the software Vulkan test flags confined to the test runner.

## Water

The [water recipe](../recipes/water.json) sets the square grid size from 8 to 256, a material tier, a cycle of up to 600 ticks and a spray preset. Supply up to 64 impulses on distinct ticks. Use interior coordinates, a top-left origin and strength from -1 through 1. The preview cycles the event list at 60 simulation ticks per second with up to four catch-up steps. Dry runs compute one cycle from rest. Compare the digest on the same host and examine peak and final absolute component values. The GPU path uses a tolerance for floating-point differences.

```js
import { waterSurface } from "lumenplay/water";
const pond = await waterSurface(gpuCanvas, cpuCanvas, 96, "high");
await pond.advance(1, { x: 48, y: 48, strength: 1 });
await pond.advance(30);
const field = await pond.snapshot();
const centerHeight = field[2 * (48 * 96 + 48)];
pond.dispose();
```

Use two distinct stacked canvases. The surface switches visibility using the hidden attribute. Give the GPU canvas a bounded backing resolution. The CPU canvas uses grid dimensions. Call operations sequentially. Each advance runs 1–60 steps with the optional impulse on the first step. The read-only backend, material and reason properties report fallback. WebGPU alternates two storage buffers. Every 120 steps or at an explicit snapshot the current state is read back. Avoid per-frame snapshots. A failed device or readback replays pending inputs from the last checkpoint on CPU. This can hitch during recovery. Low tier and CPU use a simpler material. The high path uses height gradients for highlights and stylized caustics.

For headless use, `waves(size).step(impulse)` updates a damped height field with fixed zero edges. Its state alternates between two arrays of interleaved heights and velocities. Copy before retaining. Nonfinite values or magnitudes above 8 trigger an instability error on CPU or fallback at a GPU checkpoint. The solver models surface displacement only.

## Sprays and other bursts

Use [spray.json](../recipes/spray.json) alone or as the water recipe's spray object. Speed is in pixels per tick and gravity in pixels per tick squared. Radius and opacity interpolate linearly between 2–16 uniformly spaced keys over the particle lifetime. The CLI evaluates one centered burst at 640 × 640 and reports cumulative draws and peak overlapping bounds.

```js
import { particles } from "lumenplay/effects";
const pool = particles(recipe, 640, 640, "low");
pool.burst(320, 320);
pool.step();
const stats = pool.frame((x, y, radius, alpha, color) => {
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
});
```

Use an unscaled drawing context and keep the draw inside each bounding circle. The pool caps live counts at 128 on low and 1,024 on high. It checks padded bounds in 16-pixel bins and skips draws above six or 24 overlapping particles respectively. A custom renderer that draws outside these bounds needs its own budget.

## Atmosphere

The [volume recipe](../recipes/volume.json) selects a medium, seed, initial time in seconds, yaw in degrees, wind and quality. The inspector starts paused. Reduced motion selects the smallest tier and stops playback. Explicit Play resumes it.

| Tier | Square resolution | Maximum steps per ray | Noise octaves |
|---|---:|---:|---:|
| High | 448 | 48 | 4 |
| Low | 256 | 20 | 3 |
| Reduced | 160 | 8 | 1 |

Use `volume(gl, seed)` from `lumenplay/volume` with a dedicated WebGL2 canvas in its default draw state. Match the backing size to `volumeBudget(tier).size`. Call `draw(medium, tier, seconds, yawRadians, wind)` for a full-screen pass. It samples a seeded 64³ noise texture and integrates density and light along each camera ray. Dispose at teardown and recreate after context restoration. Only built-in shader programs run. See [the verification record](plan/evidence/effects.md).

## Edit a material graph and particle emitter

```sh
node cli/lumen.mjs schema graph --json
node cli/lumen.mjs graph --file recipes/graph.json --dry-run --json
node cli/lumen.mjs graph --file recipes/graph.json --out material-lab --json
python3 -m http.server 8081 --bind 127.0.0.1 --directory material-lab
```

In the [material lab](http://127.0.0.1:8081/), adjust a tint, change the jade mix weight and set the emitter count to 12. Choose **Compile & preview**. WebGL2 renders the surface. Scrub the particle age to replay a seeded low-tier burst on the overlay. Enter comma-separated values for radius and opacity curves. Save JSON downloads the last successful graph. Supply that file to the same command with `--dry-run` to obtain the generated vertex and fragment sources, node order, burst and digest. Browser shader compilation requires WebGL2. The CLI generates the source without a GPU.

A graph has up to 32 nodes with a single output. Each node carries an ID, operator, input IDs, hex color and weight from zero to one. Color nodes have no inputs. Mix blends two inputs using weight. Rim tints one input near the sphere edge using color and weight. Edit node types and add nodes in JSON. The editor can rewire inputs and adjust parameters. All nodes must contribute to the output. Connecting jade's first input to pearl in the example returns `CYCLE pearl` and disables saving until corrected. The compiler emits internal variable names and numeric literals from fixed operations. Raw shader text is unsupported.
