# Stream terrain and inspect render quality

From the checkout, run `npm run build` first. The browser inspector is a static rendering benchmark. Keep the JSON recipe as the editable source.

```sh
node cli/lumen.mjs schema landscape --json
node cli/lumen.mjs landscape --file recipes/forest.json --dry-run --json
node cli/lumen.mjs landscape --file recipes/forest.json --review forest-shots --json
node cli/lumen.mjs landscape --file recipes/forest.json --out valley --json
node cli/lumen.mjs shaders --json
python3 -m http.server 8765 --bind 127.0.0.1 --directory valley
```

Visit [the preview](http://127.0.0.1:8765/). Step through the route and toggle culling. The wall is an opaque test box. Read `JSON.parse(document.querySelector("canvas").dataset.report)` in the browser for counts. The dry run reports simulation counts only. The shader check runs a separate built-in fixture with Playwright Chromium. It accepts no user code.

## Review a route from the terminal

Use `--review forest-shots` on its own with the recipe. This mode runs the generated inspector in memory under a nested URL with local assets. It needs Playwright Chromium and WebGL2. Choose a fresh directory and run the static export separately. The browser never runs scripts from an existing site directory.

Read `result.runs` in the command output. Each viewport (960 × 640 and 390 × 844) visits every stop twice in route order. Each sample includes the one-based pass, zero-based stop, cumulative cell loads and releases, terrain bytes, visible and rejected trees, draw calls and renderer geometry count. The `moveMs` field measures synchronous CPU time for the cell update including terrain creation and disposal. Time for graphics submission, GPU work and display falls outside this measurement. A stationary stop can measure zero.

At each stop the check compares the complete WebGL color buffer with culling enabled and disabled using the same detail levels. It also checks the camera step, cell accounting, CPU simulation totals and a bound of one geometry and draw per resident cell plus two tree batches and the wall. Exit 6 with `LANDSCAPE_MISMATCH` identifies the failing viewport, pass and stop. A failed check leaves the review directory absent.

Inspect `forest-shots/review.json` for screenshot hashes and the state captured at the first and middle views. A one-stop route captures both visits. The review records a hash of the normalized recipe and a digest of the generated site files. Save the command JSON alongside the directory for the complete traversal. Pixel readback stalls rendering, so use a separate workload for frame-rate measurements.

## Build a world

The [example](../recipes/forest.json) sets a seed, cell radius from 1 to 3, up to 128 trees per cell, a detail switch distance and up to 32 camera stops in world units. Persist removals as up to 512 triples of signed cell coordinates and zero-based tree number. Keep the seed fixed to preserve tree identity. Restore by deleting the triple and rebuilding to a fresh folder.

- Use `terrain(seed, cellX, cellZ, size)` from `lumenplay/landscape` for a Y-up triangle grid. The default cell spans 32 world units. Use the same size and seed across neighbors. Bind positions, normals and indices directly. Sample `height(worldX, worldZ)` for vertical ground collision within that cell. For arbitrary collision directions supply the triangles to your physics provider.
- Call `cellWindow(radius, load, release).move(cellX, cellZ)` with floored cell coordinates. Release runs before replacement allocation. Keep persistent edits outside the resident cache and apply them during load. Use synchronous callbacks and call `clear()` at teardown. Generation on teleports runs on the calling thread. For heavy content prepare assets ahead of traversal.
- The optional `forest(config, attach, detach)` in `lumenplay/forest` wraps the window and provides tree bounds. Pass camera world coordinates to `move({x,z})`. The return value includes live terrain buffer bytes, excluding JS records, driver copies and textures. Call `cells.clear()` on shutdown.
- Build a `frustum` from the column-major WebGL projection times view matrix once per view. Test ordered world-space bounds. Use `hidden(eye, bounds, solid)` only for perspective views with an opaque box entirely beyond the near plane. Transparent models and boxes enclosing empty space can hide valid pixels. Skip the test when unsure. Pass distance, switch threshold, previous level and hysteresis width to `detail`. Batch visible matrices by geometry and material as in [the inspector](../landscape-preview/preview.js).

## WebGL2 shaders

Import `warmup` and `compositor` from `lumenplay/shaders`. Call `warmup(gl, { sky: { vertex, fragment, expensive: true } }, tier)` on trusted GLSL before drawing. Low tier excludes expensive variants. Use `get("sky")` to retrieve a linked program if present. A `ShaderError` carries variant, stage, source, driver log and line when reported. Compilation and linking are synchronous. Driver work may still occur on first draw.

Use `compositor(gl, tier).present(texture, soften)` as the last pass of a dedicated renderer. Provide a complete clamped RGBA texture. High tier supports five-tap softening. Low tier always copies. The pass binds the default framebuffer, viewport, vertex array, texture unit zero and program, resets color writes and disables depth, stencil, culling, scissor, rasterizer discard and blending. Rebind your own state before the next scene pass. Keep the returned objects, call `dispose()` on teardown and rebuild after context restoration.
