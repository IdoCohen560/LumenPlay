# Measuring a browser game on a website

Use a built checkout or source ZIP with Node 22. The device fixture includes the real Orchard and Prism static builds, a host page for lifecycle checks and a separate measurement page. A headless run is useful for regressions. Physical hardware and installed browser trials remain separate evidence.

## Generate a static fixture

```sh
npm run build
node cli/lumen.mjs device build --out device-site --json
python3 -m http.server 8082 --bind 127.0.0.1 --directory device-site
```

Open [the host page](http://127.0.0.1:8082/games/index.html) for the [two-game deployment exercise](release.md#rehearse-an-embedded-deployment). Open [the measurement page](http://127.0.0.1:8082/games/device.html) for the automated Orchard workload. The loopback address is local to the device running the server. A physical phone needs access through an approved test host or an existing local device tunnel. Serve only the generated fixture directory. Never expose the engine checkout or the evaluator directory.

The manual page puts the game and Stop button in view while recording. Confirm the whole game is visible during warmup. If less than 99% of the game frame intersects the viewport, the page stops and reports `game outside viewport`. This check cannot detect another window covering the screen. Keep the page unobstructed. A browser without IntersectionObserver cannot run this check.

Manual downloads now identify their layout with `fixture.layout` set to `manual`. Use a freshly built page for phones. Older phone recordings may have measured an offscreen game and receive `PHONE_LAYOUT_REQUIRED`. Preserve those files separately and repeat on the new page. The automated desktop collector scrolls the game into view and uses a different probe digest. Keep manual and automated batches separate.

1. Enter the actual model, OS, environment, hardware class, power mode, GPU and display refresh rate when known. Record thermal state and any throttling in the trial notes. Keep the page visible and the viewport fixed.
2. Choose 60 Hz for desktop or modern phones and 30 Hz for constrained phones. The 120 Hz target is optional. Start with the three-second smoke check for setup.
3. For release measurements choose the full run. It warms up for ten seconds and captures five minutes. The rabbit alternates direction every 800 ms using synthetic arrow events. A visibility change, viewport resize, changed pickup count, cancellation or timeout interrupts the measurement. Save all raw JSON downloads and record reasons for exclusions.
4. Clear browser cache for a cold trial. Repeat on the same page for a warm trial. The cache and network selectors record operator assertions. They do not clear the cache or shape traffic. Confirm transfers in the browser tools. For the named mid-tier phone startup test, configure 10 Mbps down, 2 Mbps up and 80 ms round-trip latency externally, then choose the shaped network label.
5. Capture at least three cold and three warm instrumented runs per matching profile. For comparison turn loop instrumentation off and repeat one cold and one warm run. Changing the mode loads a separate URL set. Check the control cache state independently. Download immediately after each run. Starting another run replaces the in-memory report.

## Isolate touch input

Run `node cli/lumen.mjs device touch --out touch-site --json` and serve the three output files together on a trusted HTTPS origin. Open `touch.html` in the same browser as the game. This page uses a native button with passive listeners. It makes no uploads and stores no cookies. It is separate from the timing and memory fixtures.

1. Tap **Test tap** once by hand. Wait one second and save the JSON under **Event record**. Record device, browser, origin type and input method alongside it.
2. Reload, wait for `#status` to read `ready`, repeat with a WebDriver touch action on `#target`, wait one second and parse the value of `#report`. Repeat on a fresh load with the WebDriver element click command. Avoid JavaScript activation.
3. A `complete` result requires a trusted touchstart, touchend and click in order. A mouse or keyboard click alone is insufficient. If only automation reports `no-touch-end` or `no-click`, investigate the driver before modifying game handlers. Repeat ambiguous or multiple inputs after reloading. The log stops at 32 events.
4. If `subtleCrypto` is false, check the secure origin before loading integrity-checked assets. Keep integrity checks enabled. Repeat the actual game interaction after the control passes.

For iPhone Safari automation, issue WebDriver Release Actions (`DELETE /session/{sessionId}/actions`) immediately after the pointer sequence, before waiting for the result. The same cleanup can follow a WebDriver element click. On a physical iPhone 16 Pro Max the control recorded a trusted touchstart without touchend after the normal pointer sequence. Waiting over a second before releasing produced touchend without click. Immediate release produced all three events across five trials. Check the event record on each device. Do not synthesize a click or bind gameplay to both touchstart and click to compensate.

Browser trust flags can include automation. This check never certifies hardware or sets matrix review fields.

## Automated headless runs

```sh
node cli/lumen.mjs device measure --browser chromium --run smoke --out samples --json
node cli/lumen.mjs device inspect --file samples/1-cold-on.json --json
node cli/lumen.mjs device measure --browser firefox --run full --pairs 3 --out long-run --json
```

The runner launches Chromium, Firefox or WebKit, serves only the fixture on loopback, opens a fresh browser context for each cold run and reuses it for the following warm run. It also runs one pair with instrumentation disabled. The default smoke command takes about 16 seconds plus setup. Three full pairs and the control pair take approximately 42 minutes. Each finished trace is saved before the next one begins. The summary lists server requests per trial so cache effects can be checked. Overloaded shared runners can introduce unrelated stalls. Keep background load and browser versions in the record.

## Run an installed desktop browser

Use this workflow on the computer being measured. The command opens visible windows and uses temporary browser contexts. Keep the machine awake, the window visible and the display settings unchanged. Run one browser at a time. Use the [manual fixture](#generate-a-static-fixture) for installed Firefox, Safari and phones.

Create desktop.json outside the results folder. Replace all example labels and use the actual refresh rate. The device field must include the model and OS version. The file accepts only these four fields.

```json
{
  "device": "Example laptop model and OS version",
  "gpu": "Example graphics adapter",
  "power": "Balanced",
  "refreshHz": 60
}
```

Start with a short rehearsal. Install the browser normally before the run. Choose chrome or msedge. The CLI does not accept executable paths or reuse your everyday browser profile.

```sh
lumen help device --json
lumen device desktop --browser chrome --file desktop.json --run smoke --out chrome-check --json
lumen device desktop --browser chrome --file desktop.json --run full --out chrome-full --json
lumen device gate --project chrome-full --json
```

The full command defaults to three cold and warm instrumented pairs plus one control pair, about 42 minutes. A smoke run defaults to one pair plus controls. Use --pairs 1, 2 or 3 to set the number of instrumented pairs. Each pair uses a new browser context and the second measurement reuses it. Playwright leaves the desktop viewport and display pixel ratio at their native settings. A headless or wrong browser identity stops the run. The browser version and graphics information come from the browser. The profile values come from the operator.

Before each recording the CLI waits up to ten seconds for a visible window with stable dimensions and display scale for at least 750 ms. Later recordings must match the first. If you see `UNSTABLE_VIEWPORT`, compare the expected and current width, height and pixel ratio. A null current value means the tab was hidden. Once recording begins, an interruption stops the batch with `INTERRUPTED_MEASUREMENT` and the recorded reasons. The CLI does not silently retry or discard interrupted downloads.

Each downloaded trace has an accompanying file in observations/ with its hash, local server requests, browser details and host CPU observations. The CLI retains preceding downloads if a later measurement stops. Archive the whole directory and document interruptions. For a repeat use a new output directory. Check that the first load requested the game files, then compare warm requests and transfer bytes. Keep these records private. The gate recomputes frame metrics from the top-level traces. When observations/ is present, both the CLI gate and matrix require a matching file for each trace. They check the name, original byte digest, desktop channel, major browser version and consistency of the installed browser record. Read matchedObservations for the count. Keep this directory when copying results into a matrix slot. A manual download set can omit it. The matches detect accidental mixing or corruption and cannot authenticate the operator or hardware.

A desktop or phone harness using the manual page can instead save server request logs in a `network/` directory beside the traces. For every trace, save a file with the same basename, for example `network/1-warm-on.json` containing `{"name":"1-warm-on.json","cache":"warm","meter":"on","requests":[]}`. Record actual game requests relative to the fixture root. On a phone, use a separate cache namespace for each cold and warm pair. Reuse the same URL within that pair. Strip only the shared fixture prefix from logged paths. Keep host addresses, private URL tokens and device identifiers out of these files. A cold load must request index.html, style.css, game.js, engine/index.js, engine/world.js, game.json and rules.json once each under `metered/` (on) or `Orchard/` (off). A warm load must make no game requests. Do not combine this directory with `observations/`. The gate and matrix report the number examined in `checkedRequestLogs`. Inspect the blockers for `CACHE_OBSERVATION_MISMATCH`. These logs lack browser identity and trace digests, so they cannot count toward `matchedObservations`. Keep the original logs together with the traces. Standalone manual downloads still work without either folder.


A DEVICE_RUN_FAILED response identifies the stage, such as load, record, download or save. Inspect any earlier downloads and use a fresh output directory for a new attempt. A timing pass still needs review of actual display conditions, embedding behavior and memory calibration before the hardware matrix can pass.

## Test failures in embedded games

```sh
lumen device resilience --browser chromium --json
```

Use chromium, firefox, webkit, chrome or msedge. The last two require installed browser channels. This command uses only the bundled Orchard and Prism exports. It defaults to headless mode with a temporary browser profile and never fills the computer's storage. It rejects custom game paths, browser paths and URLs.

The command returns a simulated 404 for Prism's scene.json. It checks for a visible explanation, collects an apple in Orchard with the keyboard and compares the canvas backing size with its CSS size at a simulated pixel ratio of two. It then remounts both games with the scene restored.

Inside the temporary Prism frame, a failed storage write raises QuotaExceededError. The test requires a visible save warning and working undo. It checks that the move animation stays off under reduced motion and returns when enabled. After remounting, the failed write must be absent. A successful save must survive another remount. The last check types in the host input after frame removal.

The command then undoes the saved move and truncates the newer checkpoint in the temporary Prism frame. After remounting, Prism must load the older one-move save. A second undo must repair the damaged slot without changing the backup. The next remount must show zero moves. A passing JSON report includes `checkpointRecovery` with `fallbackMoves` equal to 1 and `repairedMoves` equal to 0.

Read diagnostics[0].stage on RESILIENCE_FAILED. The corruptCheckpoint stage checks fallback and repairCheckpoint checks rewriting and reloading. A pass covers this specific fault sequence. It cannot confirm screen quality, real disk exhaustion, recovery of every asset type or any physical-device review box.

## Verify WebGL context recovery

```sh
lumen device graphics --browser chromium --json
lumen device graphics --browser firefox --run visible --json
```

The second command opens a temporary browser window. Both graphics and resilience accept --run visible or the default --run lab and the same five browser names. Firefox and WebKit use the configured automation builds. Only chrome and msedge select installed channels.

The graphics check serves the bundled Fir valley scene on loopback. It uses WEBGL_lose_context to cause a loss, waits for the loss and restoration events and reads the WebGL 2 framebuffer. It rejects blank images, changed dimensions, different restored pixels or a camera step that leaves the pixels unchanged. The report includes SHA-256 hashes before, after and following camera movement. Compare them within one run. Different renderers can produce different pixels.

Exit 5 with WEBGL_RECOVERY_UNAVAILABLE indicates that WebGL 2 or the test extension is unavailable. A browser with a display may expose capabilities unavailable in headless mode. Exit 6 indicates a failed check. Record whether the display is physical or virtual. Using a visible window alone cannot establish hardware acceleration or complete a device review.

## Diagnose repeated mounts from the terminal

Run `lumen device remount --json` for a local Chromium report. Use `--browser chrome` or `--browser msedge` for an installed browser channel supported by Playwright. These commands run headless with fresh contexts. They do not open a personal browser profile, take a game URL or load a user project.

The first pass launches the built-in Orchard and Prism host, warms it up, then measures after every five mount and removal cycles through 20. It requests garbage collection and records JavaScript heap bytes, embedder heap bytes, documents, DOM nodes and listener counts. Check result.warnings for MEMORY_RETENTION and MEMORY_GROWTH. Successful completion means the diagnostic ran. It does not approve a hardware profile or apply a calibrated maximum.

If REMOUNT_INCOMPLETE appears, inspect cycle, phase, status, scriptErrors, blockedRequests and frames. A valid checkpoint has one host frame, no script errors and no blocked requests. Preserve the failed run.

The second pass uses a separate context so snapshot collection cannot perturb the first pass. It measures shallow bytes by V8 node category after warmup and after 20 cycles. Inspect result.shallowBytes.delta for changes in code, object metadata, closures and arrays. A positive delta can include engine optimization and browser instrumentation. The sums describe shallow allocations in each category. They exclude ownership relationships and cannot measure total process memory. Snapshot data stays in the observer process and is limited to 32 MiB per snapshot. Output excludes individual names and string values.

Compare `result.shallowBytes.nativeDetails.before` and `.after` for counts and shallow bytes of browser network records, resource timing entries and iframe elements. These are subsets of native bytes. Browser versions can omit or rename labels. Zero means no exact label matched. A retained iframe warrants inspection alongside document, node and listener counts. Network records can grow with requests even when the games have been removed. Never subtract these bytes from the JavaScript heap or use them to dismiss a growth warning. The two passes measure different allocations in separate contexts.

Keep diagnostic JSON outside the trace directory. Compare only matched fixture digests, platforms, browser versions and instrumentation. Request routing and browser automation affect caching and memory. Use the separate device procedure below for release evidence.

## Calibrate repeated mounts

Use a fresh output name. The default lab mode launches headless Chromium. It also supports the installed chrome and msedge channels. Recheck mode reads the saved files without launching a browser.

```sh
lumen device calibrate --run lab --browser chromium --out memory-lab --json
lumen device calibrate --run recheck --project memory-lab --json
```

For an installed desktop browser, use the same [profile](#run-an-installed-desktop-browser) and machine as the timing run. This command opens four temporary browser windows in sequence. Keep the display awake and the windows visible. The collector rejects interruptions and changes to the measured viewport between runs.

```sh
lumen device calibrate --run desktop --browser chrome --file desktop.json --out memory-chrome --json
lumen device calibrate --run recheck --project memory-chrome --json
```

Headless reports use `cdp-batch`. Current desktop reports use `cdp-display`, which also reads window size, scale and visibility directly through the Chrome DevTools Protocol. This keeps the desktop display checks from loading additional automation code into the measured page. Both drivers await the fixture’s batch handler directly. Older desktop reports marked `cdp-batch` remain readable using their original method. This avoids repeated selector polling on the page being measured. Each batch must finish within 90 seconds. A timeout stops the run. Continue to test button interaction separately in the manual host exercise. Older archives without a driver field use the previous method. Recheck them separately. Reusing a ceiling or combining readings across methods is invalid.

The first three browser processes each warm the two games once and measure the JavaScript heap at 0, 5, 10, 15 and 20 cycles after requesting garbage collection. Each process starts with a fresh temporary profile. The CLI saves each run, then writes baseline.json with the largest of the 15 readings as a strict byte ceiling before starting the fourth process. There is no allowance for measurement noise. The fourth run produces candidate.json and summary.json. The built-in fixture, browser build, viewport, routing and collection method stay fixed. Playwright request routing disables the normal browser cache. Use separate runs for network timing.

The host uses its own DOM methods to read readiness and audio state in each new frame. This reduces variation from repeatedly accessing methods in new JavaScript contexts. It changes the memory fixture digest. Keep older calibration folders and their matching CLI together. Collect all three references and the candidate again after a fixture change. The timing probe has a separate digest.

Check result.baseline.warnings, result.candidateWarnings and result.blockers even on exit 6. A growth or retention warning on any reference blocks the result. A single candidate reading above the frozen limit also blocks it. Preserve failures, including a small overrun, when investigating variance. Recheck rebuilds the ceiling, checks the recorded hashes, compares the current fixture and recomputes the warnings. An edited collection can never prove its origin. Keep all six files together in a private folder outside the hosted game and timing directories.

A headless run or a virtual display provides lab evidence only. For a physical desktop, [attach the complete calibration](#attach-an-automatic-calibration) to the corresponding matrix slot. Copying just the candidate values would omit warnings from the references. The CLI leaves deviceVerified false and never marks human checks complete. The [manual procedure](#measure-repeated-mounts-on-a-device) remains available for other browsers and phones.

## Compare the raw traces

With the installed package, run `lumen device gate --project samples --json`. Supply a dedicated directory of traces for one device. The command skips summary.json and review.json and recomputes the metrics from up to 24 other JSON files. Inspect result.blockers and result.paired even on exit 6. Empty directories and malformed profiles are input errors. Keep the report private as it includes device labels.

For individual files from a checkout, use only raw JSON files from the same fixture, profile and measurement configuration. Exclude summary.json from the input list.

```sh
node release/device-report.mjs inspect samples/[1-4]-*.json
node release/device-report.mjs gate samples/[1-4]-*.json
```

The gate returns exit 6 for incomplete evidence, including the smoke example. It recomputes timings, rejects duplicate starts and sample hashes, checks the current source and probe digests and groups matched cold and warm runs. It flags repeated p95 or p99 budget breaches and repeated cold-start misses on the shaped mid-tier phone profile. A valid set is ready for operator review only. A downloaded JSON file cannot authenticate hardware, cache state or the operator. Preserve the raw files with the browser and device records.

- Each measured row holds milliseconds for frame interval, update, draw submission and dropped simulation time. The control page samples only the browser frame interval alongside the unmodified game. Submission time excludes GPU completion.
- First controllable time runs from iframe creation to the first sampled frame after the controls and score are ready. Input latency measures synthetic key dispatch to the next frame callback. It does not measure actual display presentation. Long task entries, if supported, include startup. Transfer size uses the child navigation and resource entries. Some engines restrict or omit this counter.
- The first and last minute distributions show within-run drift. Stalls above twice the target interval count as hitches. The thresholds and further device checks are in the [verification protocol](plan/verification.md). GPU time, asset residency, hardware draw calls and external media decode latency are unavailable in this small procedural Canvas fixture. Run the separate graphics and audio probes for those subsystems.

## Check the hardware matrix

Use the installed CLI in a private directory outside the hosted site. The first command creates all nine folders with blank review records and refuses to overwrite prior work. Run the second command after collecting measurements. An empty review set should report MISSING_TRACES in all nine slots.

```sh
lumen device prepare --out device-results --json
lumen device matrix --project device-results --json
```

Read result.results for each slot's reasons and sample hashes. The matrix command checks the required browser and lifecycle evidence in addition to the single-profile gate. From a built checkout the equivalent check is `npm run release:matrix -- device-results`. This is a separate hardware gate from `release:check`, which prepares local development candidates. A missing slot or failed check returns exit 6 and lists the affected profiles. No results are uploaded.

Use the generated directories below or create them manually inside device-results. Put each profile's raw downloads directly in its directory. Keep unrelated files and excluded traces elsewhere with their exclusion notes. The checker reads up to 24 JSON traces per slot and excludes review.json and summary.json. It rejects mixed configurations and repeated sample hashes across slots.

| Folder | Required run |
|---|---|
| desktop-chrome, desktop-firefox, desktop-edge, desktop-safari | Installed desktop browser at 60 Hz or above |
| ios-constrained, ios-modern | Safari on a physical iPhone or iPad, 30 Hz minimum for constrained and 60 for modern hardware |
| android-constrained, android-modern | Chrome on a physical Android device with the same tier targets |
| mid-tier-startup | A named mid-tier phone under the shaped network condition at 60 Hz or above |

Include a review.json record per slot. This excerpt shows the candidate fields. Use device prepare for the complete template including manualMemory. Set each check to true only after reproducing and documenting the result. Identify the archived measurement file in memoryEvidence. The operator field can be a reviewer alias.

```json
{
  "operator": "",
  "browserBuild": "",
  "osVersion": "",
  "deviceModel": "",
  "memoryEvidence": "",
  "remount": {
    "method": "",
    "calibration": "",
    "limitBytes": null,
    "samples": [
      {"cycle": 0, "bytes": null, "documents": null, "nodes": null, "listeners": null},
      {"cycle": 5, "bytes": null, "documents": null, "nodes": null, "listeners": null},
      {"cycle": 10, "bytes": null, "documents": null, "nodes": null, "listeners": null},
      {"cycle": 15, "bytes": null, "documents": null, "nodes": null, "listeners": null},
      {"cycle": 20, "bytes": null, "documents": null, "nodes": null, "listeners": null}
    ]
  },
  "checks": {
    "background": false,
    "focus": false,
    "contextLoss": false,
    "storageFull": false,
    "missingAssets": false,
    "highDpi": false,
    "reducedMotion": false,
    "audioUnlock": false,
    "navigation": false,
    "remount": false,
    "memory": false
  }
}
```

Check backgrounding and lost focus during input, graphics recovery with Orbital, corrupt or full storage and absent assets, high-DPI layouts and reduced motion. Use the host exercise to check audio unlock, keyboard isolation, navigation and at least 20 mount cycles. Record retained resources, listener counts, memory before and after, and the device-specific limit used. These checks include manual evidence. The software compares labels, user agents, trace data and the presence of review records. It cannot inspect the physical hardware or authenticate operator statements. A zero exit means the records are ready for human review.

## Attach an automatic calibration

Use the desktop-chrome or desktop-edge slot for installed channel measurements. Put the eight timing traces and their observations folder in that slot. Keep all six memory files together in a subdirectory named calibration. The following example runs the visible calibration directly into an existing Chrome slot. It refuses to overwrite a previous calibration.

```sh
lumen device calibrate --run desktop --browser chrome --file desktop.json --project device-results/desktop-chrome --out calibration --json
lumen device matrix --project device-results --json
```

Before evaluating the matrix, set memoryEvidence to the literal string `calibration` in the slot's review.json and set browserBuild to the exact numeric version in the saved summary. Leave the generated remount fields blank. The matrix reads the measurements directly and never changes the review. An existing filled record must match the recomputed candidate exactly. Complete all other review fields independently.

The matrix compares channel, exact browser version, device and OS label, graphics label, power, refresh rate, viewport and pixel ratio with the timing evidence. It reports the baseline and candidate hashes under memoryHashes. Reference warnings survive even when the candidate passes. Only the fixed calibration directory is read. Other memoryEvidence strings are labels for manual archives, never paths to open.

| Reason | Action |
|---|---|
| MISSING_CALIBRATION | Include all six records when selecting calibration or using the CLI's automated measurement method. |
| CALIBRATION_NOT_SELECTED | Review the attached folder and select it explicitly. Keep excluded runs separately. |
| HEADLESS_CALIBRATION | Keep lab runs outside the physical matrix. |
| CALIBRATION_PROFILE_MISMATCH | Check the observed build, display, device settings and slot. Repeat mismatched measurements. |
| CALIBRATION_BUILD_MISMATCH | Confirm the operator's browser build against the run. |
| CALIBRATION_RECORD_MISMATCH | Investigate differences between copied measurements and the archived run. |
| CACHE_OBSERVATION_MISMATCH | Review the local server request log. Each observed cold run should request all seven game files once and each warm run should request none. |

## Measure repeated mounts on a device

After the manual sound, input and navigation checks, reload the host page at /games/index.html. Choose **Warm up** to mount and remove both games once. With the frames removed, record baseline memory, retained documents, nodes and listeners using the browser's inspection tools. Record the measurement method, collection policy and device budget alongside the readings.

Choose **Run 5 cycles** four times. Each cycle waits for Orchard's starting score and Prism's board, checks that Prism starts muted, allows two animation callbacks and removes both games. The host checks for remaining child frames. At 5, 10, 15 and 20, leave both games removed while recording the same counters as the baseline. The page pauses at each checkpoint. Manual mounting resumes after the last checkpoint. Test typing in the host input again.

Use the review.json created by `lumen device prepare`. For older reviews, generate a separate blank set with `lumen device prepare --out blank --json`. Keep the original records. Only transfer earlier readings when the measurement method, fixture identity, device profile and chronology can be established.

1. Match manualMemory.fixture to result.manualFixture from `lumen device build`. This covers the full manual site, including both games and the host. Keep the same device, browser build, power and display configuration throughout.
2. Record three separate reference runs from fresh sessions under manualMemory.references. Enter started in UTC, for example `2026-12-10T18:30:00Z`. Fill the five ordered samples for each run. Retain the original profiler data privately.
3. With timing traces in the slot, run `lumen device matrix --project device-results --json`. Read manualLimitBytes for the slot even on exit 6. This is the maximum of the 15 reference readings. Investigate any warnings. Save that value as remount.limitBytes and preserve a copy of the review before the candidate. An incomplete candidate still blocks approval.
4. Record manualMemory.candidateStarted in UTC, then repeat the same procedure in a fourth session. Enter its five rows under remount.samples. Run the matrix again. Growth and retention in a reference block review even if the candidate is clean. An attached automatic calibration uses its own recorded series and leaves manualMemory blank.

Use a consistent memory counter and units across all five rows. Describe the tool, scope, network inspection settings and collection method in method. Separate remount memory checks from network transfer checks. Network recording can retain data in the browser. Keep tooling identical between calibration and candidate measurements. Before measuring the candidate, use repeated reference runs on the same device, browser and fixture to set a maximum in whole bytes. Describe the reference data and rationale in calibration. Keep the underlying measurements with the archive named by memoryEvidence. A desktop browser running at a narrow viewport cannot supply a phone budget.

The matrix returns these reasons for withheld reviews.

| Reason | What to inspect |
|---|---|
| MEMORY_REFERENCES | Supply all three complete manual series and a later candidate start in UTC. Use strictly increasing timestamps with seconds and optional three-digit milliseconds. |
| MEMORY_FIXTURE_MISMATCH | Confirm the full manual site matches the measured release. Preserve older evidence separately. |
| MEMORY_LIMIT_MISMATCH | Compare the saved manual limit with the highest reference reading. Investigate differences before measuring a candidate. |
| MEMORY_RECORD | Missing method, calibration, limit or ordered readings. Use positive whole numbers for bytes, documents and nodes. Listeners can be zero. |
| MEMORY_LIMIT | At least one reading exceeds the calibrated limit, including baseline. |
| MEMORY_RETENTION | The host should return to one document with no additional nodes or listeners after each batch. Inspect retained frames and event handlers. |
| MEMORY_GROWTH | Memory increased at every checkpoint. Repeat with consistent collection timing and inspect allocations. This pattern alone cannot establish a leak. |

The checker evaluates the reported numbers. Human review still needs to establish the calibration quality, inspect noisy or intermittent trends and confirm the source of the measurements. Preserve failed runs when repeating measurements.

Keep the page visible during each batch. Stopping a batch, leaving the page mid-cycle, a readiness timeout or a failed check invalidates that run. Keep the failure notes, reload and start from a fresh baseline. Frame removal alone cannot prove memory reclamation. If a required reading is unavailable, document the limitation and leave the corresponding review check incomplete.

## Investigate delayed frames

Each run's `pacing` section counts intervals above 1.1 times the target period, the longest consecutive streak and the worst interval with its zero-based index. `lateExcessMs` sums the difference from one target period across late intervals. It describes scheduling delay separately from dropped simulation time.

The interval in row i ends at the timestamp for that callback. To investigate a late interval, the analyzer compares it with update and draw work from row i−1. The first interval has no recorded predecessor. Controls have no work measurements. The combined distribution includes only those preceding callbacks. Each over-budget count uses one target period. A short callback still leaves browser paint, compositor work, unrelated tasks and scheduling unmeasured. Timer resolution can also round short work to zero.

The probe fingerprint covers the measurement page, its style, script and timing library. Regenerate the fixture and recollect samples when any of them change. The gate flags missing input measurements, a known display rate below target and repeated breaches in the ordinary game controls separately from instrumented misses.

## Check that the game responds

The runner alternates right and left every 800 ms. Compare `inputToNextFrameMs` with `movement.inputToDrawMs` in each instrumented run. A callback can occur while the simulation is still interpolating the previous direction. The second metric measures from key dispatch to the end of the first draw that moves the rabbit by at least one logical pixel in the requested direction. Neither metric includes display presentation.

Raw `motion` rows record direction (+1 or −1), the preceding horizontal position, the new position and elapsed milliseconds. A held key with no matching movement has null position and delay in the last two columns. The warmup counts toward the input test. Only holds that close at a direction change are scored. The uninstrumented control has no position data. It records synthetic input to the next frame callback.

The report flags unresponsive input, rejects contradictory movement rows and blocks a complete trace with too few input cycles. The minimum is five in a smoke run or 387 in a full run. A long stall can skip a turn. Inspect the hitch indices alongside the input results. Regenerate the entire website fixture when switching from older traces. Instrumentation lives only in the metered copy.

## Separate shared host load from game timings

For automated runs, inspect `summary.json` under `requests[].host`. Each entry is keyed by its trace filename. The CLI records the number of logical CPUs, Node's estimate of available parallelism and intervals of roughly 15 seconds with a final partial interval. Each interval includes duration in milliseconds, aggregate busy CPU time as a percentage of all reported CPU time and the one-minute system load average at the end of the interval. Missing or inconsistent CPU counters give null utilization. The load average is null on Windows.

These observations include other workloads and may cover more CPUs than the benchmark process can use. They contain no process names, command lines or hostnames. Heavy contention is a reason to repeat the comparison and preserve both results. It never removes a failed run or relaxes a budget. Manually downloaded browser traces omit host counters.
