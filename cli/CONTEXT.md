# Authoring CLI

Start with [the terminal guide](../docs/cli.md). The CLI runs from the checkout under Node 22. It is separate from the ESM runtime distribution.

- tools.mjs provides [tool discovery and explicit probes](../docs/cli.md#check-the-host-before-authoring). Keep discovery passive and test checks against a disposable project in tests/cli.mjs.
- source-schemas.mjs maps managed data to fixed compiler schemas. recipe.mjs supplies the structural checks shared by standalone commands and [project repair](../docs/projects.md#repair-a-project).
- author-project.mjs handles the four JSON project starters. See [project handoff](../docs/projects.md) and tests/author-project.mjs.
- adventure-input.mjs probes action state in the isolated verification frame. See [controls](../docs/adventure.md#configure-controls) and tests/player.mjs.
- handoff.mjs rebuilds the managed documents with the installed compiler before transferring projects. See tests/project-handoff.mjs. For player updates use [pinned rebuilds](../docs/release.md#rebuild-a-transfer-with-an-updated-player).
- export.mjs checks source revision and manifest pins, measures build previews and checks staged bytes before publication. See [pinned updates](../docs/installed.md#preview-and-pin-a-website-update).
- review.mjs collects desktop and mobile checkpoints from reviewed browser runs and publishes PNGs after successful checks. See tests/author-project.mjs.
- options.mjs shares argument parsing with the trial observer. lumen.mjs handles machine output and command discovery. common.mjs bounds file and piped patch input. replay.mjs validates authored input checks. runner.mjs restricts those checks to reviewed games and compares checked exports with the source before launching a browser.
- device.mjs serves the trusted release fixtures in memory for browser measurements. resilience.mjs checks missing scenes, failed saves and graphics recovery. remount.mjs collects repeated-mount samples. release/memory.mjs computes and rechecks calibration. release/device-report.mjs validates raw trace groups. release/matrix.mjs defines the shared profile folders and checks operator records for the installed device commands. See [device checks](../docs/devices.md) and tests/device.mjs.
- upgrade.mjs checks approved legacy runtime fingerprints and writes a new backup and migrated project. See tests/upgrade.mjs and [migration guidance](../docs/release.md).
- gallery.mjs packages trusted static exports with gallery/ and src/embed.ts. platform-embed.mjs checks host behavior against reviewed players. See [website integration](../docs/gallery.md) and tests/gallery.mjs.
- platform.mjs exports and verifies [platform games](../docs/platform.md). src/platform.ts owns the portable controller. The reviewed player and art are in platform/.
- platform-search.mjs uses the same controller to plan no-fall routes and measure input timing sensitivity. Test with tests/platform.mjs.
- platform-capture.mjs checks selected replay ticks and compares keyboard and touch screenshots. See [frame capture](../docs/platform.md#inspect-a-playthrough).
- platform-audio.mjs checks browser sound controls and renders route mixes with the reviewed player. See [soundtrack checks](../docs/platform.md#review-game-audio).
- platform-score.mjs validates music and event voices and predicts cue timings with src/sequencer.ts. See [score authoring](../docs/platform.md#compose-a-score) and tests/sequencer.mjs.
- platform-skin.mjs shares sprite validation with recipe.mjs and checks clips and level palettes. See [skins](../docs/platform.md#animate-a-custom-character) and tests/platform-skin.mjs.
- rules.mjs checks the state graph and resource limits for turn-based games. studio/rules.js owns transitions shared by the browser and solver. studio/progress.js checks opt-in local checkpoints against the exported reachable turns. See tests/rules.mjs.
- routes.mjs generates and checks saved turn snapshots with [per-destination coverage](../docs/studio.md#conditional-destinations). studio-check.mjs replays their actions in Chromium.
- studio.mjs shares edit validation with studio/document.js. studio-check.mjs compares player bytes and checks captions, timeline probes and choice destinations in a nested browser page. studio/voice.js uses the audio clock for optional narration. isolate.mjs launches the isolated worker for the drawing protocol. See tests/studio.mjs and tests/isolate.mjs.
- nav.mjs replays [NPC decisions](../docs/agents.md). network.mjs runs [replication traces](../docs/network.md) in memory. The WebSocket fixture lives in multiplayer/.
- stage.mjs and bvh.mjs compile [motion and cinematic previews](../docs/stage.md). See stage-preview/ and tests/rig.mjs and tests/cinema.mjs.
- audio.mjs renders [spatial routes](../docs/audio.md) in offline Chromium. dialogue.mjs checks branching scripts and exports the static inspector.
- generate.mjs orchestrates [recipes](../docs/generation.md) with recipe.mjs, artwork.mjs and sound.mjs. assets.mjs validates and packs local files. Check tests/generate.mjs and tests/assets.mjs.
- cook.mjs combines trusted compilers into [level packs](../docs/levels.md). cook-cache.mjs stores local generation results. texture.mjs encodes mipmapped BC1. Check tests/cook.mjs.
- graph.mjs and graph-preview/compile.js generate bounded material shaders. See tests/graph.mjs.
- effects.mjs, water.mjs and volume.mjs cover [particle budgets and visual simulations](../docs/effects.md). effect-preview.mjs exports fixed built-in modules.
- landscape.mjs exports the [forest inspector](../docs/landscape.md) and checks repeated routes with --review. See tests/landscape.mjs. shaders.mjs exercises built-in WebGL variants.
- tiles.mjs exports a [tile preview](../docs/tiles.md). simulate.mjs runs [bounded physics traces](../docs/physics.md) with the selected provider.
- adventure.mjs owns the [3D game export](../docs/adventure.md), immutable releases and reviewed verification routes. adventure/mission.js validates saved deliveries and adventure/travel.js searches around obstacles.
- adventure-profile.mjs instruments a trusted compiled player for WebGL frame and resolution traces. profile.mjs checks matched baselines and summarizes timing. See [3D profiling](../docs/adventure.md#profile-a-3d-game).
- model.mjs builds GLBs from bounded recipes and validates embedded sources. See [model authoring](../docs/models.md), viewer/ and tests/model.mjs. Viewer scripts and Three.js come from the trusted checkout.
- common.mjs bounds input and resolves paths. project.mjs owns the template, rule checks, revision and project inputs. transactions.mjs owns locking and recovery. scene.mjs validates puzzle layouts. profile.mjs stores and compares timing traces.
- runner.mjs validates reviewed source bytes, exports a static site and drives the fixture through intercepted requests in Chromium.
- Browser checks use reviewed players and fixed data compilers. Review any expansion of this trust boundary before enabling new executable inputs.

## Check

Build with `npm run build`, run `node --test tests/cli.mjs` and inspect `npm pack --dry-run`. Recreate fixtures after changing compiled runtime files. A template mismatch must fail closed.
