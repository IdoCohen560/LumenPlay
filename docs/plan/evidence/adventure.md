# Display, motion and incremental game export · 2026-12-12

Run the [adventure guide](../../adventure.md) with a built checkout. The tests use Node 22 and Chromium with software WebGL on this host.

- UX01. [Player tests](../../../tests/player.mjs) navigate out of a frame into a host input and exercise denied controller access. [Adventure verification](../../../cli/adventure-input.mjs) checks each bound action, focus loss, shortcut handling, key swaps, reset and simulated standard gamepad input including disconnect. The custom project covers IJKL, Space and disabled gamepad input. Physical controller testing remains open.
- DATA04. The [game test](../../../tests/adventure.mjs) rebuilt one edited pickup track and added one WAV plus JSON metadata. The original release could be reactivated byte for byte. An absent animation binding left the current index unchanged. Modified executable bytes were refused. Both route orders won and restarted at a nested URL after rollback. The separately generated speech-enabled release also passed both routes. Revalidation still reconstructs GLBs. This evidence covers the adventure template.
- R01. [Display tests](../../../tests/render.mjs) forced Canvas fallback, changed width and camera under a 240,000 pixel cap, destroyed twice and rejected post-disposal drawing. The [model test](../../../tests/model.mjs) switched between perspective and orthographic views and forced WebGL loss and restoration through WEBGL_lose_context. The scene resumed drawing with both passes. See [fallback limits](../../rendering.md).
- R03. The inspector loaded both generated model tiers. The tests check map bindings and expected pass counts at high, low and disabled shadows. Six RGB landmarks from the 40 by 32 reduced reference views cover background, foliage, visor, torso, grass and path. A per-channel tolerance of 28 allows small differences in filtering. These thresholds are for the Chromium software fixture and do not certify other GPU drivers.
- AN01. A Three.js bone driven by the [motion tests](../../../tests/render.mjs) reached 0.2 radians mid-walk, remained continuous when interrupted, reached 0.5 mid-transition and 0.8 on the run pose, then returned to rest. Synchronized foot markers occurred once each across three loops at 30, 60 and 120 Hz. A one-second step crossed two complete run cycles with four ordered events.

The browser checks emulate touch and viewport changes. Physical phones, listening tests, model-family handoffs and production device budgets remain separate gates. The new modules are optional. Roll back by selecting a prior release built with the matching checkout.

## Editable mission routes

