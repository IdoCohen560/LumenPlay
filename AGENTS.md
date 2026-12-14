# LumenPlay contributor map

- For feature planning and implementation start with the [roadmap](docs/plan/README.md), [gap register](docs/plan/gaps.md) and [work queue](docs/plan/execution.md). See [CLI context](cli/CONTEXT.md) and [current commands](docs/cli.md) for the implemented subset.

Start with [README](README.md) for setup and compatibility. This is a library with independent examples, so use standard source directories and the test runner instead of numbered workflow folders and generated status notes.

- [Device checks](docs/devices.md) and the [independent terminal evaluator](docs/handoff.md) use the release fixtures. Separate lab measurements and scripted rehearsals from external results.
- [Platform games](docs/platform.md) use editable maps, a portable movement controller and timed playthroughs.
- [Distribution and migrations](docs/release.md) use release/check.mjs and cli/upgrade.mjs. Keep release/source.json current and inspect public API changes before replacing the declaration baseline.
- [Studio](docs/studio.md) and [isolated drawing previews](docs/isolation.md) use separate authoring and execution paths.
- [Navigation](docs/agents.md) and [local multiplayer](docs/network.md) include terminal and browser replays.
- [Motion authoring](docs/stage.md) covers capture transfer, IK, cloth and cinematic sequencing.
- [Audio and dialogue](docs/audio.md) cover spatial mixes, score changes, voice generation and branching scripts.
- The [tile renderer](docs/tiles.md) and [physics adapters](docs/physics.md) have independent runtime entries and CLI probes.
- The [adventure template](docs/adventure.md) demonstrates [display and motion](docs/rendering.md) and incremental 3D game export.
- The [3D model workflow](docs/models.md) covers model recipes, the static WebGL inspector and validation.
- The [Prism template](prism/CONTEXT.md) demonstrates the [scene API](docs/scenes.md).
- Runtime and renderer contracts live in [src](src/CONTEXT.md).
- New game templates live in [starter](starter/CONTEXT.md).
- Canvas and offline content generation live in [demo](demo/CONTEXT.md).
- WebGL integration lives in [orbit](orbit/CONTEXT.md).
- Regression checks live in [tests](tests/CONTEXT.md).
- Build output in `dist/` is generated. Run `npm test` before sharing changes.
