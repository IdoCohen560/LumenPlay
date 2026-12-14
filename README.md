# LumenPlay

**v0.2.0 developer preview** · [Download the starter kit](https://github.com/IdoCohen560/LumenPlay/releases/download/v0.2.0/LumenPlay-starter-kit.zip) · [Install the CLI](docs/installed.md) · [Release notes](https://github.com/IdoCohen560/LumenPlay/releases/tag/v0.2.0)

> **Hardware testing is ongoing.** Use this preview for development and prototyping. Timing checks passed on Windows Chrome, Edge and Firefox, Mac Safari and an iPhone 16 Pro Max. Android, lower-powered iOS hardware, mid-tier phone startup under limited bandwidth and hands-on reviews remain open. Test your own games on their target devices before deploying. APIs may change before 1.0. See the [device test guide](docs/devices.md).

[Development plan](docs/plan/README.md) · [Capability register](docs/plan/gaps.md) · [Proposed terminal workflow](docs/plan/terminal.md)

An MIT-licensed TypeScript toolkit for browser games. Bring a Canvas, WebGL or custom renderer. Use the complete loop, drive a simulation from an existing loop, or import individual utilities. The ESM runtime has zero production dependencies. The API is experimental.

Maintainers can run `npm run release:kit` to [build the six editable starters and playable gallery](docs/release.md#build-the-starter-kit).

[Distribution, website integration and upgrades](docs/release.md) covers the 0.2.0 developer preview. Run `node cli/lumen.mjs templates --json` to choose [an editable starter](docs/projects.md) and [review proposed edits](docs/studio.md#review-an-agent-proposal) before applying them.
Use [project transfers](docs/projects.md#transfer-an-editable-project) to send another author editable source and a matching website ZIP.

Assemble [a game gallery or an embedded player](docs/gallery.md) from trusted exports.

Build [Bellrise or your own platform game](docs/platform.md) with text maps, [animated sprites and scenery](docs/platform.md#animate-a-custom-character), [editable music and effects](docs/platform.md#compose-a-score), automatic route search and keyboard and multi-touch playthroughs.

Run [website device checks](docs/devices.md) from a browser or CLI. The [handoff evaluator](docs/handoff.md) checks an Orchard build, prepares a fresh repair workspace and replays both results. The [batch report](docs/handoff.md#compare-independent-trials) checks the six-pair terminal trial records and flags reused evidence.

## Terminal authoring

Install the [offline CLI package](docs/installed.md) to use `lumen` from a separate game workspace. Follow the [working CLI walkthrough](docs/cli.md) for the collect starter. Run `node cli/lumen.mjs capabilities --json` in this checkout to discover commands. The CLI can preview rule changes, test keyboard and touch gameplay in Chromium, measure frame timing and verify a static export. For custom code use the runtime directly.

Edit a [2D scene and timeline](docs/studio.md), replay its edit log and download a standalone player. Preview [bounded drawing extensions](docs/isolation.md) on supported Linux hosts.

Build a playable [3D delivery game](docs/adventure.md) or use [camera management and animation blending](docs/rendering.md) in a custom renderer.

The [Prism walkthrough](docs/scenes.md) shows how to author a puzzle through data, search for a solution and replay the exported game. The optional `lumenplay/scene` entry supports hierarchical 2D scenes, prefab overrides and state-preserving reloads.

Preview [tile maps and batched sprites](docs/tiles.md) or run [2D and 3D physics scenes](docs/physics.md) from JSON.
Inspect [streamed terrain, instancing and shader tiers](docs/landscape.md).
Export [WebGPU water, particle bursts and WebGL2 atmosphere](docs/effects.md).
Build [turn-based games with branches, resource costs and checked win paths](docs/studio.md#build-a-turn-based-game). Place [clickable choices on the artwork](docs/studio.md#place-choices-on-the-scene).

Author [spatial mixes, multilingual voices and branching dialogue](docs/audio.md).
Replay [NPC paths and decisions](docs/agents.md) or inspect [multiplayer prediction and reconciliation](docs/network.md).
Inspect [BVH transfers, foot placement, cloth and timed facial animation](docs/stage.md).

The [simulation systems guide](docs/systems.md) covers event delivery, state transitions, object pooling, worker scheduling, adapters and tick replay.

See [player controls and saves](docs/player.md) for input mapping, translations and checkpoint migration.

Build sprites, materials, music and dialogue with the [local recipe workflow](docs/generation.md).

Generate a rigged character, environment and standalone WebGL preview with the [3D model guide](docs/models.md).

Combine them into a [streamable level pack](docs/levels.md) with startup groups, texture variants and incremental generation.

Use the [asset pack guide](docs/assets.md) to validate, package and load small local asset collections.

## Make a game

Use Node 22 and npm. From a source checkout run

```sh
npm ci --ignore-scripts
npm run create -- ../my-game
cd ../my-game
python3 -m http.server 8080 --bind 127.0.0.1
```

Open [your game](http://127.0.0.1:8080/). Tap the glowing apple or use the arrows. Edit `rules.json` for speed and win count or `game.js` for custom behavior. Automated play and export require matching starter source. The generator refuses to replace an existing folder. It copies the compiled modules, so the result can go directly on a static host. Keep the engine license with your copy. Use any HTTP server for development.

## Play the examples

From the source checkout run `npm run dev`.

- [Night Relay](http://127.0.0.1:4173/demo/) uses Canvas 2D. Fly through six lights with arrows or touch. It demonstrates sprite animation, parallax, a looping score, sound effects, captions, and synthetic dialogue.
- [Orbital](http://127.0.0.1:4173/orbit/) uses Three.js and WebGL 2. Steer through rings with arrows or drag. Watch the frame rate and resolution scale. The example includes scene disposal, replay and graphics context recovery handlers.

Three.js is a development dependency for Orbital. For production, import Three.js through your bundler and preserve its license. The development server exposes only the files needed for the two demos.

## Use inside an existing site

Run `npm run build && npm pack` in the engine checkout. Install the resulting archive from the consuming project with `npm install /path/to/lumenplay-0.2.0.tgz`. No registry account is needed. The private package flag guards against accidental publication. The source license permits reuse.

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
| [visibleLoop](docs/rendering.md#pause-games-outside-the-viewport) | Import from lumenplay/visibility. Suspend animation when a game scrolls away, reset frame timing on return and keep manual pause independent. |
| clock, loop | Fixed 60 Hz by default. Pass Hz as the second argument of clock or fourth of loop. Excess time beyond five ticks per frame is dropped. The loop pauses in hidden tabs. |
| scenes | Request a replacement with change(factory). On the next tick the latest factory runs and the old scene is disposed. Factories are synchronous. Preload before switching. |
| surface, controls | Use a focusable canvas with explicit CSS size, matching aspect ratio and touch-action none. Convert pointer events with point. Pass KeyboardEvent.code names to controls. |
| clip, sprite, track, lerp | Sample a looping or clamped horizontal sprite sheet, or interpolate numeric properties between ordered time and value pairs. |
| random, overlaps, collisions | Seed a repeatable sequence, test positive-size axis-aligned rectangles or enumerate intersecting pairs. Apply removals and movement after enumeration. The sweep direction and pair order depend on layout. Dense overlap can cost quadratic time. |
| performanceBudget | Pass real frame intervals to sample. Multiply backing resolution by the returned scale. It drops to a minimum of 0.5 under sustained load and recovers gradually. An ineffective quality reduction is reversed after the next sample window. CPU-heavy simulations need separate profiling. |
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

Optional adapters cover rigid bodies, skinned animation, streamed terrain and visual effects. Networking, editor tooling and physical validation remain open. Fixed stepping alone does not ensure network determinism or scientific accuracy.

## Contributing

Keep renderer dependencies optional. Include a small reproducible test for new behavior and an example for new public APIs. Report the browser, device, scene and frame-time distribution for performance changes. See [AGENTS.md](AGENTS.md) for the project map and [LICENSE](LICENSE) for terms.
