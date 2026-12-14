# LumenPlay CLI

Use the 0.2.0 developer preview tarball with Node 22.23 and npm 10. The authoring package includes compiled runtime modules, pinned CLI dependencies and recipes. No TypeScript build or registry account is required. The smaller lumenplay runtime tarball is for importing modules into a website.
Start in an empty folder with [six editable project templates](projects.md).


Follow the [gallery walkthrough](gallery.md) to package multiple exports for an existing website.

## Install in a separate tools directory

Download `lumenplay-cli-0.2.0.tgz` and `report.json` from the [GitHub release](https://github.com/IdoCohen560/LumenPlay/releases/tag/v0.2.0) or build a local candidate with `npm run release:check`. Compare the tarball digest with the CLI entry in a trusted report.json. Keep the tools directory outside the games an agent can edit. The following POSIX shell example starts in the candidate directory.

```sh
KIT="$PWD/lumenplay-cli-0.2.0.tgz"
mkdir tools games
npm install --prefix "$PWD/tools" --offline --ignore-scripts --no-audit --no-fund "$KIT"
export PATH="$PWD/tools/node_modules/.bin:$PATH"
cd games
lumen capabilities --json
lumen templates --json
lumen doctor --json
```

Browser checks use the matching Playwright Chromium installation. If the browser is missing, provision it before working offline. With network access approved, run `node ../tools/node_modules/lumenplay-cli/node_modules/playwright/cli.js install chromium` from games. The browser may also need OS libraries. The tarball contains no browser binaries. Optional speech uses trusted system tools. The isolated drawing command requires a Linux x64 host with Bubblewrap, prlimit and namespace support.

## Windows PowerShell

Start in the extracted starter kit on a local Windows drive. Use a trusted copy of report.json and a fresh folder for tools and games. These commands use the bundled dependencies and set the browser cache only for this shell. Use npm.cmd and lumen.cmd directly so PowerShell does not need to run script shims.

```powershell
$ErrorActionPreference = 'Stop'
$package = 'lumenplay-cli-0.2.0.tgz'
$report = Get-Content -Raw -LiteralPath .\report.json | ConvertFrom-Json
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $package).Hash -ne $report.sha256.$package) { throw 'CLI digest mismatch' }
New-Item -ItemType Directory -Path tools,games | Out-Null
npm.cmd install --prefix "$PWD\tools" --offline --ignore-scripts --no-audit --no-fund "$PWD\$package"
if ($LASTEXITCODE) { throw 'CLI installation failed' }
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $env:LOCALAPPDATA 'LumenPlay\browsers'
$cli = "$PWD\tools\node_modules\.bin\lumen.cmd"
$playwright = "$PWD\tools\node_modules\lumenplay-cli\node_modules\playwright\cli.js"
```

If the matching browser is missing, run `node $playwright install chromium` once with network access before the following offline check. In a new session restore the cache variable and the paths to the tools.

```powershell
Set-Location games
& $cli doctor --probe chromium --json
if ($LASTEXITCODE) { throw 'Chromium unavailable' }
& $cli init Prism --template prism --json
if ($LASTEXITCODE) { throw 'Project creation failed' }
& $cli build --project Prism --base /play/ --json
if ($LASTEXITCODE) { throw 'Build failed' }
& $cli verify --project Prism --build build --json
if ($LASTEXITCODE) { throw 'Verification failed' }
```

## Check the host

Run `lumen capabilities --protocol 1 --json` for the accepted flags in result.syntax, their value types in result.optionTypes and the tool inventory in result.tools. Use each value option once. The inventory reports executable presence. For a live check use `lumen doctor --probe chromium --json` or choose webgl2 for the adventure player. Other probe IDs are firefox, webkit, flite, espeak-ng and isolate. Use trusted host settings only. A successful probe checks a fixed sample. Exit 5 identifies a missing or unusable tool. Each template lists its verification tools and applicable voice providers under checks.

Browser probes report `result.webAudio` separately from the pixel test. A silent click requests an audio context and closes it. For games requiring Web Audio, check for `running-then-closed`. The other outcomes are `unavailable`, `failed` and `timeout`. A successful graphics check can coexist with missing audio support. The probe cannot establish audible output.

## Build and verify

```sh
lumen init Prism --template prism --json
lumen solve --project Prism --json
lumen build --project Prism --base /play/ --json
lumen verify --project Prism --json
```

Serve the contents of Prism/build under /play/ on a static server. Use a fresh workspace for each new game. For 3D, preview the bundled recipe names, lengths and hashes before copying them.

```sh
lumen examples --dry-run --json
lumen examples --json
lumen landscape --file recipes/forest.json --review forest-shots --json
lumen adventure build --file recipes/post.json --out island --json
lumen adventure verify --out island --json
```

The examples command refuses existing destinations. Use `--out NAME` to select a new child folder. Keep relative recipe references together. Copying inputs never executes the included orbits.js drawing example. The adventure command generates local music, effects and captions by default. Serve island as a separate website directory.

New adventure builds automatically suspend rendering and audio when the game scrolls out of view. Check `result.embedding` from `adventure verify` for the scrolling and manual pause test results.

For a collection game use `lumen init Orchard --json`, inspect rules and discover `lumen schema patch --json`. Preview a revision-bound edit setting winCount to three, apply it, then run `lumen play --project Orchard --capture win --json`. Build and verify as above. Keep the source project, edit journal and capture files outside the deployed directory. Only deploy after reviewing the output.

## Check your own inputs

After copying the examples and building Prism, run the following commands from games.

```sh
lumen schema replay --json
lumen replay --project Prism --build build --file recipes/prism-replay.json --dry-run --json
lumen replay --project Prism --build build --file recipes/prism-replay.json --capture final --json
```

Change the JSON steps and expected move counts to check specific interactions. A mismatch identifies the first failing step. Use verify separately for the complete game. Collection play and verify follow the authored winCount by default. Use `--case collect-5` to enforce five pickups independently of the saved rules or `--case collect-three` for the Orchard handoff.

## Export an animated story scene

With the examples in games/recipes, create and verify the standalone player from the terminal.

```sh
lumen studio --file recipes/studio.json --changes recipes/crossing-edits.json --player --out crossing --json
lumen studio --file recipes/studio.json --changes recipes/crossing-edits.json --player --build crossing --json
```

Serve crossing as a static website. Add --speech to both commands to generate and check English narration with local FFmpeg and the Flite SLT voice. Use a fresh output directory for each build. Enable voice in the player before starting playback.

## Build Sunset Crossing

From the games directory with the example files copied, inspect the available moves and solve the resource puzzle before exporting.

```sh
lumen schema rules --json
lumen studio --player --file recipes/studio.json --rules recipes/crossing.json --dry-run --json
lumen studio --player --file recipes/studio.json --rules recipes/crossing.json --out sunset --json
lumen studio --player --file recipes/studio.json --rules recipes/crossing.json --routes recipes/crossing-routes.json --build sunset --json
```

Edit the meter limits, costs, camera times, entity positions and outcome states in crossing.json. The dry run searches for a win and checks that every reachable combination can reach an ending. Add --speech to the build and verification commands for narrated turns with a local Flite voice. The standalone game supports buttons, number keys and touch.

Set `"saveSlot": "flight"` on a turns rules document to save locally after every move. Inspect result.verification.progress after verify for the reload and restart checks. Saves belong to the current browser, game directory, slot and gameplay digest. Edited text keeps the same save. Rule changes may start a new one. Storage failures leave the game playable.

For clickable scene locations, add `"hotspot": {"x": 420, "y": 160}` to an action in rules. Use the 960 × 540 scene coordinates, x from 80 to 880 and y from 80 to 460. Space simultaneously available markers at least 160 units apart. Buttons and number keys remain available. Inspect result.verification.routes for the action IDs tapped directly on the artwork. See [scene choices](studio.md#place-choices-on-the-scene).

For the turns template, add optional branches to an action to vary its destination after meter changes. Each entry needs a unique **to** and a nonempty **when** array of meter, min and max conditions. Zero matches use the action’s own **to**. Multiple matches or unreachable destinations fail validation. The generated tests cover action and destination pairs. Inspect result.game.coverage.uncoveredTransitions when checking saved routes.

Use `lumen schema routes --json` to inspect the playthrough format. Generate candidate expectations with `lumen studio --player --file recipes/studio.json --rules recipes/crossing.json --cover --dry-run --json`. Review and save only `result.game.suite`. Pass the saved file with `--routes` on later runs to detect changed choices, costs or outcomes. The installed crossing-routes.json covers all 13 actions.

## Platform games

Run these commands from the directory containing the examples.

```sh
lumen schema platform --json
lumen schema score --json
lumen schema skin --json
lumen platform --file recipes/bellrise.json --skin recipes/bellrise-skin.json --score recipes/bellrise-score.json --solve --dry-run --json
lumen schema inputs --json
lumen platform --file recipes/bellrise.json --routes recipes/bellrise-routes.json --dry-run --json
lumen platform --file recipes/bellrise.json --out ridge --json
lumen platform --file recipes/bellrise.json --routes recipes/bellrise-routes.json --build ridge --json
lumen platform --file recipes/bellrise.json --routes recipes/bellrise-routes.json --build ridge --capture recipes/bellrise-shots.json --soundtrack --out review --json
```

Set `"saveSlot": "ridge"` on the platform document for local checkpoint, bell and level saves. Verify reports reload and retry checks per level in result.progress.checked. A changed layout, speed or jump starts separate progress.

Edit the 24 by 13 maps with dots for air, # for solid ground, = for one-way ledges, S for start, * for bells, C for checkpoints, ! for hazards and E for the exit. Supply one timed route per level. Use direction −1, 0 or 1, a jump boolean and ticks at 60 Hz. Preview partial routes to inspect positions and events. Finish each route exactly on the exit after collecting all bells. Verification checks the saved site and replays keyboard and touch through restart. The static export includes the artwork generator and synthesizer.

After editing the map try `lumen platform --file recipes/bellrise.json --solve --timing --dry-run --json`. Save `result.inputs` as a routes file for later checks. Use `--solve --build ridge` to find and verify a fresh solution. Use either `--solve` or `--routes` in one invocation. The bounded planner can miss playable paths. Its exit 6 diagnostic gives the affected level and partial progress.

With `--timing`, the simulator shifts each change of input one and two ticks in either direction, independently. Inspect `result.timing` for misses and falls. Late wins within six more ticks count as missed deadlines. The original route is the one used for browser playback.

## Send a game to another author

Run `lumen handoff pack --project Orchard --zip --play --json` to create Orchard/transfer/handoff.json for editing and site.zip for hosting. Review the game data before sharing. Pass result.digest separately through a trusted channel. From a fresh folder containing handoff.json, use the same CLI package and replace HASH with that digest including its sha256 prefix.

```sh
lumen handoff inspect --file handoff.json --digest HASH --json
lumen handoff open --file handoff.json --digest HASH --out Restored --json
```

Both commands rebuild and check the expected manifest. Open regenerates local instructions and starter code. Custom scripts, unrelated files and undo history are excluded. Narrated transfers require --speech on each command and matching speech tools. To intentionally adopt a newer player, use the [pinned rebuild workflow](release.md#rebuild-a-transfer-with-an-updated-player).

## Review a game visually

Use `lumen play --project Orchard --review draft --json` to capture desktop and mobile layouts. After a build run `lumen verify --project Orchard --build build --review screens --json` to record the checked build hash. Each command creates a fresh directory under the project with a review.json report and gameplay PNGs. Read result.review.frames for dimensions, scroll overflow and checkpoint state. Inspect the images for blank scenes and clipped controls. Mobile layout uses a touch-enabled Chromium viewport. Keep the review directory outside your hosted files.

## Customize a 3D mission

Set `"saveSlot": "courier"` in adventure.json to enable Continue in the route chooser. A fresh route replaces local progress. Verify checks both routes after reopening and reports result.progress.checked.

After `lumen init Island --template adventure --json`, inspect the adventure document and replace /mission/routes with two objects. Each has a distinct label, an ordered stops array of unique zero-based light indices, a finish of home or last and an ending title. Replace /lights to add an optional prompt ID to a destination. Define the line in the firefly document's dialogue array first. Use play --review screens and read result.runs for the checked route orders and voice bindings.

## Compare 3D rendering performance

Use [island-route-1 or island-route-2](adventure.md#profile-a-complete-route) to measure frame pacing and response during a complete delivery. Run `lumen profile --project Island --case island-idle --json` on an adventure project. After a four-second warmup the CLI records 120 animated WebGL frames. Check result.frameMs, result.budget and result.levels. The artifact path is relative to Island. Save that trace for a comparison with --baseline PATH after editing /quality/resolution, /quality/shadows or /quality/antialias. Keep /quality/targetHz and the other project inputs unchanged. Headless measurements cannot certify device performance.

For adventure projects, [change the default keys and controller settings](adventure.md#configure-controls) with a revision-checked edit. The exported pause menu lets players adjust them during play.

## Check performance evidence offline

Run `lumen device build --out device-site --json` to produce a static measurement site. Only serve device-site. Keep raw downloads and reviews private.

```sh
lumen device prepare --out device-results --json
lumen device measure --browser chromium --run smoke --out samples --json
lumen device gate --project samples --json
lumen device matrix --project device-results --json
```

The last two checks intentionally exit 6 for smoke data and empty hardware profiles. Read result.blockers for one device or result.results for the matrix. Collect three cold and three warm five-minute runs with instrumentation plus a cold and a warm control without instrumentation for each profile. Store raw downloads beside that profile's review.json and document the manual checks before rerunning the matrix. Exit zero indicates readiness for human review. Hardware identity and actual operating conditions require independent confirmation.

For visible Chrome and Edge runs, see the [installed desktop browser guide](devices.md#run-an-installed-desktop-browser). Run `lumen help device --json` for the required profile. Budget about 42 minutes per browser for a full run.

Run `lumen device remount --json` to investigate repeated loading in headless Chromium. Check result.warnings and result.shallowBytes.delta. The [diagnostic guide](devices.md#diagnose-repeated-mounts-from-the-terminal) explains the separate passes for counters and heap snapshots. Keep this JSON outside the device matrix.

For the remount record, open /games/index.html, select **Warm up**, then select **Run 5 cycles** four times. Record bytes, documents, nodes and listeners in review.json at baseline and each pause. Keep the same memory measurement method throughout. For [manual calibration](devices.md#measure-repeated-mounts-on-a-device), enter three reference runs under manualMemory. Read manualLimitBytes from the matrix for that slot and save it as remount.limitBytes before starting the candidate. Preserve the original measurements identified by memoryEvidence. Missing data, over-budget samples, extra documents, nodes or listeners and memory rising at all four steps block matrix approval. Investigate flagged trends with the device's profiler.

## Preview and pin a website update

An editor can change a game between inspection, export and testing. Use the revision from the approved edit and the manifest hash from the reviewed build preview. All six templates support this workflow. This example starts with the Prism project above and leaves its existing build intact.

```sh
set -eu
revision=$(lumen inspect --project Prism --json | node -e '
  const state = JSON.parse(require("node:fs").readFileSync(0,"utf8"))
  if (!state.ok) process.exit(1)
  console.log(state.revision)
')
plan=$(lumen build --project Prism --out next --base /games/prism/ --revision "$revision" --dry-run --json)
printf '%s\n' "$plan"
```

Review the base path, total uncompressed bytes, file count, largest files and manifestHash. A dry run compiles the game without creating the destination. It can use temporary files and local speech tools. After approval, continue in the same shell.

```sh
digest=$(printf '%s' "$plan" | node -e '
  const preview = JSON.parse(require("node:fs").readFileSync(0,"utf8"))
  if (!preview.ok || !preview.result.dryRun) process.exit(1)
  console.log(preview.result.manifestHash)
')
lumen build --project Prism --out next --base /games/prism/ --revision "$revision" --digest "$digest" --json
lumen verify --project Prism --build next --revision "$revision" --digest "$digest" --json
```

Keep both values with the review. The manifest hash covers the URL base and exported file hashes. It is distinct from the source revision and any transfer file digest. Keep speech settings consistent. A revision conflict exits 3. A manifest mismatch exits 6. Inspect the difference before accepting new values. For another update, choose a fresh output name. Only the verified site's contents belong in the web root.

## Pipe a patch from a terminal client

Every template accepts a single JSON patch on standard input via `edit --stdin`. Use the patch schema listed by `templates --json`. Send the same bytes for preview and application. Read the preview diff and proposed revision before deciding to apply it. This POSIX example starts in the games directory with a fresh destination.

```sh
lumen init Meadow --template collect --json
lumen schema patch --json
patch=$(lumen inspect rules --project Meadow --json | node -e '
  const {ok,revision}=JSON.parse(require("node:fs").readFileSync(0,"utf8"))
  if (!ok) process.exit(1)
  console.log(JSON.stringify({schemaVersion:1,document:"rules",baseRevision:revision,
    operations:[{op:"replace",path:"/winCount",value:3}]}))
')
printf '%s' "$patch" | lumen edit --project Meadow --stdin --dry-run --json
```

After review, use the same terminal session to apply the patch, build and test it.

```sh
printf '%s' "$patch" | lumen edit --project Meadow --stdin --request-id meadow-win-1 --json
lumen build --project Meadow --base /play/ --json
lumen verify --project Meadow --case collect-three --json
```

An agent can send serialized JSON directly to the child process's stdin and close the pipe. Avoid constructing shell commands from game data. Use one input source per edit. The byte limits are 65,536 for collect and prism and 131,072 for platform, turns, studio and adventure. Close the stream within ten seconds. The CLI rejects interactive input, malformed UTF-8, duplicate JSON keys and oversized patches. A stale revision requires a fresh inspection and preview.
