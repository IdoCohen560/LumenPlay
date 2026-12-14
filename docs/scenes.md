# Data-driven scenes and the Prism puzzle

From a built checkout, generate a game and check its board.

```sh
node cli/lumen.mjs init Prism --template prism --json
cd Prism
CLI=../cli/lumen.mjs
node "$CLI" inspect scene --json
node "$CLI" schema scene --json
node "$CLI" solve --json
node "$CLI" play --case solve --capture win --json
node "$CLI" build --base /prism/ --json
node "$CLI" verify --build build --case solve --review shots --json
```

The default board takes 22 moves. The solver explores at most 30,000 states. A search limit means the result is unknown. An exhausted search proves the layout is unsolvable under these movement rules. The browser check plays the solution in English with IJKL mapped to movement, then in Spanish using emulated touches on directional controls at 390 × 844. It reloads each run halfway through (after one move for a single-move solution), checks the move count, locale, keys and accessibility preferences, then finishes, undoes and resets. Read result.resumedAt, result.locales and result.remapped in the JSON. The optional review directory contains start and win images for both runs. See [controls and saves](player.md#prism-controls-and-progress). Serve the build over HTTP. The 2D puzzle contains no Three.js code.

## Edit from a terminal

The following example moves the player one tile up. Run inside the generated game folder.

```sh
node "$CLI" inspect scene --json > snapshot.json
node --input-type=module <<'JS'
import fs from 'node:fs'
const {revision, result} = JSON.parse(fs.readFileSync('snapshot.json','utf8'))
const entities = result.entities
entities.find(e => e.id === 'player0').transform[5] = 2
fs.writeFileSync('move.json', JSON.stringify({
  schemaVersion:1, document:'scene', baseRevision:revision,
  operations:[{op:'replace',path:'/entities',value:entities}]
}), {flag:'wx'})
JS
node "$CLI" edit --file move.json --dry-run --json
node "$CLI" edit --file move.json --json
node "$CLI" solve --json
```

The updated layout takes 21 moves. Each patch can replace the complete entities list and prefabs map once. Both are validated together. Rebuild into a fresh directory after changing source. Inspect a previous revision before undoing any repair.

## Runtime interface

```js
import {world2D,serializeScene} from 'lumenplay/scene'
const data = {
  schemaVersion:1,
  prefabs:{coin:{components:{pickup:{points:1}}}},
  entities:[
    {id:'tree',transform:[1,0,0,1,4,5]},
    {id:'fruit',parent:'tree',prefab:'coin',overrides:{pickup:{points:2}}}
  ]
}
const world = world2D(data)
world.reparent('fruit', null)
for (const {id,components} of world.query('pickup')) {
  console.log(id,world.matrix(id),components.pickup.points)
}
const json = serializeScene(world.save())
world.reload(JSON.parse(json))
```

Transforms use Canvas affine order [a,b,c,d,x,y]. Parent links refer to stable entity IDs. Reparenting preserves the world pose and rejects singular parent transforms. Removing an entity removes descendants. Queries visit the initial ID list and skip removed entries. Runtime maps on get(id).state are separate from the saved source. Use reload for authoring, not a per-frame update. A reload compiles the full candidate before publishing it. Unchanged entries retain their state. Structural edits can cost a full recompile.

Components map names to records of finite numbers, strings, booleans or null. Prefabs can extend other prefabs. Local overrides must match existing fields and types. Additional local components use distinct names. A SceneError includes a pointer. The CLI additionally enforces 64 KiB text files, bounded nesting and duplicate-key checks.

Prism interprets tile.kind as player, stone, wall or goal. Use one player, one to four stones and as many goals as stones. Locations are distinct integer cells from (0,0) to (7,5). Other applications can define different components and geometry. The current automatic browser runner accepts only reviewed templates.
