# Display lifecycle and skeletal motion

The optional lumenplay/render module separates canvas and camera management from drawing. Importing the module does not create a DOM or depend on Three.js. The [model inspector](../viewer/viewer.js) and [delivery game](../adventure/game.js) supply their own WebGL drivers.

```js
import {display} from 'lumenplay/render'

const screen = display(canvas, {x: 0}, {
  '2d'(ctx) {
    return {
      resize({ratio}) { ctx.setTransform(ratio, 0, 0, ratio, 0, 0) },
      render(camera) {
        ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight)
        ctx.fillRect(50 - camera.x, 50, 20, 20)
      },
      dispose() {}
    }
  }
})
screen.draw()
screen.switchCamera({x: 10})
screen.draw()
screen.destroy()
```

Size the canvas with CSS. A ResizeObserver updates physical dimensions. draw also checks for display scale changes. Defaults cap the backing surface at 2.5 million pixels and a pixel ratio of two. Set pixelLimit, ratioLimit, antialias and alpha in the fourth argument. The driver receives physical width and height, the CSS aspect ratio and the requested scale after applying caps. Resize projection matrices on camera changes.

By default display tries a supplied webgl2 driver before a supplied 2d driver. Override order for another preference. A missing context can fall back before a canvas is bound. An exception in a driver is propagated. Use a fresh canvas to change backend after binding. Drivers implement lost and restore when resources need repair. Restore runs synchronously before the next resize. WebGL loss pauses submissions. The host owns simulation and audio suspension. Destroy disconnects observers, removes context listeners and disposes once. Application-specific event listeners and animation loops remain the host's responsibility.

## Pause games outside the viewport

For a portfolio with several games, let each view own one animation loop. Start the loop once after initialization and destroy it on unmount. This example combines visibility tracking with the engine's fixed-step clock.

```js
import {clock} from 'lumenplay'
import {visibleLoop} from 'lumenplay/visibility'

export function mountGame(canvas, update, draw, clearInput, audio) {
  const tick = clock(update)
  const game = visibleLoop(canvas, seconds => {
    draw(tick(seconds))
  }, active => {
    if (!active) clearInput()
    if (audio) {
      const action = active ? audio.resume() : audio.suspend()
      action.catch(() => console.warn('Check audio permissions'))
    }
  })
  game.start()
  return game
}
```

Pass a dedicated audio context already unlocked by a player gesture. For a shared context, mute or pause just that game's sources. Keep `onActive` synchronous and handle any rejected audio promises. If starting audio needs another gesture, offer a sound button. Dispose audio, controls and renderer resources separately.

- The first frame after every activation receives zero elapsed seconds. Time spent away cannot advance physics or animations. Future callbacks receive elapsed seconds. Use `clock` for bounded simulation steps.
- `active` reflects whether the loop is running. Calling `pause()` keeps it stopped across scroll, resize and page restoration until `start()`. Calling `destroy()` cancels pending frames and disconnects observers permanently.
- The loop checks its element's intersection with the viewport, its content size, document visibility and page transitions. It can run inside a game iframe. Without IntersectionObserver or ResizeObserver the corresponding check is skipped. An overlay or transparent CSS can still leave the element geometrically visible. Pause explicitly for menus or modals that cover it.
- Pausing keeps the scene and assets in memory. Use a separate loading or eviction policy when embedding many heavy games.

See the [browser lifecycle tests](../tests/visibility.mjs) and the [adventure template](../adventure/game.js) for a working integration.

## Crossfades and markers

```js
import {motion} from 'lumenplay/motion'

const markers = [{phase: 0.25, name: 'left'}, {phase: 0.75, name: 'right'}]
const gait = motion({
  idle: {duration: 2},
  walk: {duration: 1, sync: 'legs', markers},
  run: {duration: 0.5, sync: 'legs', markers}
}, 'idle')
gait.change('walk', 0.2)
const {samples, events} = gait.advance(1 / 60)
```

Use seconds for clip durations and update steps. The maximum step is one second. States with a common sync group share normalized time. The destination drives cadence. A new transition starts with the current mixture, including partially faded clips. Zero weight on all actions before assigning sample weights. Set each action's playback time from the returned seconds, rescaling for the source clip duration when necessary. Apply the resulting pose without advancing an independent mixer clock.

Only the destination produces markers. The start of a step is excluded and its end is included. Events include offsets in seconds from the beginning of the step. Schedule audio against a corresponding audio clock when tight sync matters. Markers wrap when a clip loops. The animation controller provides sample weights and timing. The host mixer handles the skeleton and interpolation.

## Adjust resolution at runtime

Use `screen.setResolutionScale(scale)` before the next draw to multiply the backing width and height by a number from 0.25 through 1. This happens after applying the pixel and ratio limits. Read `screen.resolutionScale` for the requested multiplier. CSS size, camera aspect and pointer coordinates stay in layout units. Repeated requests for the same dimensions reuse the existing surface. Keep text and touch controls in HTML for native resolution.

```js
import {performanceBudget} from 'lumenplay'
import {visibleLoop} from 'lumenplay/visibility'

const budget = performanceBudget(60)
const loop = visibleLoop(canvas, seconds => {
  screen.setResolutionScale(budget.sample(seconds))
  screen.draw()
})
loop.start()
```

Use the real interval in seconds for quality decisions even when simulation clamps elapsed time. The budget samples throughput over one-second windows. Below 85% of the target it can lower the scale by one eighth, down to half. When the next window fails to improve throughput by at least 4%, it restores the previous level and waits before trying again. Four consecutive windows reaching 97% of target raise the scale one step. The controller cannot identify whether CPU scheduling, GPU fill or another factor caused a delay. Compare with fixed quality on representative hardware. See the [3D profiling workflow](adventure.md#profile-a-3d-game).
