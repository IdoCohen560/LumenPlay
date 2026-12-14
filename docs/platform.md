# Author a 2D platform game

Bellrise uses three hand-authored maps, a 60 Hz character controller, original procedural Canvas artwork and locally synthesized Web Audio. Try the [levels](../recipes/bellrise.json) and their [winning routes](../recipes/bellrise-routes.json) with a built source checkout. With the installed toolkit, run `lumen examples` in a new directory and replace `node cli/lumen.mjs` with `lumen`.

```sh
node cli/lumen.mjs schema platform --json
node cli/lumen.mjs schema inputs --json
node cli/lumen.mjs platform --file recipes/bellrise.json --routes recipes/bellrise-routes.json --dry-run --json
node cli/lumen.mjs platform --file recipes/bellrise.json --out ridge --json
node cli/lumen.mjs platform --file recipes/bellrise.json --routes recipes/bellrise-routes.json --build ridge --json
python3 -m http.server 4191 --bind 127.0.0.1 --directory ridge
```

Open [the site](http://127.0.0.1:4191/). To deploy, serve the export directory together at a static subpath. Routes stay outside the site. Play with the arrows or A and D, hold Space for a full jump and release early for a shorter hop. Hold a direction and Jump together on mobile. Use R to restart a level. Enable sound for the melody and movement cues.

## Resume after leaving the page

Platform games start fresh by default. To enable local saves, set `"saveSlot": "ridge"` next to the title in the platform document. For an existing project, include the following operation in a [source patch](projects.md#safe-edits) for document platform.

```json
{ "op": "add", "path": "/saveSlot", "value": "ridge" }
```

Run `lumen build --project Hills --out saved --json` and `lumen verify --project Hills --build saved --json`. The CLI replays keyboard and touch input, then separately checks reloads using keyboard input. Each entry in result.progress.checked identifies the zero-based stage, saved tick, bell count, whether a checkpoint was reached, retry and next stage. The verifier samples the first checkpoint before completion, falling back to a bell or fall. A zero tick indicates the route had no such event. Every level still gets a retry and completion check.

The game resumes at the last grounded checkpoint or the start, retaining collected bells and falls. R and the restart button reset only the current level. Finishing saves the next level immediately. Completing the final level prepares a new run. The game batches changes for up to 200 ms and attempts to flush on hide or page exit. A sudden process termination can lose recent events.

Saves belong to browser storage, site directory, slot and a digest of the ordered maps, speeds and jumps. Renaming a level, changing a skin or editing a score keeps the save. A physics or layout change starts a separate save. A blocked or full store leaves the game playable and can leave a prior checkpoint active. Sound requires a user gesture after reload. Treat saves as player-controlled convenience data. They cannot establish a competitive score.

For a custom runtime use `platformer(level).saveCheckpoint()` on the active controller and call `restoreCheckpoint(record)` on a controller with the same level. Preserve a map identifier alongside the versioned record. The controller validates the checkpoint cell, collected bell cells and falls before mutating state. Cell indices count from zero in row-major order. Restore resets velocity and held input and never grants a win.

## Map contract

Provide a title and one to twelve named levels. Each map in the player template is 24 columns by 13 rows. Each cell has one symbol.

| Cell | Meaning |
| --- | --- |
| . | Air |
| # | Solid tile with walls and ceiling |
| = | Pass through from below and land from above |
| S | Exactly one start with a supporting tile |
| * | Bell collected on contact |
| ! | Hazard that sends the player to the latest checkpoint |
| C | Flag activated by grounded contact, with a supporting tile |
| E | Exactly one exit, unlocked when all bells are collected |

Each level defines speed between 8 and 40 and jump between 32 and 76 in units of 1/256 tile per tick. Gravity adds two velocity units per tick, up to a falling speed of 96. Bellrise uses 24 and 54, giving 5.625 tiles per second and a full jump height of about 2.74 tiles. The controller accepts a jump shortly after leaving a ledge and buffers a jump pressed just before landing. Falling below the map behaves like touching a hazard. Bells persist through falls. Restart resets the map.

## Find a winning route after a map edit

Use `--solve` to generate new inputs directly from the current maps. No reference route is read. To save the plan as a regression test, first preview it, extract the inputs, and then check the exported game with the saved file.

```sh
node cli/lumen.mjs platform --file recipes/bellrise.json --solve --timing --dry-run --json > plan.json
node -e 'const p=require("./plan.json");if(!p.ok)throw Error(p.diagnostics[0].code);require("node:fs").writeFileSync("candidate-inputs.json",JSON.stringify(p.result.inputs,null,2)+"\n",{flag:"wx"})'
node cli/lumen.mjs platform --file recipes/bellrise.json --routes candidate-inputs.json --build ridge --json
```

To solve and replay the export directly, use `--solve --build ridge` in place of the saved route. Use `--solve --out NAME` to require a successful simulation before generating a site. Keep a reviewed `--routes` file to catch regressions when a different path can still win.

The [planner](../cli/platform-search.mjs) tries walking and jumping in both directions, changes how long the jump is held and stops horizontal movement early for shorter landings. It uses the same controller as the player, avoids falls, and favors progress toward remaining bells or the exit. It groups landing positions within a quarter-tile grid. The generated path is one working route. It may be longer or harder than a route chosen by a person.

Each `result.search` entry gives the winning tick count, landing states expanded and simulated ticks including replays. Search stops at 750 expanded states or three million simulated ticks per level, with eight million simulated ticks shared across the recipe. All generated routes must also pass the usual input and tick limits. If the CLI exits 6 with `PLATFORM_SEARCH_INCOMPLETE`, inspect the level pointer, best observed state, up to 16 outstanding target cells in zero-based column and row order, and partial inputs. An empty partial list means the start was the best observed position. A failed search leaves the site untouched. A level can still be playable with other inputs, particularly midair direction changes or deliberate checkpoint respawns.

## Measure timing sensitivity

Add `--timing` to a successful simulation with either `--solve` or `--routes FILE`. For each change in direction or jump, the CLI moves that boundary one or two ticks earlier or later, leaving every other boundary and the total duration unchanged. A positive shift extends the preceding segment. A negative shift shortens it. The probe skips changes that would create an invalid segment length.

Read `result.timing` by level. A variant passes if it wins by the original deadline with no more falls than the baseline. The report includes tested, skipped, passed, failed and late counts and details of the first 16 failures. A late finish still counts as a failure. The optional `extra` field shows how many more ticks were needed when holding the last input for up to six extra ticks with no further falls. `firstFall` identifies the first fall in the original time window. Use the segment pointer and offset to reproduce the change.

These tests run in the simulator. When verifying a browser export, the original winning route plays on keyboard and touch. The sensitivity report is advisory and does not change the route or judge human difficulty. For example, an early jump that hits a hazard and a slightly delayed arrival at the exit can both miss the deadline for different reasons.

## Write and repair a playthrough

The inputs file contains `schemaVersion` 1 and a `routes` array with one list of actions per level in order. For example, the first two segments below run right for 25 ticks and stand still for two. The third jumps right.

```json
[
  {"direction":1,"jump":false,"ticks":25},
  {"direction":0,"jump":false,"ticks":2},
  {"direction":1,"jump":true,"ticks":39}
]
```

1. Start with a few segments. Hold direction −1 for left, 0 for neutral or 1 for right. A jump begins on a false-to-true transition. Include a release before jumping again.
2. Run a dry run and inspect `result.levels[].frames`. Each segment reports cumulative ticks, feet position in tiles, vertical velocity per tick, checkpoint cell index, falls, collected count and timed events. The origin is top left. Shorten or extend a segment to adjust the takeoff point.
3. Stop exactly on the finish event. Each level allows 128 segments of 1–300 ticks each. The whole playthrough is limited to 18,000 ticks. Map validation alone cannot establish reachability. Use the build check for a full playthrough.

The verifier compares all exported bytes to the trusted player, compiled modules and map before opening a nested site. Chromium replays the same segments with keyboard and multi-touch input at desktop and phone viewport sizes. A controlled frame clock and read-only state probe exist only in the verifier. It compares the player with the simulation after every segment and checks completion, level transitions and restart. The first divergent segment includes the route pointer, expected state and actual state. The check covers the supplied path and cannot establish physical device frame timing or human difficulty.

## Reuse the controller

The independent `lumenplay/platform` module accepts rectangular maps from 6 × 4 through 128 × 64. It imports without a DOM. Supply your own artwork, controls and audio to build a different game. The template's drawing code is separate from simulation.

```js
import {platformer} from 'lumenplay/platform'
import {clock} from 'lumenplay'
import {visibleLoop} from 'lumenplay/visibility'

export function mount(canvas, level, readInput, draw, onEvent) {
  const game = platformer(level)
  const tick = clock(() => {
    for (const event of game.step(readInput())) onEvent(event)
  })
  const loop = visibleLoop(canvas, elapsed => {
    tick(elapsed)
    draw(game.state(), game.hasBell)
  })
  loop.start()
  return () => loop.destroy()
}
```

Supply `{direction, jump}` to each step. Use `hasBell(column, row)` to draw remaining pickups. See [the player](../platform/game.js) for interpolated movement, audio and touch input and [the tests](../tests/platform.mjs) for controller edge cases.

## Inspect a playthrough

With the ridge export above, capture five moments on each of two Chromium viewports. The [sample shot list](../recipes/bellrise-shots.json) covers spawn, flight, landing, a pickup and the end card.

```sh
node cli/lumen.mjs schema shots --json
node cli/lumen.mjs platform --file recipes/bellrise.json --routes recipes/bellrise-routes.json --build ridge --capture recipes/bellrise-shots.json --out review --json
node cli/lumen.mjs platform --file recipes/bellrise.json --routes recipes/bellrise-routes.json --build ridge --capture recipes/bellrise-shots.json --baseline review/manifest.json --out repeat --json
```

Use one to twelve entries like `{"level":1,"at":"52"}`. Levels start at one. The string "0" selects spawn. Other decimal strings select the state after that many simulation steps. Event names jump, land, bell, checkpoint, fall and finish select the first occurrence in that level. Use `result.levels[].frames[].events` from a route dry run to pick later occurrences by tick. Missing events, duplicate resolved ticks and points past the finish fail before capture. Use --solve in place of --routes for exploration, then pin the inputs for repeat comparisons.

Each PNG includes the HUD and controls. Read `result.capture.frames` or manifest.json for the input held during the step, state, score, level title, viewport, PNG hash and raw canvas pixel hash. Keyboard runs at 1280 × 820 and simulated touch at 390 × 844. The fixed clock preserves normal rendering interpolation, so a moving character can appear one step behind its simulation coordinates. Touch capture suppresses Chromium's transient tap flash and applies button highlights from held inputs. The website stays unchanged.

Use a fresh sibling directory for each run. Both input modes must complete verification before the CLI saves the images (24 MiB total limit). A baseline must use identical route data and resolved frame positions. Frame comparison uses digest fields and comparison keys. Image paths inside the manifest are never opened. Exit 6 with PLATFORM_VISUAL_MISMATCH retains the new files and lists changed frames in diagnostics. A changed viewport with unchanged canvas points to differences outside the game drawing or in image encoding. Compare on the same Chromium version, fonts and host configuration. These checks do not measure real device frame rates.

## Review game audio

Run these commands with the ridge export above. Combine --soundtrack and --capture FILE to review pictures and sound in one pass.

```sh
node cli/lumen.mjs platform --file recipes/bellrise.json --routes recipes/bellrise-routes.json --build ridge --soundtrack --out audio-review --json
node cli/lumen.mjs platform --file recipes/bellrise.json --routes recipes/bellrise-routes.json --build ridge --soundtrack --baseline audio-review/manifest.json --out audio-repeat --json
```

Inspect `result.capture.audio.playback` for keyboard and simulated touch results. After a restart, Chromium activates the actual sound button and an analyser checks the signal sent to the audio destination. The verifier dispatches pagehide and pageshow, checks suspension and resumption, mutes, then requires fresh signal on unmute. PLATFORM_PLAYBACK identifies the failing mode and phase. Physical speakers, latency and OS interruptions still require device checks.

Open each level-N.wav alongside level-N.json. The cue sheet records each note's tick, frequency in Hz and kind. Effects also carry a gameplay signal. To locate a cue in the mono 24 kHz PCM file, multiply its tick by 400 samples. The verifier runs the player again with its synthesis graph on an offline audio clock, skips drawing, checks the final simulation state and compares effect ticks with gameplay events. Landing is silent with the default score. The mix includes a one-second tail for decays and omits the sound button confirmation tone. It represents the ideal 60 Hz timeline. The CLI rejects silent or clipped output. Find duration in seconds, normalized peak and note counts in `result.capture.audio.tracks`.

Keep the baseline manifest and its adjacent WAV files together. The CLI derives each file name from the level number and verifies its length and SHA-256 hash before launching Chromium. Comparison checks cue sheet digests, WAV headers and every sample. One integer step of 16-bit rounding is allowed per sample because Web Audio may mix voices in a different order. PLATFORM_AUDIO_MISMATCH retains the new output and reports the level, maximum sample difference and whether the cues changed. Use the same browser and machine for comparisons.

## Compose a score

Use [the sample score](../recipes/bellrise-score.json) to change the music and movement sounds without editing JavaScript. Preview the first twelve cues per level, build a fresh site, then listen to the same solved route.

```sh
node cli/lumen.mjs schema score --json
node cli/lumen.mjs platform --file recipes/bellrise.json --score recipes/bellrise-score.json --solve --dry-run --json
node cli/lumen.mjs platform --file recipes/bellrise.json --score recipes/bellrise-score.json --out scored --json
node cli/lumen.mjs platform --file scored/game.json --build scored --solve --soundtrack --out mixes --json
```

The compiler embeds the score in game.json. Keep the original inputs for edits. Either include a score property in your map or pass --score FILE. Combining both gives DUPLICATE_SCORE. Omit both to retain the original music and effects. Verification also recognizes the earlier unscored player by its exact SHA-256 digest.

- Set schemaVersion to 1. Supply one pattern for the whole game or one per level. Music restarts on each level and retry.
- Choose 30 to 240 BPM and one to four subdivisions per beat. A pattern loops over one to 128 steps. Use an empty array for a rest, a single MIDI note like [69] for A440, or up to four notes like [57, 64, 69] for a chord. Player notes range from 24 to 96. See the [sequencer](audio.md#sequence-notes-on-simulation-ticks) for timing.
- Give each pattern a wave (sine, triangle, square or sawtooth), durationMs from 30 to 900 and gain from 1 to 4 percent per note. Leave room for simultaneous effects and long decays.
- Give jump, land, bell, checkpoint, fall and finish separate effects. Each takes a note, wave, durationMs and gain from 1 to 12 percent. The default player keeps landing silent. Custom scores voice every landing.
- Inspect result.score.levels with --routes or --solve. Each entry counts individual notes and effects and previews the first twelve cues in playback order. Tick 1 is the first gameplay step and corresponds to sequencer tick zero. Finish suppresses new music on that tick. Without route inputs the preview is empty.
- Use --soundtrack to compare every scheduled browser cue against the CLI prediction. PLATFORM_CUE_MISMATCH reports the first difference. The mix also checks for clipping. Reduce gain, chord size or duration if needed. The sound button keeps a fixed confirmation tone outside the score.

## Animate a custom character

Try the [sunbird skin](../recipes/bellrise-skin.json) on the same maps. It includes six pixel frames, four animation clips and a different landscape palette for each level.

```sh
node cli/lumen.mjs schema skin --json
node cli/lumen.mjs platform --file recipes/bellrise.json --skin recipes/bellrise-skin.json --dry-run --json
node cli/lumen.mjs platform --file recipes/bellrise.json --skin recipes/bellrise-skin.json --score recipes/bellrise-score.json --out alpine --json
node cli/lumen.mjs platform --file alpine/game.json --solve --build alpine --capture recipes/bellrise-shots.json --soundtrack --out alpine-review --json
```

Use --skin FILE or embed the object in the map's skin property. Providing both returns DUPLICATE_SKIN. Omit both for the original procedural fox. The exported game.json includes the visual data and any custom score. Verification checks the player and renderer together against reviewed versions.

Set schemaVersion to 1. Provide one scene for all levels or exactly one per level. Use six-digit hex colors. The three sky colors run from the top to the horizon. Ridges run from distant to near. Stone colors paint the base and two facets. Grass colors paint the edge and highlight. Set sun, trees and bell individually.

The sprite field accepts the pixel format from a generated asset recipe, including its id, palette, fps, pivot and frames. Draw the character facing right. Use one to 32 rectangular frames with matching dimensions up to 48 by 48. Each row is a string. A dot represents transparency and every other character must name a palette color. Each frame needs a visible pixel. The player builds a sprite sheet once on level entry and scales the longest side to 40 canvas pixels. Set pivot to [0.5, 1] to align the bottom center with the character's feet. Artwork and mirroring leave movement and collision bounds unchanged.

Each clip is a list of one to 64 zero-based frame indices. Repeat an index to hold its pose. The player starts each clip at its first frame and loops at the sprite's fps. Grounded movement selects run or idle. Airborne movement selects rise or fall by vertical velocity. Reduced motion holds the first frame of each clip. Inspect result.skin.cycles for durations in seconds. With --capture, each rendered frame in result.capture.frames includes pose.clip and pose.frame for a custom character. The coordinates in state describe the controller. The canvas also applies the normal movement interpolation.
