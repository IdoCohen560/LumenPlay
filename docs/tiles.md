# Tile maps and sprite batches

Use a built checkout to edit [the sample map](../recipes/tiles.json) and inspect the result from a terminal.

```sh
node cli/lumen.mjs schema tiles --json
node cli/lumen.mjs tiles --file recipes/tiles.json --dry-run --json
node cli/lumen.mjs tiles --file recipes/tiles.json --out coast --json
python3 -m http.server 4191 --bind 127.0.0.1 --directory coast
```

Open [the local preview](http://127.0.0.1:4191/). Focus the canvas and press the arrow keys or drag the map. The status shows the camera position, occupied chunks intersecting the viewport, visible tiles and expected GPU submissions. Reset returns to the recipe's camera. WebGL 2 is required. Use a fresh output directory for each export.

The preview compiles a square-frame sprite sheet using the [media recipe format](generation.md). The tile field sets the rendered size in logical pixels. Each region has a layer, a top left tile coordinate and rows of equal length. Positive digits 1 through 9 and uppercase letters A through W select frames 1 through 32. A period skips a cell. Later regions can overwrite earlier cells. Layers paint in increasing order. Use negative positions for regions to the left or above the origin. Keep the input within 64 KiB.

## Runtime

```js
import {tileMap, atlasRenderer} from 'lumenplay/tiles'

const map = tileMap({tile: 16, frames: 5, layers: 2, chunk: 8})
map.set(0, 0, 0, 1)
map.set(0, 1, 0, 2)
map.set(1, 1, 0, 4)
const camera = {x: 0, y: 0, width: 256, height: 128}
const sprites = [{layer: 1, x: 8, y: 24, frame: 5}]
const renderer = atlasRenderer(gl, sheet, 8)
renderer.draw(map.batch(camera, sprites))
```

The shader reads a row-major grid of equal square frames from one trusted canvas or ImageBitmap. Pass the source frame width as the third argument. The driver owns WebGL state and clears its drawing buffer before submitting the batch. It uses nearest-neighbor sampling and premultiplied alpha. Prepare bitmaps accordingly. Call destroy on teardown and recreate the renderer after context restoration. The [preview source](../tile-preview/preview.js) demonstrates the display adapter.

Map edits use integer tile coordinates and frame zero clears a cell. Camera and moving sprite positions are logical pixels. The batch probes only chunks touching the viewport. Moving sprite lists are scanned each call, so supply a spatially filtered list for large populations. Moving sprites paint after tiles on their own layer. The typed array is reused. Draw before requesting another batch or copy the returned data. By default the map allows 16,384 occupied chunks and 65,536 visible instances. Exceeding those limits throws. Supply lower limits through maxChunks and capacity on constrained devices.

The CLI reports the planned draw count. Browser tests independently count WebGL submissions and compare rendered pixels at two display scales. Device frame budgets require separate measurements.
