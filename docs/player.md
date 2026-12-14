# Player controls and saves

The optional `lumenplay/player` entry exposes actions, messages and checkpoints. See [Prism](../prism/game.js) for a browser integration and [the player tests](../tests/player.mjs) for failure scenarios.

```js
import { actions, checkpoints, messages } from 'lumenplay/player'
const canvas = document.querySelector('canvas')
const jump = document.querySelector('button')
const input = actions(canvas, {jump:{keys:['Space'],buttons:[0]}},
  (name,down) => { if (down) console.log(name) })
input.bindTouch(jump, 'jump')
input.rebind('jump',{keys:['Space','KeyW'],buttons:[0]})
// Poll during your game loop. Pass null on disconnect.
input.poll(navigator.getGamepads?.()[0] ?? null)
// On unmount
input.destroy()
```

Focus the canvas for keyboard and controller input. Set touch-action to none on dedicated touch buttons. Overlapping bindings emit one press until all sources release. Backgrounding and focus loss clear held actions. Browser keyboard, touch and a simulated gamepad are covered by automated tests. Physical controllers need device checks.

```js
const translate = messages({retry:'Retry'}, {es:{retry:'Reintentar'}})
const label = translate('es-MX','retry')
const save = checkpoints(localStorage, 'puzzle', 2,
  data => Number.isSafeInteger(data?.level),
  (old, version) => version === 1 ? {level:old} : undefined)
save.save({level:4})
const state = save.load()
```

Localization falls back from regional variant to language and then to the default per key. Checkpoints use two alternating slots, a sequence and a schema version. Saves are bounded to 524,288 JSON string units per slot. Validate untrusted data and migrate in memory. Newer versions block older writers. Handle disabled storage, corrupt data and failed writes. Use a unique key per game. Concurrent tabs need application-level coordination.

## Prism controls and progress

Focus the puzzle to play with the arrow keys, WASD, swipes or the gamepad directional pad. The on-screen arrows also work by touch. Open Settings and choose one physical letter position per direction. A letter already assigned to another direction is unavailable. To swap letters, set one direction to a spare letter first. Restore WASD resets just the letter bindings. Arrow keys and touch stay available. When the host denies controller access, Prism stops polling.

Prism stores input history, letter bindings, locale, motion and sound-caption settings under the same origin, URL path and game name. Reloading plays back the actions only when the original scene data matches. Live preview runs on a temporary origin. It may have a different local store after restart.

Version 1 records load with WASD. The next successful change writes version 2 into the other slot. If the write fails, the previous record stays intact. Invalid or duplicate letter assignments invalidate that record. An older player cannot save over version 2. Restoring an older project only restores project files. Browser storage remains separate.

The [adventure controls](adventure.md#configure-controls) example connects action maps to a focused canvas, pause menu and optional standard gamepad. See [the adapter](../adventure/controls.js) and [browser tests](../tests/player.mjs) for focus cleanup and controller permission handling.
