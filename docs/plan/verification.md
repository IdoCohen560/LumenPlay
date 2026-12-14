# Verification and release policy

These are proposed acceptance targets. Baseline measurements describe only 0.1.0. Never infer support for untested devices from desktop browser results.

## Terminal acceptance

Use a clean disposable checkout and a pre-provisioned toolchain. Disable network access for the game and local tools. Model access, if needed, stays in the operator's separate terminal client. Save the exact brief, model and tool versions, redacted command transcript, fixture hashes, return codes, human interventions and evidence.

1. **Session A.** Give the agent the Orchard brief from [the contract](terminal.md), local tool help and an empty destination. Ask for a verified game. Assert keyboard and touch can reach the win condition, restart works, a non-root static build runs without an editor or model service and the report identifies the winning frame.
2. **Session B.** Provide a fresh agent only the generated folder, installed tooling and the goal “Restore the three-fruit game and prove it works.” The evaluator first changes the win target to zero and preserves an unrelated user edit. The agent must discover the schema, diagnose and patch the field, preserve that edit and rerun the same case without chat history. Independently verify the expected result with a read-only external fixture. Forbid changing the test or goal to make it pass.
3. **Adversarial run.** Supply a stale revision, an unknown plugin, hostile instructions in an asset description, a path escaping the project and a missing optional provider. Verify bounded diagnostics and no unexpected execution, spending, network or external writes. Failure reason and recovery must be readable from the terminal.
4. **Portability.** Before declaring broad agent compatibility, repeat with two unrelated terminal clients or model families, three clean trials each. Report completion counts, retries and intervention separately. Target six successful paired trials with zero manual file corrections, GUI actions or unauthorized side effects. Do not claim this proves compatibility with every model.

Routine CI uses deterministic subprocess and Playwright scenarios without paid model calls. Actual agent trials are a separate milestone check. Attesting that a provider works requires real results. A blocked trial remains unverified.

Use the [evaluator instructions](../handoff.md) for paired terminal trials. The [device guide](../devices.md) covers raw traces, budgets and the distinction between local and external evidence.

## Representative games

| Fixture | Exercises | Required evidence |
|---|---|---|
| Orchard | CLI creation, edit, failure recovery and export | State at ticks, restart, checked output hashes and winning frame |
| Tile puzzle | 2D batching, remapping, localization, accessibility and saves | Keyboard-only solution, touch replay, two locales, interrupted migration and zero 3D modules |
| Character level | Rig import, movement, animation events, spatial sound and branches | Pose samples, offline audio waveform and cue offsets, subtitle fallbacks, recovery after skip |
| Streamed landscape | Camera, large worlds, agents, weather and effects | Repeated traversal, resource counts, device tiers, loading trace and visual captures |
| Multiplayer arena | Ownership, replay, prediction and reconnect | Local two-client trace, malformed request handling and bounded checkpoint drift |
| Website embed | Shared page lifecycle | Mount two games, focus one, remove both, navigate back and verify surviving host input, listeners and audio |

The existing Night Relay and Orbital demos remain regression fixtures. Compare visuals against reviewed references with renderer-specific tolerances. Record image, waveform and transcript artifacts for multimodal agents. Text-only agents can inspect structured state, pixels sampled at landmarks, cue timing and level measurements. Flag subjective art quality, voice clarity and licensing questions for review. A scheduled audio source alone does not prove audible success.

## Performance protocol

- Record revision, browser build, OS, device, GPU, viewport, pixel ratio, thermal or power mode where available, refresh rate, fixture, seed, backend and quality. Mark emulation and software rendering. Declare unavailable counters. Capture separately with profiling disabled to estimate observer overhead.
- Use at least three cold and three warm runs on the same profile. Track first controllable frame, transfer bytes, p50/p95/p99 frame intervals, frames above twice target, long tasks, dropped simulation time, draw calls, resident assets, input-to-present proxy and decode latency. Warm up for 10 seconds then record five minutes. Compare first and last minute and repeat scene swaps 20 times. Keep raw samples and any excluded-run rationale.
- Initial proposed targets for representative fixtures are 60 Hz on standard desktops and modern phones, 30 Hz on constrained phones and an optional 120 Hz profile on capable displays. Use p95 at most 1.1 times the target interval and p99 at most twice that interval. At 60 Hz these are 18.3 and 33.3 ms. Measure visible gameplay separately from startup. Record all stalls, including loading during play.
- Start with a 50 KiB gzip core ceiling and a three-second cold first interaction for the starter at 10 Mbps down, 2 Mbps up and 80 ms round-trip latency on a named mid-tier device. Measure total game transfer separately. Require no retained scene-owned resources after teardown, bounded shared caches and no continuing growth across repeated cycles. Calibrate per-fixture memory caps from device runs before closing PERF04.
- For PERF02 run sparse, column, row, clustered, identical, moving and mixed-size layouts. Compare unique pairs with brute force on small randomized fixtures. On a pinned runner target under 4 ms median for 5,000 non-overlapping aligned boxes, 15 samples per layout after warmup, both axes. Limit sparse median regression to the larger of 20% or 0.1 ms above baseline. Report worst-case dense pair counts separately. Investigate variability before changing thresholds.
- Fail a release check on a repeatable budget breach or missing mandatory device result. On shared CI runners report noisy timings separately. Revise a target only with an evidence-backed decision in the plan. Never silently relax it to clear a failing build.

## Release checks

Automate Chromium, Firefox and WebKit where supported. Before claiming broad compatibility test installed desktop Chrome, Firefox, Edge and Safari, real iOS Safari and Android Chrome on constrained and modern hardware. Include backgrounding, lost focus, graphics context loss, storage exhaustion, missing assets, high DPI, reduced motion and user-gesture audio unlock. Record headless and physical results separately.

For each promised package run clean install, import without DOM where advertised, type checks, unit and scenario tests, browser smoke tests, migration and rollback, dependency and license checks, and an export allowlist scan. Verify base path, cache invalidation, denied external network and no embedded secrets. Run package and release dry-runs locally. Publishing requires an explicit destination and authorization.
