# LumenPlay Studio

Studio edits small 2D scenes and interactive caption sequences. Both the browser and CLI use the same [edit operations](../studio/document.js), scene hierarchy and cinematic sampler. The editor is optional. A terminal agent can write the project or an edit log directly.

## Open the sample

From a trusted checkout with dependencies installed, use a fresh output directory.

```sh
npm run build
node cli/lumen.mjs schema studio --json
node cli/lumen.mjs studio --file recipes/studio.json --out workspace --json
python3 -m http.server 8080 --bind 127.0.0.1 --directory workspace
```

Open http://127.0.0.1:8080/ to edit Sunset crossing. The CLI converts the embedded sprite recipes to local PNG atlases. Use the asset browser to drag a sprite onto the canvas or click a thumbnail to place it at the center. Select objects in the hierarchy or on the canvas. Drag to move, or use Object to change the local position, scale and angle. Reparenting keeps the world transform. Removing an entity also removes its children.

1. Click the 4s camera key. Set Pan X to 25, check Cut and set the keyframe. Scrub from three to four seconds to see the camera jump. Without Cut, adjacent keys interpolate. Light controls the image brightness. Pose moves animated sprites up or down by up to two local pixels.
2. Open Dialogue. Choose wind as the source and ridge as the target, enter a choice label and add it. To add a new caption, move the playhead to a free interval, enter a unique line ID, text and duration, then select Set at playhead. Reusing the ID updates that line. Overlapping lines are rejected.
3. Choose Preview and press Play from zero. Playback waits for a choice at wind and jumps to ridge when selected. The scene player renders captions and sprite animation. Export a [narrated player](#export-a-player-from-the-terminal) for local English speech or use the [audio tools](audio.md) for multilingual lines and mixing.

Undo and redo are local to this tab. Reloading discards unsaved edits. **Project JSON** downloads a new complete input. **Save edits** downloads only the operations and starting revision. **Export site** downloads a ZIP containing the current project, player, art and runtime files. Extract it and serve over HTTP, including under a nested path. The ZIP excludes the editor and ZIP library. Review asset licensing before sharing.

## Terminal replay

Get `result.digest` from a dry run of the starting project. Use that exact string as `base`. This example builds an edit log and checks it without writing an export.

```sh
node cli/lumen.mjs studio --file recipes/studio.json --dry-run --json > report.json
node --input-type=module <<'JS'
import fs from 'node:fs'
const base = JSON.parse(fs.readFileSync('report.json')).result.digest
const ops = [
  {op:'place', id:'gem', asset:'crystal', x:360, y:240},
  {op:'transform', id:'gem', matrix:[3,0,0,3,365,240]},
  {op:'parent', id:'gem', parent:'voyager'},
  {op:'key', at:4, camera:[25,0,1.2], light:1, pose:0.5, cut:true},
  {op:'line', at:6, id:'land', text:'Land here.', duration:1},
  {op:'branch', from:'wind', to:'ridge', label:'To the ridge'}
]
fs.writeFileSync('proposal.json',JSON.stringify({base,ops}),{flag:'wx'})
JS
node cli/lumen.mjs studio --file recipes/studio.json --changes proposal.json --dry-run --json
node cli/lumen.mjs studio --file recipes/studio.json --changes proposal.json --out revised --json
```

Substitute the downloaded edits file to replay an editor session. The digest hashes compact JSON in property order. A changed base returns `STALE_PROJECT`. A successful run includes world matrices and deterministic samples at the project's probe times. Samples describe each instant independently of the path taken through choices.

Matrices use Canvas order. Pass null as the parent to return to the scene root. Use `{"op":"remove","id":"gem"}` to remove a subtree. A project and its edit file each have a 64 KiB limit. History holds 128 operations. Save and reopen a project to start fresh. Scenes support 128 entities, 128 shots, 16 lines and 32 choices. Invalid edits stop the transaction before publication. Keep a copy of the source and generated edits together for review.

## Review an agent proposal

Ask a terminal agent to read `schema proposal`, compute the starting digest with a Studio dry run, then write a separate JSON file. The agent can work from the project file alone. The [sample proposal](../recipes/crossing-edits.json) places a marker and links two lines in the original Sunset crossing scene.

```sh
node cli/lumen.mjs templates --json
node cli/lumen.mjs schema proposal --json
node cli/lumen.mjs studio --file recipes/studio.json --changes recipes/crossing-edits.json --dry-run --json
```

Inspect `result.review` before applying. The diff includes changed records, removed descendants and draw order. Check the operation list for intermediate changes that cancel out. The CLI reports the starting revision and new digest separately. Omit `--dry-run` and supply a new `--out` to keep the original alongside the changed project. To roll back, use the original again.

Open the original editor and choose **Review proposal**. Select the same JSON file. Review the author, reported costs, operations and full diff. Scrub or play the preview, then discard or accept the entire group. Undo and redo each treat an accepted group as one step. Save edits includes the accepted operations and provenance. The standalone player contains only the resulting scene data. Review requires Web Crypto on localhost or HTTPS.

A proposal uses the same base and ops fields as an edit log. Optional `sources` entries cover sorted, non-overlapping spans of the operations. Set `start` to a zero-based index, `count` to the number covered, and include `author`, `summary` and `costUsdMicros`. A million microdollars equals one US dollar. Use null for unknown cost. The reported total remains unknown if any operation lacks cost information. Local replay incurs no provider charge. Attribution and upstream expenses are self-reported. Never include secrets or private prompts. The engine sends no proposal to a model.

For a follow-up, save Project JSON after acceptance and give that file to the next author. The next proposal must reference its digest. Studio checks the current scene even if the original tab has unsaved edits. A stale preview requires a new proposal against the current project.

## Export a player from the terminal

The player directory contains the static experience, project data, artwork, license and runtime modules. The editor, edit log, proposal metadata and ZIP library stay out of this directory. Review the project data and asset rights before deploying. The following commands use the Sunset crossing fixture and its existing revision-bound choice edit.

```sh
node cli/lumen.mjs studio --file recipes/studio.json --changes recipes/crossing-edits.json --player --speech --dry-run --json
node cli/lumen.mjs studio --file recipes/studio.json --changes recipes/crossing-edits.json --player --speech --out crossing --json
node cli/lumen.mjs studio --file recipes/studio.json --changes recipes/crossing-edits.json --player --speech --build crossing --json
python3 -m http.server 8080 --bind 127.0.0.1 --directory crossing
```

Omit --speech from all three commands for a captions-only site. Narration uses English Flite SLT through the trusted local FFmpeg executable. Set LUMEN_FFMPEG to its absolute path if needed. The preview checks the tool path and reports the planned line count without synthesizing audio. Generation reports duration, peak and SHA-256 per line. SPEECH_TOO_LONG indicates the text needs shortening or the timeline needs extra room. No partial site is published.

The --build check regenerates expected files in memory from the same input, edit log, flags and speech tool. It checks filenames and exact bytes, then serves only those bytes to Chromium under a nested /scene/ URL. It compares the requested timeline probes and captions, follows each choice from its source line, checks voice decoding when requested and tests horizontal fit at 390 × 844. This is emulation. A decode check does not establish voice quality or speaker output.

On the website select **Enable voice** and then **Play**. A choice freezes the animation while its prompt finishes. Selecting a path cancels the prompt and starts the destination. Dragging the playhead pauses playback. Play resumes partway through the matching clip. Muting leaves the animation running. Captions work with audio disabled and remain available if a clip fails to load. The editor ZIP continues to use captions only.

## Build a turn-based game

Use a Studio scene to draw the world and a separate [rules document](../recipes/crossing.json) to define the game. The example, Sunset Crossing, asks the player to guide a balloon to the far shore with three signals and enough fuel to land. The same rules system supports resource puzzles, turn-based encounters and branching stories.

```sh
node cli/lumen.mjs schema rules --json
node cli/lumen.mjs studio --player --file recipes/studio.json --rules recipes/crossing.json --dry-run --json
node cli/lumen.mjs studio --player --file recipes/studio.json --rules recipes/crossing.json --out game --json
node cli/lumen.mjs studio --player --file recipes/studio.json --rules recipes/crossing.json --build game --json
```

Use --speech consistently for optional local English narration when there are at most 16 states. The game speaks each state's text after voice is enabled. A new move cancels the previous clip. Text is always visible. Use buttons, number keys 1–9 or touch. Restart resets every meter. Reduced motion switches directly between poses and holds the sprite animation.

The rules file has schemaVersion 1. Use the following fields to author your own game.

| Field | Meaning |
|---|---|
| start | ID of the first play state |
| meters | Up to eight integer resources with id, label, initial and max. The lower bound is zero and max is at most 999 |
| states | Two to 64 entries. Each has id, title, text, outcome (play, win or lose), at, positions and hidden. Use at to sample the scene camera, lighting and pose at a time in seconds. Positions override root entity translations in the 960 × 540 world and move their children too. Hidden IDs suppress entire subtrees |
| actions | Up to nine per play state, 256 total. Use a unique id, from and to state IDs, a visible label, when and change. End states cannot have actions |

For an action to appear, each **when** entry must match the current meter value within its inclusive min and max. Every **change** adds a signed integer by to its meter. An action that would exceed a meter's limits is unavailable. Use empty arrays for unconditional or free moves. The player accepts data only. Keep scene branches empty because actions determine navigation. A timeline line does not trigger speech in this mode.

The dry run explores up to 2,048 reachable combinations of state and meter values. It rejects dead ends, unreachable rules, regions with no path to any ending and games with no winning path. A loop is allowed if the player can exit. The CLI returns a shortest action sequence for each reachable outcome, limited to 128 actions. The static player does not include the solver. For a new revision, inspect the dry run, export into a fresh directory, then use --build with the same inputs. Verification checks the site bytes before Chromium replays the reported paths with both keyboard and emulated touch. It compares state, resource values, labels for the current stage, action IDs and restart. Exhaustive exploration checks the logical transitions. Only the reported routes receive browser playback.

See [rules tests](../tests/rules.mjs) for invalid cases and the alternate route that lands with a daylight point remaining.

### Resume a turn-based game

A turns export starts fresh by default. To enable automatic local saves, add `"saveSlot": "flight"` to the rules document. In an existing project use a [source patch](projects.md#safe-edits) with the following operation.

```json
{ "op": "add", "path": "/saveSlot", "value": "flight" }
```

Run `lumen build --project Crossing --out saved --json`, then `lumen verify --project Crossing --build saved --json`. Inspect `result.game.progress` for the slot and gameplay digest. The browser takes the first move of a shortest win, reloads, checks the scene, choices and all meters, restarts, reloads again and compares the opening turn. Look for both resume and restart in `result.verification.progress`. Supply --speech on both commands for narrated builds. Voice stays off after reload until the player enables it again.

The export includes progress.json with up to 2,048 reachable combinations. Keep the entire site together when deploying. The player stores one state ID and its meter values after each choice, including endings. Restart and Play again save the opening turn. Two alternating browser storage entries allow recovery from a broken record. A future save version disables saving for that session. If storage is unavailable or full the player displays a warning and play continues. A failed write can leave the earlier turn active on the next reload.

Saves are scoped by browser storage, site directory, slot ID and a digest of the rules that govern play. The directory URL and index.html share a slot. Text, artwork and voice edits preserve progress. Changing costs, conditions, destinations or the ordering of rules can start a new save. Earlier saves remain in browser storage for the earlier build. Use different slots for separate games at the same path. Concurrent tabs share storage and the most recent successful write can replace another tab's progress.

A local player can edit storage and choose any reachable turn. This feature is for convenience and carries no authority over competitive results. Keep the matching CLI for older pinned transfers or [preview a player rebuild](release.md#rebuild-a-transfer-with-an-updated-player).

### Place choices on the scene

Use optional `hotspot` coordinates to place a numbered choice over a location in the artwork. Players can click a trail, tap a landing site or press the number shown beside the corresponding text action. The marker and text are two hit areas for one button. The same rules govern availability, costs, narration, saves and destination selection.

For a fresh turns project, inspect rules and confirm the first two actions are climb and current. Add the following operations to a [source patch](projects.md#safe-edits) with document `rules` and the current baseRevision.

```json
[
  {"op":"add","path":"/actions/0/hotspot","value":{"x":420,"y":160}},
  {"op":"add","path":"/actions/1/hotspot","value":{"x":710,"y":350}}
]
```

- Coordinates are measured on the rendered 960 × 540 scene from the top left. They stay fixed on the image during camera movement. Use whole numbers from 80 to 880 for x and 80 to 460 for y.
- Allow 160 scene units between marker centers when both choices are available. The compiler checks reachable meter combinations. Mutually exclusive choices can share a position. HOTSPOT_OVERLAP identifies both actions and the turn that makes them collide.
- A marker is 44 CSS pixels across. Below 300 CSS pixels of scene width or in browsers without container queries, use the labeled controls. Numbers follow the currently available choices. Use action IDs in route files.
- Moving a marker preserves saved progress. Preview an edit with `lumen edit --project Crossing --stdin --dry-run --json` and pipe the entire patch again without --dry-run to apply. Build and run `lumen verify --project Crossing --review screens --json` to inspect desktop and phone layouts. Check result.game.hotspots for the total and result.verification.routes for each touch run's optional hotspots list. Touch replay checks the button at the authored location and taps that point. An unmarked action uses its text button. Keyboard replay uses the existing shortcuts.

### Conditional destinations

A single button can have different results depending on inventory, remaining time or another meter. The action's **when** checks availability before costs. The optional **branches** check the updated values after all costs and rewards. Each branch needs a different destination and one to eight meter conditions. Every condition must match. When none match, the action uses its original **to** destination.

For example, in the turns starter, make landing with no reserve fuel lead to dusk. Inspect the rules to find the index of land. For the bundled ordering the following operation adds the condition to action 12. Use it inside a [source patch](projects.md#safe-edits) for document rules. Update the harbor and dusk text to explain the new requirement to players.

```json
{
  "op": "add",
  "path": "/actions/12/branches",
  "value": [
    { "to": "dusk", "when": [{ "meter": "fuel", "min": 0, "max": 0 }] }
  ]
}
```

Starting with current, pass, breeze, tower and detour leaves one fuel at the harbor. Land spends it and selects dusk. Starting with climb, pass, supply, tower and approach leaves two fuel. Land spends one and reaches home.

Use at most eight branches. The explorer rejects ambiguous matches in reachable turns and destinations that never occur, including an unused fallback. Inspect the action and pointer in the diagnostic. For an ambiguity, turn holds the values before the action and via lists up to 16 recent action IDs. Changing the destination does not consume another turn.

Use `lumen verify --project Crossing --json` after building the edited project. Its generated suite should cover 13 actions and 14 distinct action and destination pairs. For previously pinned exports use the matching player or [preview a rebuild](release.md#rebuild-a-transfer-with-an-updated-player) before replacing the transfer.

### Keep alternate paths under test

A game can remain solvable after an accidental cost change. Keep the expected choices and resources for important routes in version control. The [Sunset Crossing suite](../recipes/crossing-routes.json) exercises every action across five paths, including two paths that stop during play.

```sh
node cli/lumen.mjs schema routes --json
node cli/lumen.mjs studio --player --file recipes/studio.json --rules recipes/crossing.json --cover --dry-run --json > analysis.json
node -e 'const g=require("./analysis.json").result.game; require("node:fs").writeFileSync("candidate.json",JSON.stringify(g.suite,null,2)+"\n",{flag:"wx"})'
diff -u recipes/crossing-routes.json candidate.json
node cli/lumen.mjs studio --player --file recipes/studio.json --rules recipes/crossing.json --routes recipes/crossing-routes.json --build game --json
```

Use the same speech and scene options as the export. Use `--dry-run` in place of `--build game` for a fast check without a browser. Review a new baseline before accepting it. Generating expectations from changed rules on every run would silently accept regressions.

- `--cover` chooses from shortest paths to each action and destination pair, favoring paths that exercise the most remaining pairs. The result is deterministic. Coverage counts distinct action IDs and visited state and resource combinations in the suite alone. For this example it reaches 13 of 13 actions and 18 of 41 combinations. It cannot prove that every possible sequence works.
- `--routes FILE` checks the initial snapshot and each step against the saved state, exact meter values, outcome and ordered list of available actions. Name your own paths with unique IDs. Each starts from the same initial state. Suites allow 128 routes of up to 128 steps each, 512 steps total and 512 KiB per file.
- On exit 6, use the diagnostic pointer to find the first divergence or unavailable action. Review the rule change and expected result. Check `result.game.coverage.uncovered` for new actions. Check `result.game.coverage.uncoveredTransitions` for untested destinations even when every action appears.
- With `--build`, Chromium also plays every named route via keyboard and touch, checks the visible game after each move and restarts. The default ending checks still run. Test data stays outside the website.
