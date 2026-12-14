# Recovery, timing and scenes · 2026-12-12

Local Node 22.23.4 and Playwright Chromium. These checks exercise the development checkout. The previous Phase 1 record remains historical.

- CLI04. [Interruption tests](../../../tests/cli.mjs) terminated separate writers immediately after pending journal publication, project replacement and undo journal publication. Recovery retained the prior undo on the first boundary and completed the new undo on the other two. Preview, stale revision, duplicate request and busy writer tests passed. One authoritative JSON file per transaction. Concurrent external writers and power failure are outside this guarantee.
- CLI05. A 1 ms budget forced failure during automated play. The browser closed in finally and the next play succeeded. Virtual routing opens no HTTP listener. The game is reviewed code. Console errors are summarized and raw project messages are excluded.
- SEC01. Modified executable content failed closed. Unknown hook data containing a canary produced a field error without exposing the value. Duplicate keys, traversal, invalid links, size and depth limits have negative tests. This does not provide a general-purpose code sandbox.
- PERF01, PERF03 and PERF04. [Profile checks](../../../tests/profile.mjs) cover a 250 ms elapsed frame, five executed updates, 166.67 ms discarded and a hidden-tab restart at zero elapsed. A synthetic 80 ms hitch was detected. Two real profile traces compared against the same input. A changed viewport was rejected. CPU and heap counters are approximate, with unavailable GPU time represented by null. The comparison is advisory, not a hardware release gate.
- CORE01–03 and CORE08. [Scene checks](../../../tests/scene.mjs) cover deterministic serialization, invalid parent graphs, transforms, component query mutation, prefab inheritance and atomic in-memory reload. A continuous editor preview remains open. [CLI tests](../../../tests/cli.mjs) changed a 22-step puzzle into a 21-step puzzle and verified the export by keyboard and emulated touch. The original scene was restored by undo. A real HTTP preview also accepted emulated mobile input at 390 by 844.
- CLI07. The second terminal workflow is reproducible from [the guide](../../scenes.md). Independent model-family trials are still outstanding. Do not count scripted browser sessions as LLM trials.

Rollback uses a fresh copy of the matching template and backed-up authored data. The optional scene API is available through the separate lumenplay/scene entry. Existing runtime imports and collect browser files are unchanged in this increment.

## Optional simulation systems

[Six focused tests](../../../tests/systems.mjs) passed on Node 22 and Chromium. CORE04 orders systems, validates menu/play/retry transitions and tears down listeners. CORE05 issued 12 batches of 1,000 leases with 1,000 allocated objects and no stale handles. CORE06 compared a real web worker against the local implementation, canceled a long job, checked the queue limit and ignored a late result. CORE07 checked manifest inspection, rejection of unknown adapters or hooks and idempotent disposal. CORE09 reproduced 120 hashes at two render rates and detected a changed action at tick 17. See the [module guide](../../systems.md). Replay evidence covers the seeded fixture only.

## Live preview and player features

CORE08 live preview was exercised with a valid scene edit, malformed input, repair and server termination. It retained a previous move, changed rendered pixels after a valid change and retained the last valid pixels during a parse failure. The [preview test](../../../tests/preview.mjs) also navigated settings by keyboard, selected Spanish, enabled reduced motion and captions, tested a localized cue, resized and reloaded. All preferences and the move persisted.

UX01–03 checks in [player tests](../../../tests/player.mjs) simulated simultaneous touches, remapping, gamepad button state, blur, language fallback, migration, corruption and quota failure. Hardware gamepads and physical mobile devices remain unverified. The standalone Prism update includes local saved progress and both languages.

## Asset management

[Asset tests](../../../tests/assets.mjs) cover DATA01 validation and partial DATA03 and DATA04. The Night Relay fixture indexed seven files. Repacking reused all seven. Editing one JSON file wrote one new blob and reused the other six. A rollback checked hashes and preserved the active pointer after a modified WAV failed integrity verification. Browser fetch tests used simulated responses to check streamed length, origin and digest checks. Asset reservations, eviction, cancellation, concurrent consumers and late disposal passed. Remaining work includes broader format conversion, decoder-level budgets, automatic startup prioritization and integrating the pack with production builds.

## Linked source edits

The [project tests](../../../tests/author-project.mjs) exercise a greeting ID rename across an adventure and two localized dialogue entries. The CLI rejects an incomplete reference, previews the combined change, replays an identical request and restores the starting revision on undo. The platform fixture forces the writer to exit after renaming each of the three files. Intermediate states block build and transfer. Recovery restores the previous undo record or completes a fully written edit. An interrupted undo can also roll back. A manual edit to another file and an invalid journal scope both prevent recovery. These are process interruption checks on a local filesystem. See [operating limits and recovery](../../projects.md#interrupted-writes).

## Project repair

The [CLI03 tests](../../../tests/author-project.mjs) introduce five structural errors in the platform, skin and score documents. They preview a combined repair, compare the applied revision, validate it and reject unsafe paths and array insertions. The adventure fixture checks optional settings through add, remove and undo, distinguishes model and level schemas and caps a large report at 16 diagnostics. These scripted checks do not measure independent agent success.

## Saved turns

The [turn tests](../../../tests/rules.mjs) exercise [opt-in local progress](../../studio.md#resume-a-turn-based-game). Chromium restores a mid-game state and a conditional ending, preserves progress across a text change, separates gameplay edits and website directories, and checks both restart controls. A record with individually valid meter values in an unreachable combination falls back to the prior turn. A quota error leaves that prior turn intact. A newer save version and denied storage both allow play without writing. Browser persistence across physical devices and private browsing sessions is outside these checks.

## Platform checkpoints

The [platform tests](../../../tests/platform.mjs) check atomic rejection of invalid cell IDs, duplicate bells, invalid fall counts and future versions. A Bellrise export with [local saves](../../platform.md#resume-after-leaving-the-page) restores the first checkpoint in each pinned route at ticks 127, 205 and 194, retaining one, two and two bells respectively. The verifier compares exact bell indices, feet position, grounded state and movement after reloading, then checks fresh level starts after retry, progression and final wraparound.

## Prism remapping and interrupted saves

UX01–03. The [live preview test](../../../tests/preview.mjs) changes the Up key, checks the former key stops moving the player and restores the new key with Spanish captions after a reload. A separate test loads a version 1 record, refuses the first write and checks the old slot byte for byte. After retrying successfully it injects duplicate directions in the newer record and verifies fallback. Restoring WASD retains the current puzzle. The same test denies controller access. Before the guard, each of five loads threw a page error.

The [browser verifier](../../../cli/runner.mjs) solves the board in two languages and checks progress after reloading on both input paths. The [edited project](../../../tests/cli.mjs) resumes after move 10 of 21. The default [installed CLI check](../../../release/author.mjs) expects move 11 of 22. These are local browser checks. Controller hardware and mobile devices still need external trials.

## Scene choices

UX02 and UX03. The [turn tests](../../../tests/rules.mjs) check simultaneous and mutually exclusive markers, keyboard shortcuts, accessible button names, touch and mouse input, resizing and compact fallback in headless Chromium, Firefox and WebKit. The [installed CLI exercise](../../../release/author.mjs) places markers on two choices and checks which action IDs the touch replay reached through the artwork.

A separate local Sunset Crossing build added markers to 13 choices in the narrated saved edition. Its 16 Chromium route runs covered 15 transitions and 41 taps on the artwork. All three headless browser engines reopened the prior edition's tower save with three fuel, two signals and two daylight remaining. They selected tower, approach and land through the new markers, restored the home ending, then restarted at the lake. This was an emulated 390 × 844 layout with reduced motion.
