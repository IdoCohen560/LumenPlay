# LumenPlay

An MIT-licensed TypeScript toolkit for browser games. Bring a Canvas, WebGL or custom renderer. Use the complete loop, drive a simulation from an existing loop, or import individual utilities. The ESM runtime has zero production dependencies. The API is experimental.

## Make a game

Use Node 22 and npm. From a source checkout run

```sh
npm ci --ignore-scripts
npm run create -- ../my-game
cd ../my-game
python3 -m http.server 8080 --bind 127.0.0.1
```

Open [your game](http://127.0.0.1:8080/). Tap the gold marker or use the arrows. Edit `game.js` to change the rules. The generator refuses to replace an existing folder. It copies the compiled modules, so the result can go directly on a static host. Keep the engine license with your copy. Use any HTTP server for development.

## Play the examples

From the source checkout run `npm run dev`.

- [Night Relay](http://127.0.0.1:4173/demo/) uses Canvas 2D. Fly through six lights with arrows or touch. It demonstrates sprite animation, parallax, a looping score, sound effects, captions, and synthetic dialogue.
- [Orbital](http://127.0.0.1:4173/orbit/) uses Three.js and WebGL 2. Steer through rings with arrows or drag. Watch the frame rate and resolution scale. The example includes scene disposal, replay and graphics context recovery handlers.

Three.js is a development dependency for Orbital. For production, import Three.js through your bundler and preserve its license. The development server exposes only the files needed for the two demos.

## Use inside an existing site

Run `npm run build && npm pack` in the engine checkout. Install the resulting archive from the consuming project with `npm install /path/to/lumenplay-0.1.0.tgz`. No registry account is needed. The private package flag guards against accidental publication. The source license permits reuse.

```js
import { loop, lerp } from 'lumenplay'

export function mount(render) {
  let previous = 0, position = 0
  const game = loop(dt => {
    previous = position
    position += dt * 50
  }, alpha => render(lerp(previous, position, alpha)))
  game.start()
  return () => game.destroy()
}
```

Mount once per game view and return the cleanup function from your framework's lifecycle hook. Dispose controls, surfaces, scene resources and audio too. If the host owns rendering, call `const tick = clock(update)` once, then `draw(tick(deltaSeconds))` each frame. Keep a single owner for rendering and input. A turn-based game can use the utilities directly and draw only after events.

## Runtime guide

See [browser modules](src/index.ts) and [simulation modules](src/world.ts) for signatures. All time values are in seconds. The package ships TypeScript declarations.

| Tool | Contract |
| --- | --- |
| clock, loop | Fixed 60 Hz by default. Pass Hz as the second argument of clock or fourth of loop. Excess time beyond five ticks per frame is dropped. The loop pauses in hidden tabs. |
| scenes | Request a replacement with change(factory). On the next tick the latest factory runs and the old scene is disposed. Factories are synchronous. Preload before switching. |
| surface, controls | Use a focusable canvas with explicit CSS size, matching aspect ratio and touch-action none. Convert pointer events with point. Pass KeyboardEvent.code names to controls. |
| clip, sprite, track, lerp | Sample a looping or clamped horizontal sprite sheet, or interpolate numeric properties between ordered time and value pairs. |
| random, overlaps, collisions | Seed a repeatable sequence, test positive-size axis-aligned rectangles or enumerate intersecting pairs. Apply removals and movement after enumeration. Dense overlap can cost quadratic time. |
| performanceBudget | Pass real frame intervals to sample. Multiply backing resolution by the returned scale. It drops to a minimum of 0.5 under sustained load and recovers gradually. CPU-heavy simulations need separate profiling. |
| bytes, images, cache | Load trusted same-origin files. Supply a custom decoder through cache(load, dispose) for models or other formats. Clear on unload. A custom loader owns its network policy. |
| mixer, dialogue | Load a map of audio names to URLs. Resume on a user gesture. Music and voice each use a single channel. Effects overlap. Use volume, stop and destroy for lifecycle management. Dialogue advances explicitly with next and supports caption-only use. |

## Content pipeline

The examples include generated media. To regenerate Night Relay assets, use Python 3 with Pillow and FFmpeg with the Flite filter and SLT voice. Edit `lines.json` and run `npm run assets`. Each unique alphabetic sound ID becomes a WAV basename. The script draws an eight-frame sheet and synthesizes the music, effects and narration locally. Replace the voice WAVs after generation for recorded performances. Keep your masters separately because regeneration overwrites generated files. The runtime accepts other art and audio through its loaders. Treat content as trusted build inputs and verify rights before distribution.

## Verification and limits

```sh
npx playwright install chromium firefox
npm test
npm audit
npm pack --dry-run
```

The suite checks timing, animation, scene transitions, collisions, cache disposal, adaptive quality, 2D gameplay in Chromium and Firefox, and 3D gameplay in Chromium with software WebGL. It samples 120 animation frame intervals during each 2D run. Check real phones, browser audio policies, sustained play, memory, GPU load and asset sizes for each release. A 60 Hz display gives roughly 16.7 ms per frame.

The runtime targets modern browsers. The demos use a restrictive content security policy. The built-in fetch helper omits credentials and rejects redirects and remote origins. It does not bound decoded file sizes. Use reviewed assets. Avoid loading an entire large soundtrack into decoded buffers. Stream long tracks separately.

This first release provides rendering integration and common game systems. Advanced rigid-body physics, networking, editor tooling, skeletal animation, streaming worlds and scientific simulation require additional libraries or application code. Fixed stepping alone does not ensure network determinism or scientific accuracy.

## Contributing

Keep renderer dependencies optional. Include a small reproducible test for new behavior and an example for new public APIs. Report the browser, device, scene and frame-time distribution for performance changes. See [AGENTS.md](AGENTS.md) for the project map and [LICENSE](LICENSE) for terms.
