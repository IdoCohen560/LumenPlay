# Build a 3D delivery game

Glimmer Post is a complete playable example of the adventure template. Choose either route, light each lantern, collect optional fireflies and return to the post office. The static game uses a skinned character, two cameras, locally generated media and versioned assets. Use a built checkout with Node 22, the pinned dependencies and Playwright Chromium.

```sh
node cli/lumen.mjs schema adventure --json
node cli/lumen.mjs adventure build --file recipes/post.json --out island --json
node cli/lumen.mjs adventure verify --out island --json
python3 -m http.server 4191 --bind 127.0.0.1 --directory island
```

Visit [the local island](http://127.0.0.1:4191/). For English voice add --speech to the build command on a machine with FFmpeg and Flite SLT. Captions work without synthesis. Use View for a higher camera. Walk with WASD or the arrow keys, hold Shift to run, or tap the island or a numbered destination. Escape pauses or resumes.

## Author and verify

Copy the recipes directory to your own workspace. Edit [post.json](../recipes/post.json) and keep the level path relative to that file. A full path to the CLI works from another directory. Set --project to an existing workspace for output and cache storage. The --file argument resolves from the calling directory.

- Choose a title, home position, circular travel radius and two to eight named destinations. Coordinates are X and Z in meters. Without a mission, the first route follows the array and the other reverses it. Leave room around tree trunks and between destinations. Avoid placing UI targets behind one another at either camera angle.
- Bind a character and environment by their recipe IDs. Both need near and far versions. Supply idle, walk and run clip names. The example plays the same stride clip at two different speeds. Animation timings and the courier model scale belong to this template.
- The [level](levels.md) must have cues in its startup group. Bind a looping music track, a one-shot pickup and a greeting line ID. The browser begins audio after a player gesture. Declared sound and model bindings are checked before activation.
- The shipped layout assumes a small, flat island with axis-aligned obstacle proxies. Hosts with other movement or physics needs can use the [renderer and animation modules](rendering.md) directly.

The verifier loads the currently selected build from a nested, intercepted origin. It compares the bundled runtime and active files against trusted local code and digests before launching. It exercises both route choices with touch, a pause and resume, camera switching, a win and restart. It uses a desktop and a phone-sized Chromium viewport. Access to arbitrary project scripts remains disabled. Passing this check does not establish real phone performance, actual speaker output or visual quality for every custom layout.

## Continue a delivery

New projects start fresh by default. Add `"saveSlot": "courier"` at the top level of the adventure document to enable local saves. For a managed project use a [source patch](projects.md#safe-edits) with this operation.

```json
{ "op": "add", "path": "/saveSlot", "value": "courier" }
```

After reopening the game, start delivery to see the route selector. Continue shows the saved route name and completed light count. It returns to the last completed stop, or home before the first stop. It restores gathered fireflies and elapsed play time. The next objective uses the current caption language. Selecting either fresh route replaces the saved run. Completing a route clears it. Voice and music unlock on a player gesture.

The player saves on route selection, pause, suspension and completion. Deliveries and firefly pickups are grouped for up to 150 ms. Closing the browser abruptly can lose recent events. Progress belongs to a browser storage area, site directory, slot and digest of the home, radius, ordered light positions, routes and world models. Text, voice and quality adjustments preserve the save. Changed route geometry or world data can start a separate save. Blocked or full storage leaves the game playable. Local records are player controlled and unsuitable for competitive timing.

Run `lumen build --project Island --out saved --json`, then `lumen verify --project Island --build saved --json`. Supply --speech to both commands for narration. Inspect result.progress.checked for both branches. The verifier reopens the game after one stop or before the first stop on a single-light route ending there. It checks the next objective, firefly count and completion cleanup. An index equal to the number of lights represents home. Earlier pinned releases require their matching CLI or an [explicit rebuild](release.md#rebuild-a-transfer-with-an-updated-player).

## Moving around obstacles

The island controller checks straight paths against the expanded collision rectangles. A blocked tap starts a quarter-meter grid search. The player processes up to 1,024 cells per update and checks a one-millisecond time target every 16 cells. A new tap, directional input or a change of play mode cancels the previous search. The planner visits at most 14,000 cells. Narrow passages or a long detour can exhaust the search even if a manual path exists. See the [navigation measurements](plan/evidence/adventure.md#island-path-search).

## Recover interrupted downloads

The start button reports level and model preparation. Each asset download gets up to two ten-second attempts under the [download policy](assets.md#download-policy). If a player module or required asset fails to load, Try again reloads the game document. Inside an iframe this keeps the surrounding website in place. The HTML and boot script must load for the recovery button to work. Browser module imports use the browser's network timing.

Missing optional voice clips leave captions and other available audio in place. The sound button describes partial audio availability. Assets explicitly listed in the level startup group are required. A damaged required file stops startup. Recheck the deployed game files and cache if a retry fails. The CLI verifier continues to require every authored recording for a narrated build.

## Incremental export

Build again into the same managed directory after editing a recipe. Generated data, runtime and release descriptors use content hashes. Only index.html selects the active version and is replaced after the checks succeed. Old clients continue to use the descriptor referenced by their own page. Preserve the previous result.revision and select it again with the matching toolchain.

```sh
node cli/lumen.mjs adventure activate --out island --revision HASH --json
node cli/lumen.mjs adventure verify --out island --json
```

Activation checks the runtime against this checkout. Older releases made with different engine files need their matching checkout. Keep .lumen private and serve only the exported directory under HTTPS or localhost. Upload immutable resources before the entry page. Keep prior files available to active clients. To distribute only the latest generation, build to a new directory. Three.js and LumenPlay notices travel with the runtime. The browser requires WebGL 2. The template reports graphics failure if unavailable.

## Embedding the adventure

New exports use [visibleLoop](rendering.md#pause-games-outside-the-viewport). Scrolling the entire game out of view suspends animation and the game's audio context. Scrolling back resumes the route without simulating time spent away. Manual pause and tab hiding during play require Resume. Keep the release descriptor, hashed runtime folder and media together. To keep a previous build available for verification, retain the matching CLI archive when switching runtime versions.

The CLI also tests the game inside a scrolling iframe. Inspect `result.embedding` for offscreen suspension, audio suspension, preservation of manual pause and successful resume. The verifier observes WebGL clears and the actual audio context during this check. It leaves the exported site unchanged. The check cannot establish physical speaker output or GPU power consumption.

## Author two missions

Create an editable project and inspect its routes. New projects include a mission object with editable labels, introductory text, action verb, pause title, home name, progress phrase and two choices.

```sh
lumen init Island --template adventure --json
lumen inspect adventure --project Island --json
lumen schema adventure --json
```

Save this patch in routes.json alongside Island. Replace HASH with the complete top-level revision from inspect. The two routes may overlap. Each route visits one to eight distinct zero-based indices in lights. The player sees consecutive marker numbers in the chosen order. Unused destinations disappear. The home finish adds a final trip to the starting location. The last finish ends at the final destination.

```json
{
  "schemaVersion": 1,
  "document": "adventure",
  "baseRevision": "HASH",
  "operations": [
    {
      "op": "replace",
      "path": "/mission/routes",
      "value": [
        {"label": "Island express", "stops": [1, 2], "finish": "last", "ending": "Iris is awake"},
        {"label": "Round trip", "stops": [2, 0, 1], "finish": "home", "ending": "Back before sunrise"}
      ]
    }
  ]
}
```

```sh
lumen edit --project Island --file routes.json --dry-run --json
lumen edit --project Island --file routes.json --json
lumen build --project Island --json
lumen verify --project Island --build build --review screens --json
```

Use a [linked edit](projects.md#edit-linked-documents-together) to change dialogue and its references in one revision. For separate edits to dialogue at a destination, add a line to the firefly document's dialogue array first. For example use `{"id":"iris","locale":"en","speaker":"Iris","text":"Look for the violet light."}`. Replace the full lights array in a second edit with the new revision, keeping positions and colors and adding `"prompt":"iris"` to the Iris entry. The caption appears when Iris becomes the active objective. The player selects the browser locale, then the language, then the first available line. Reaching the next objective stops the previous voice. Use --speech on both build and verify for local narration.

Read result.runs for the two checked orders, endings and prompts. The browser verifier matches decoded WAV bytes to playback calls in an English Chromium session. result.play.deliveries is the first route's destination count. Review images capture the first route on desktop and the second in a mobile viewport. A final approach image shows either the home trip or the last target before a last-stop win.

A recipe without mission keeps the original default routes. To add a mission to such a recipe, copy the complete object from a freshly initialized project, adjust its indices and validate. Keep earlier releases and handoffs with their matching CLI. The mission runtime changes the trusted executable hashes.

## Profile a 3D game

A new adventure includes a quality object in adventure.json. Recipes without it use the same defaults.

```json
{"targetHz":60,"resolution":"auto","shadows":"auto","antialias":true}
```

- targetHz accepts 30, 60 or 120. It guides adaptation and profile thresholds. It does not cap the browser refresh rate.
- resolution accepts auto, full or reduced. Auto adjusts the backing surface between 50% and 100% per dimension using the [performance budget](rendering.md#adjust-resolution-at-runtime). Full preserves the normal pixel ceiling. Reduced fixes the scale at 62.5%. The DOM and game coordinates retain their normal size.
- shadows accepts auto, on or off. Auto switches off at 62.5% scale and below and re-enables at 87.5% and above.
- antialias requests smoothing at WebGL context creation. It defaults to true. Changing it requires a fresh game load. Check result.antialiasActive for the observed context setting.
- cacheScenery is optional. It allows the renderer to reuse the island and foliage between frames when antialiasing and shadows are both inactive. Set it to false to force direct rendering. See [the comparison workflow](#compare-cached-scenery).

Run a profile from the folder containing Island. Save the first response outside the project.

```sh
lumen profile --project Island --case island-idle --json > before.json
BASE=$(node -p 'require("./before.json").artifacts[0].path')
```

Use a [source patch](projects.md#work-from-the-terminal) on the adventure document to replace /quality/resolution with full, then compare.

```sh
lumen profile --project Island --case island-idle --baseline "Island/$BASE" --json
```

The CLI compiles a temporary copy, launches headless Chromium with a 960 by 680 viewport, chooses the first route and leaves the animated character at home. After four seconds of warmup it records 120 frames. Only the measurement copy receives instrumentation. Review the following fields before deciding which settings to ship.

- result.levels lists changes in the backing size, scale and shadows. Check result.frameMs for interval percentiles and result.budget for the 1.1 and 2 times target limits at p95 and p99. Each hitch exceeds twice the target period.
- result.updateMs covers the game update. result.drawSubmissionMs includes the camera, effects and WebGL submission through screen.draw. GPU completion and presentation remain unknown. droppedMs records the simulation time beyond the 70 ms per-frame cap. Heap estimates are approximate.
- The local .lumen trace includes raw timings, CPU model and browser renderer details. Review before sharing. Baselines must match the environment, scene inputs and target. Quality switches can differ. The comparison is advisory. A regression flag compares p95 and hitch count with the previous trace. A faster run can still miss the budget.

Repeat profiles in alternating order while keeping host load steady. Run verify --review separately for movement, voice cues and screenshots. Idle smoke tests cannot certify gameplay performance on physical devices. Keep previous builds and handoffs with the matching CLI as runtime hashes change.

## Configure controls

New adventure projects include a controls object. Recipes that omit it start with arrow keys and WASD for walking, either Shift for running and standard gamepad support. To change the defaults for a fresh Island project, run `lumen inspect adventure --project Island --json` and replace HASH in keys.json with the returned revision.

```json
{
  "schemaVersion": 1,
  "document": "adventure",
  "baseRevision": "HASH",
  "operations": [{
    "op": "replace",
    "path": "/controls",
    "value": {
      "up": ["KeyI"],
      "left": ["KeyJ"],
      "down": ["KeyK"],
      "right": ["KeyL"],
      "run": ["Space"],
      "gamepad": "off"
    }
  }]
}
```

```sh
lumen edit --project Island --file keys.json --dry-run --json
lumen edit --project Island --file keys.json --json
lumen build --project Island --json
lumen verify --project Island --build build --review controls-review --json
```

Give each action one or two unique physical KeyboardEvent.code values. Use KeyA through KeyZ, the four arrow codes, ShiftLeft, ShiftRight or Space. Key labels reflect physical positions and can differ from the letters printed on a local keyboard. Repeated assignments return DUPLICATE_CONTROL with the conflicting locations. Set gamepad to standard or off. With standard mapping, the first connected standard controller uses the left stick or D-pad to walk and the bottom face button to run. A blocked controller API leaves keyboard and touch available.

Movement requires a focused game canvas. Tab leaves the canvas, and focus loss clears held keys. Escape on the canvas pauses play. Open Controls to change keys or toggle the controller. Selecting an occupied key swaps two existing assignments. Choose a free key when filling an empty alternate. Reset controls restores the author's defaults. Player preferences last until reload. Resume returns focus to the canvas.

Inspect result.input from verify for keyboard, Tab traversal, remapping and gamepad checks. The gamepad result is simulated or disabled. Test physical devices and host permissions separately.

## Profile a complete route

Use these workloads to measure travel and delivery with the game running. The first follows the first choice at 960 × 680 with the near models. The second follows the second choice at 390 × 844 with the far models. Both use headless Chromium and touch input. A small viewport does not emulate a phone's processor. Include --speech for local narration when FFmpeg with Flite is available.

```sh
lumen profile --project Island --case island-route-1 --speech --json > first.json
lumen profile --project Island --case island-route-2 --speech --json > second.json
BASE=$(node -p 'require("./first.json").artifacts[0].path')
lumen profile --project Island --case island-route-1 --speech --baseline "Island/$BASE" --json
```

The profiler warms up for four seconds, taps the next marker and records frames through arrival. It repeats until the authored ending, including the trip home when required. It skips the intervening automation waits. Each frame interval still begins at the preceding animation callback. A stalled trip, missing motion, inactive music context or wrong ending fails the run. A trace can include up to 4,096 measured frames and 2 MiB. The movement check allows 15 seconds per leg after the tap.

- result.route.legs reports the stop index, first and last measured frame, distance in meters and time from marker click to arrival. The home marker uses the number of lights as its index. The raw samples include the zero-based leg and distance moved since the last draw.
- inputToDrawMs starts at the DOM click event, after touch recognition. It ends when the first draw with a changed player position has been submitted. Browser presentation and physical touch latency are outside this interval.
- Compare identical workloads, narration options, viewport, scene and target. The number of frames can change with rendering speed. result.comparison.hitchRateDelta is the new fraction of frames over twice the target interval minus the previous fraction. A positive delta or a p95 increase exceeding both 1 ms and 10 percent flags a regression. Review the actual frame budget separately.
- Use verify --review separately to check audio cues, both routes and screenshots. Inspect [the measured results](plan/evidence/adventure.md#moving-route-profiles) before choosing quality settings.

## Compare cached scenery

The adventure renderer can draw stationary scenery once and keep its color and depth for later frames. The courier, animated effects and markers still render every frame. Stored depth lets a tree hide an actor behind it. The cache refreshes after changes to camera, viewport, resolution, objective lighting or graphics context. A moving shadow requires direct rendering. Multisampled canvases also use direct rendering to preserve edge coverage. A rejected framebuffer allocation switches the player back to direct rendering.

Use a [source patch](projects.md#work-from-the-terminal) to replace the whole /quality field on the adventure document. First use this value for a direct rendering baseline.

```json
{"targetHz":60,"resolution":"full","shadows":"off","antialias":false,"cacheScenery":false}
```

```sh
lumen profile --project Island --case island-route-1 --json > direct.json
BASE=$(node -p 'require("./direct.json").artifacts[0].path')
```

Inspect the latest revision. Set /quality/cacheScenery to true and repeat the same workload.

```sh
lumen profile --project Island --case island-route-1 --baseline "Island/$BASE" --json
```

Check result.scenery for the measured frame counts. Direct frames draw the entire scene. Refresh frames populate the cache and reuse frames read it. A refresh during warmup or between legs is outside the recorded frames. The trace records the mode on each sample. Use island-route-2 for a separate phone-sized comparison.

The extra render target holds an sRGB color texture and a depth texture. Budget roughly eight bytes per backing pixel, about 5 MiB at 960 × 680, plus graphics driver overhead. Keep direct rendering on devices where that memory or the extra full-screen pass costs more than drawing the scenery. Default projects still request antialiasing. Review [timing and visual checks](plan/evidence/adventure.md#scenery-cache-trials) before choosing a preset.