The [mission test](../../../tests/adventure.mjs) covers a two-stop route ending at the last light and a three-stop route returning home. Missing prompt IDs, repeated destinations, unknown indices and duplicate choice labels fail before export. The original unmodified recipe still passes both routes. The [CLI workflow](../../adventure.md#author-two-missions) uses the same adventure schema and source patches as the other editable projects.

A local run with --speech exercised both branches with an Iris prompt, checked the caption, matched the decoder input SHA-256 to the started Web Audio buffer, won and restarted. The verifier instruments its own test page. No hooks ship in the game. Each route has at most eight stops. A maximum of one prompt per light plus the greeting is selected for the active locale. Browser voice playback checks do not establish audible quality on hardware.

## Adaptive rendering smoke checks

Eight [raw island profiles](island-profiles/) used the same Glimmer Post alternate routes project, seed, first route and 960 × 680 Chromium 147 software WebGL viewport on Linux x64. The [profiler](../../../cli/adventure-profile.mjs) collected 120 consecutive idle frames after a four-second warmup. The profile matches the scene input digest separately from quality options. All eight runs targeted 60 Hz. Frame intervals below are in milliseconds, rounded to one decimal place.

| Order | Requested quality | Backing size | Shadows | p50 | p95 | p99 | Hitches |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Full | 960 × 680 | On | 66.7 | 116.6 | 133.2 | 120 |
| 2 | Auto | 480 × 340 | Off | 16.7 | 33.4 | 33.4 | 13 |
| 3 | Auto | 480 × 340 | Off | 16.7 | 33.4 | 33.4 | 12 |
| 4 | Full | 960 × 680 | On | 50.0 | 66.7 | 83.3 | 120 |
| 5 | Full | 960 × 680 | On | 50.1 | 83.3 | 83.4 | 120 |
| 6 | Auto | 480 × 340 | Off | 16.7 | 33.4 | 49.9 | 16 |
| 7 | Reduced | 600 × 425 | Off | 33.3 | 33.4 | 49.9 | 27 |
| 8 | Reduced, antialias disabled | 600 × 425 | Off | 16.7 | 33.4 | 50.0 | 14 |

The three adaptive trials reduced p95 versus all three full trials while reducing backing pixel count by 75% and dropping directional shadows. **All eight missed the 18.33 ms p95 target.** The first seven used default antialiasing before the explicit switch and observed context flag were added. Only the last run records antialiasActive. One pair is insufficient to isolate smoothing cost. The host is shared, SwiftShader uses the CPU and these are short stationary workloads. Confirm movement, load, transitions and sustained performance on hardware before choosing settings. On an earlier exploratory pass auto sometimes kept a higher scale when a test cut did not improve throughput. Inspect result.levels on each run.

To recompute the table locally after building, run the following from the engine root.

```sh
node --input-type=module <<'JS'
import fs from 'node:fs'
import {summarize} from './cli/profile.mjs'
const dir = 'docs/plan/evidence/island-profiles/'
for (const name of fs.readdirSync(dir).sort()) {
  const t = JSON.parse(fs.readFileSync(dir + name))
  const s = summarize(t.samples, t.profile.targetHz)
  console.log(name, s.frameMs, s.hitches.length, t.levels)
}
JS
```

## Moving route profiles

Eight [raw traces](route-profiles/) used the fresh Island adventure on Linux x64 with Chromium and SwiftShader. Run the [route profiles](../../adventure.md#profile-a-complete-route) with --speech. Trials 3 through 6 set /quality/antialias to false. Undo restored the original revision for the final two. Both routes visited three markers and returned home. All 32 legs produced motion with music running. No interval exceeded the simulation cap of 70 ms.

| Run | Route | Antialias | Frames | p95 ms | p99 ms | Hitches | 60 Hz budget |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 1 | On | 149 | 33.4 | 33.4 | 9 | Miss |
| 2 | 2 | On | 175 | 33.2 | 33.4 | 5 | Miss |
| 3 | 2 | Off | 175 | 16.8 | 33.4 | 5 | Miss |
| 4 | 1 | Off | 174 | 33.3 | 33.4 | 4 | Miss |
| 5 | 1 | Off | 174 | 33.3 | 33.4 | 3 | Miss |
| 6 | 2 | Off | 178 | 16.8 | 33.3 | 1 | Pass |
| 7 | 1 | On | 146 | 33.4 | 33.4 | 15 | Miss |
| 8 | 2 | On | 175 | 16.8 | 33.4 | 5 | Miss |

Seven of eight runs missed the combined frame thresholds. Route 1 used the desktop viewport and near model. It had fewer hitches without antialiasing in both trials but still missed p95. The smaller viewport on route 2 used the far model. Its final antialiased run also reached 16.8 ms p95. Scale changed between trials, and run 5 changed resolution mid-route. The short shared-host sample does not isolate the effect of antialiasing or justify a default change. The measured p99 limit is 33.333… ms, so timestamps near a two-frame interval can fall on either side of it. Keep the raw intervals for review. These runs do not establish physical hardware performance or audible voice quality.

## Scenery cache trials

The [eight saved traces](scenery-profiles/) use a fresh adventure template named Hills with [full resolution, shadows off and antialiasing disabled](../../adventure.md#compare-cached-scenery). Only cacheScenery changes within a route. The host ran headless Chromium 147 with SwiftShader on Linux x64. Each trial started a fresh browser. Music and game sounds were active. These trials omitted speech. Compare within a route and keep the earlier adaptive narrated results separate.

| Order | Route | Scenery | Frames | p95 ms | p99 ms | Hitches | 60 Hz budget |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 1 | Direct | 92 | 50.0 | 50.1 | 33 | Miss |
| 2 | 1 | Cached | 183 | 16.7 | 16.8 | 0 | Pass |
| 3 | 2 | Cached | 183 | 16.8 | 16.8 | 0 | Pass |
| 4 | 2 | Direct | 183 | 16.7 | 16.8 | 0 | Pass |
| 5 | 1 | Cached | 183 | 16.7 | 16.8 | 0 | Pass |
| 6 | 1 | Direct | 79 | 66.6 | 83.4 | 42 | Miss |
| 7 | 2 | Direct | 180 | 16.8 | 33.4 | 2 | Miss |
| 8 | 2 | Cached | 183 | 16.7 | 16.8 | 0 | Pass |

All four cached runs refreshed three times and reused the textures on 180 measured frames. Direct rendering missed the budget on both 960 × 680 trials and passed one of two 390 × 844 trials. The smaller layout also uses simpler models. The measurements include travel and arrival draws. They exclude warmup and automation waits. Short runs on a shared software renderer leave physical GPU speed, sustained frame pacing and power consumption unverified.

The [browser regression](../../../tests/scenery.mjs) compares color channels from cached and direct draws of the same animation frame. It checks distance from the reference, visible geometry, reduced triangle submission and WebGL errors during travel, after a lighting change, on a second camera, after resizing and after context restoration. The exploratory run saw a maximum channel difference of 1 on a scale of 255. The test permits a mean absolute difference below 0.02 and fewer than 12 channels differing by more than 3. Simulated framebuffer rejection must restore the direct scene and allow the next delivery.

## Saved deliveries

The [adventure tests](../../../tests/adventure.mjs) reopen two different routes after the first stop. The first continues to the last light and the second returns home after two more stops. The checks cover caption and narration selection, bonus counts and removal of the Continue option after finishing. Unit checks reject impossible stop indices, duplicate rewards, invalid times and completed missions. Changes to intro text preserve the gameplay digest while changing stop order invalidates it.

## Island path search

A local Node 22 comparison used a disk of radius 25, start (−12, 0), destination (12, 0) and a single centered rectangle one meter wide. The prior controller sampled every five centimeters and copied the path at every expansion. The [new planner](../../../adventure/travel.js) checks rectangle intersections and stores a predecessor per visited cell. The [tests](../../../tests/adventure.mjs) exercise open, blocked, cancelled and reverse traversals and sample each leg independently.

Medians over seven paired calls on this shared host, with the previous implementation first in each pair, were as follows. The new planner was advanced to completion without waiting between calls. Slice time excludes any rendering.

| Obstacle depth | Prior total ms | New total ms | New slices | Median largest slice ms | Points returned by both |
|---|---|---|---|---|---|
| No obstacle | 0.069 | 0.002 | 1 | 0.002 | 1 |
| 12 m | 28.47 | 2.85 | 6 | 0.76 | 54 |
| 52 m | 68.90 | 1.14 | 14 | 0.49 | 0 |

These small samples include JIT warmup and variable host load. A frame processes one slice. The time target is cooperative and a slow slice can exceed it. These numbers describe computation alone. They cannot establish physical input latency or a frame-rate guarantee.
