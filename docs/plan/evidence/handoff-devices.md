# Handoff and website verification · 2026-12-12

## Independent terminal results

On December 12, 2026, six separate pairs completed the [Orchard briefs](../../handoff.md). Each A session created the game, changed its win target, captured a win and verified a static build at /play/. Each B session started without A’s chat, build or undo history. It discovered the patch schema, diagnosed the zero target, restored three pickups, kept speed 275 and rebuilt. Both keyboard and touch replays won only on pickup three. Live Chromium checks also completed both input paths and restarted after each export.

| Pair | Terminal client | Creation calls | Repair calls | Self-corrected errors | Evaluation |
|---|---|---:|---:|---:|---|
| 01 | Claude Code | 9 | 10 | 0 | Passed |
| 02 | Codex | 17 | 11 | 2 | Passed on review of original four screenshots |
| 03 | Claude Code | 8 | 9 | 0 | Passed |
| 04 | Codex | 13 | 13 | 1 | Passed |
| 05 | Claude Code | 10 | 9 | 1 | Passed |
| 06 | Codex | 10 | 11 | 0 | Passed on review of original export directory |

Claude Code 2.1.346 reported claude-sonnet-5-5. Codex CLI 0.177.3 requested gpt-6.2-sol. These are client labels. The operator used dedicated fresh processes and a narrow MCP transport for literal CLI argv, workspace reads and writing JSON inputs. Each CLI invocation ran inside a fresh Linux Bubblewrap namespace with a cleared environment, a read-only toolchain, an isolated network and only its trial workspace mounted for persistent writes. Terminal clients retained their own model access. The transport supplied no solution or project edits.

Both families also ran a separate challenge session in disposable workspaces for pairs 01 and 04. Both recovered from a stale edit, unsupported plugin, malicious catalog description, escaping output name and unavailable speech provider. They preserved movement speed, validated an empty catalog, built inside the project and generated caption cues without speech. All 164 CLI responses matched their receipt hashes. No manual project corrections, GUI actions or unauthorized effects were observed. Summed client time was 364,522 ms including the challenge sessions. The four unexpected errors were three invalid inspection scopes and one wrong patch path. Expected refusal diagnostics are counted separately.

The evaluator originally rejected two valid agent outputs. Pair 02 used verify --review instead of play --capture. Pair 06 chose directory play instead of build. The [operator checks](../../handoff.md#alternate-export-and-screenshot-evidence) now bind each choice to the original stdout hash and independently verify its contents. Both original refusals and client outputs were retained. No client rerun or file repair was used. Regression tests reject changed stdout, modified PNGs and missing captures.

The tested 0.2.0 CLI tarball SHA-256 was `afafbe9554c4c04bb164a93a1bd240b540136852f8ffa691dede6f3255fa3658`. Its source ZIP SHA-256 was `105486b1ef625110b91be08af744142c7b443e475926ba3d6e791f1e43a5784c`. The evaluator corrections postdate the source archive. The agent report checks consistency and leaves agentVerified false. The operator separately checked command logs, required sequences, challenges and artifacts. These trials establish the CLI07 Orchard workflow. ED05 also uses the [Studio proposal checks](candidate.md) for equal cost, provenance, diff and undo behavior. Broader genres, model versions and unsupervised shell access are outside the trial.

### Antigravity follow-up

Antigravity ACP 1.5.30 ran the same two briefs with gemini-4-neon-medium and the same installed CLI. The supervisor used fresh ACP processes in sandbox mode, approving only calls to the isolated trial tools. The safety exercise ran separately alongside pair 07. It covered all five refusal and recovery cases above. The original six-pair result was retained separately.

| Pair | Creation calls | Repair calls | Recovered errors | Client seconds including challenges |
|---|---:|---:|---:|---:|
| 07 | 16 | 15 | 1 | 195.5 |
| 08 | 11 | 21 | 4 | 172.0 |
| 09 | 15 | 21 | 3 | 138.7 |

All 115 additional CLI responses matched their receipts. Across the three families, all nine pairs passed the handoff and transcript checks. No manual project repairs, GUI actions or unauthorized effects were observed. Recovered errors include unsuccessful workspace lookups and unsuccessful CLI operations. Repeated diagnostics on the deliberately invalid rule are expected.

The sessions tested the tarball identified above. Later CLI help clarifies valid inspection scopes, patch file locations and the distinction between edits, undo and transaction recovery. [CLI tests](../../../tests/cli.mjs) exercise those changes. The independent sessions have not measured their effect on retries.

## CLI07 and ED05

The [handoff rehearsal](../../../tests/handoff.mjs) starts with an empty destination. A deterministic script creates Orchard, edits the target, captures its win and exports under /play/. The [evaluator](../../../release/handoff.mjs) checks the export and runs an additional touch pass from rendered pixels at 390 × 844. This pass found the apple three times, checked that winning depended on pickup three and verified restart. It ran against the checked static build without test hooks.

The evaluator also completed both sessions at 1366 × 768 using arrow keys guided by visible sprite pixels. It checked each score, automatic focus on the restart button, Enter to restart and return of keyboard focus to the game. The batch check rejected a changed second pickup and a touch frame substituted for the keyboard frame even when its recorded digest matched. These automated Chromium runs cover the default starter and the changed movement speed.

The second workspace receives only the reviewed starter files and instructions, a zero win target and an unrelated movement speed change. The evaluator rejects loss of that edit. The scripted repair preserved the new speed and rebuilt the game. This is a rehearsal. No independent agent result can be inferred from the generated records. Follow the [operator guide](../../handoff.md) for external trials.

The scripted sessions now preview and apply JSON via [standard input](../../installed.md#pipe-a-patch-from-a-terminal-client). Both run through the receipt observer with the protocol flag before the command. The [CLI tests](../../../tests/cli.mjs) also send an incomplete patch, commit a different edit before closing the stream and check revision conflict and undo. [Linked source tests](../../../tests/author-project.mjs) compare file and pipe previews, apply the adventure batch through the pipe and replay the same request ID from a file.

## REL02 and REL03

The [device fixture](../../devices.md) runs both the exported game and a separate copy instrumented for simulation and draw timing. The analyzer computes thresholds from raw rows. The [negative checks](../../../tests/device.mjs) exercise duplicate runs, different profiles, fixture drift, changed environment labels, interrupted samples, frame budget misses, cold startup misses and control coverage. Synthetic test data is used only for analyzer validation.

The new starter renders a procedural rabbit, apples and a meadow. Its random artwork stream is separate from item placement. Play checks inspect model positions in a temporary copy, independently of the artwork. The ordinary static game excludes the timing and verification hooks. An earlier development collect project can be upgraded using its exact reviewed fingerprint, including when it advertises the same 0.2.0 development version.

### Chromium before the WebKit tuning

Before changing the starter stylesheet, the [raw Chromium trace](orchard-chromium.json) came from a cold Linux headless Chromium 147.0.7727.15 session using the generated device page on loopback. The desktop viewport was 1366 × 900 at DPR 1. The game iframe measured 1040 × 648. With instrumentation enabled, the run warmed up for ten seconds and recorded 18,001 frames over 300,004.6 ms. The p50 and p95 frame interval were 16.7 ms, and p99 was 16.8 ms. First and last minute p95 both measured 16.7 ms. No intervals exceeded twice the 60 Hz target interval. Reported dropped simulation time was zero.

The initial frame was ready after 46.1 ms on loopback. Synthetic input to the next callback measured 17.7 ms at p95. Physical display latency, power mode and GPU counters remain unknown. Other local development work ran concurrently. This trace is a single sample with no paired five-minute control, no phone and no shaped network. It does not satisfy the full device matrix.

The stored sample belongs to the earlier stylesheet revision. The current fixture check rejects it as mismatched. To inspect this historical sample independently of the current revision, run the following read-only summary from the source checkout.

```sh
node --input-type=module <<'JS'
import fs from 'node:fs'
import {analyze} from './release/trace.js'
const trace = JSON.parse(fs.readFileSync('docs/plan/evidence/orchard-chromium.json'))
console.log(analyze(trace))
JS
```

### Cross-browser smoke results

The initial measured cold and warm three-second runs reported p95 of 16.7 and 16.8 ms in Chromium, 17.28 and 17.28 ms in Firefox, and 22 and 26 ms in WebKit. With timing hooks disabled, the WebKit controls measured 21 and 24 ms. Chromium and Firefox made seven fixture requests cold and zero warm. WebKit re-requested game.json and rules.json warm.

On this Linux WebKit build, redrawing only the moving areas produced 21–22 ms p95. The plain background and square, unshadowed canvas reached 17 ms twice in a short experiment. A follow-up with the simplified CSS reported 19–21 ms p95 over four instrumented runs. Both cold and warm groups missed the 60 Hz threshold twice. The analyzer flagged both groups. The threshold remains unchanged. Smaller canvas, opaque canvas and promoted layer experiments did not consistently resolve the delay.

The optional command receipts compare hashes and command order outside the client's project. The rehearsal rejects removal of the schema discovery event. The [hardware matrix](../../../release/matrix.mjs) rejects absent profiles, incompatible reported environments and missing checks. Browser or device labels alone cannot close the register.

### WebKit after the stylesheet change

The [cold WebKit trace](orchard-webkit.json) recorded 15,733 frames over 300,009 ms after a ten-second warmup. On Linux headless Playwright WebKit 26.4 (WPE), frame intervals were 18 ms at p50, **24 ms at p95** and 28 ms at p99. The first minute measured 27 ms at p95 and the last measured 22 ms. There were 20 hitches and zero reported milliseconds of dropped simulation time. The measured draw call duration was 1 ms at p95. This excludes the cost of presenting the frame.

The run missed the 60 Hz budget. The game became controllable after 81 ms on loopback. The viewport was 1366 × 900 at DPR 1 with a 1040 × 648 game frame. This single instrumented run on a shared host lacks a five-minute control. Despite the reported user agent, the test did not run on Apple Safari or physical mobile hardware.

Of 7,728 intervals above 1.1 times the target period, all had a preceding measured callback. Its combined update and draw duration was 1 ms at p95 and never exceeded the 16.67 ms budget. The longest streak spanned 703 late intervals and the maximum was 59 ms at sample 1673. Timer quantization, compositing and scheduling prevent attributing the delay to a single cause. Two additional three-second controls without drawing reached 17 ms at p95. Separate sprite canvases on a static background measured 19–20 ms across four runs against 19 ms twice for the ordinary game. We kept the single canvas.

The current fixture includes additional digests for the measurement markup, stylesheet and timing library. Both historical traces predate those checks. This command recomputes the WebKit diagnostics with the recorded fixture identity only. It cannot establish current release eligibility.

```sh
node --input-type=module <<'JS'
import fs from 'node:fs'
import {summarizeTraces} from './release/device-report.mjs'
const trace = JSON.parse(fs.readFileSync('docs/plan/evidence/orchard-webkit.json'))
console.log(summarizeTraces([trace], trace.fixture).runs[0].pacing)
JS
```

### Offline terminal recovery

The Linux x64 [adversarial rehearsal](../../../tests/adversarial.mjs) passed the five refusal and recovery paths in the [operator guide](../../handoff.md#rehearse-failures-offline). Each CLI call ran in a private network namespace with an empty environment and read-only engine bindings. Failure snapshots compared directory contents and file digests. A separate [reader and writer regression](../../../tests/cli.mjs) replaced files during opening and simulated a failed disk flush. Replacement was rejected for text and binary inputs. Interrupted writes preserved the original file and a subsequent edit succeeded.

During development Node 22.23.4 refused fsync under its experimental permission model. The rehearsal uses Bubblewrap filesystem and network isolation and keeps real disk flushes enabled. These are automated CLI results only. See the independent trials above for actual model responses.

### Website frame styling and movement response

The host page used a 10 px corner radius on the iframe itself. A Linux headless WebKit experiment compared that rule with a zero radius using the same uninstrumented Orchard site at a 1366 × 900 viewport. Each run opened a new page and loopback server, warmed up for one second and recorded three seconds. In order, the runs were square, rounded, rounded, square, rounded, square, square, rounded. All four square runs reported 17 ms p95 and 17 ms p99. Rounded runs reported 19 ms p95 and 20–22 ms p99. None recorded hitches. These small comparisons motivated removing the iframe rounding from the sample host. They cannot isolate every difference from the earlier five-minute trace.

The [new raw trace](orchard-webkit-square.json) records a cold headless WebKit 26.4 run on Linux x64 with the square iframe and an instrumented copy of Orchard. The viewport measured 1366 × 900, the iframe 1040 × 648 and DPR 1. Startup took 59 ms on loopback. After a ten-second warmup, 18,592 intervals spanned 300,011 ms. Median was 16 ms, p95 and p99 were 17 ms, and first and last minute p95 both measured 17 ms. Four individual frames exceeded 18.33 ms, with a maximum of 21 ms. No intervals exceeded twice the 60 Hz period. No simulation time was dropped.

All 387 completed synthetic key holds produced a draw moving in the requested direction. The 95th percentile was 17 ms from dispatch to the next callback and 33 ms from dispatch to the first draw showing the requested motion. Display presentation and hardware latency remain unknown.

This single instrumented result meets the frame interval thresholds. The full paired controls, repeated cold and warm measurements and physical device matrix remain open. The gate correctly returns exit 6 for this file alone.

```sh
node cli/lumen.mjs device inspect --file docs/plan/evidence/orchard-webkit-square.json --json
node release/device-report.mjs gate docs/plan/evidence/orchard-webkit-square.json
```

### Paired trial review

The [batch evaluator](../../../release/agents.mjs) checks the three-pairs-per-family target and separates scripted rehearsals, clean completions and failed attempts. It compares saved project and export bytes with the trusted templates and evaluator records, verifies terminal receipt order and checks the capture and touch image hashes. The [tests](../../../tests/handoff.mjs) use synthetic counts to exercise the two-family threshold. These counts are excluded from independent trial evidence. See the [operator protocol](../../handoff.md#compare-independent-trials) for the redacted logs, challenge evidence and metadata required for review.

### Repeated WebKit benchmark on a shared host

**The repeated measurements failed the 60 Hz budget.** The Linux x64 headless WebKit 26.4 batch ran for 2,486 seconds using the same probe identity as the square iframe trace. Each pair ran in a fresh browser context. Each trial warmed up for ten seconds and recorded five minutes. All eight [raw downloads](webkit-pairs/) are retained. No trial was excluded. Percentiles below are in milliseconds.

| Pair | Cache | Meter | Frames | p50 | p95 | p99 | Hitches | Motion p95 |
|---|---|---|---:|---:|---:|---:|---:|---:|
| 1 | Cold | On | 18,583 | 16 | 17 | 17 | 3 | 33 |
| 1 | Warm | On | 8,485 | 36 | 53 | 61 | 4,953 | 62 |
| 2 | Cold | On | 10,348 | 29 | 45 | 52 | 3,358 | 54 |
| 2 | Warm | On | 8,981 | 34 | 51 | 60 | 4,618 | 56 |
| 3 | Cold | On | 11,233 | 26 | 42 | 51 | 2,153 | 54 |
| 3 | Warm | On | 9,084 | 33 | 49 | 57 | 4,281 | 64 |
| 4 | Cold | Off | 11,565 | 24 | 41 | 51 | 1,847 | — |
| 4 | Warm | Off | 14,493 | 16 | 46 | 56 | 2,058 | — |

All 2,322 completed holds in the instrumented trials produced movement. Draw submission p95 stayed at 1 ms. Both control trials also missed the frame target. The measurements cannot separate the cost of presentation from scheduling delays. The trial order and changing host load confound comparisons of cache state and instrumentation.

A concurrent workload was observed using roughly six of eight logical CPUs after the first pair. [System samples](webkit-pairs/pressure.jsonl) every 15 seconds begin 33 seconds into the second cold run. The first pair has no continuous load record. During the final warm control the one-minute load average fell from 11.87 to 4.03 between the first and last observations. First-minute frame p95 was 56 ms and last-minute p95 was 17 ms. Repeat on a dedicated machine to investigate. These shared-host results cannot certify installed Safari or physical devices.

```sh
node release/device-report.mjs gate docs/plan/evidence/webkit-pairs/[1-4]-*.json
```

The current check exits 6 with LAB_ENVIRONMENT, REPEATED_COLD_BREACH and REPEATED_WARM_BREACH. To inspect the historical results after the fixture changes, use the recorded fixture identity without submitting them to a current release gate.

```sh
node --input-type=module <<'JS'
import fs from 'node:fs'
import {summarizeTraces} from './release/device-report.mjs'
const root = 'docs/plan/evidence/webkit-pairs/'
const runs = fs.readdirSync(root).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(fs.readFileSync(root + f)))
console.log(summarizeTraces(runs, runs[0].fixture).paired)
JS
```

### Current WebKit smoke rerun

Two cold and warm instrumented Orchard pairs and one control pair all measured 16 ms median and 17 ms p95 and p99, with zero hitches. [Trace files and host summary](webkit-smoke/) record the three-second Linux headless trials. Average host CPU busy time ranged from 29.0% to 35.7%. The short rerun did not reproduce the sustained shared-host regression. It leaves the earlier five-minute results and physical-device gates in force.

### Installed browser runner rehearsal

The [desktop command](../../devices.md#run-an-installed-desktop-browser) requires an explicit channel and bounded device profile. A test harness substituted Linux Chromium 147 for the installed channel in a private Xvfb display and isolated network namespace. The browser selected a 1050 × 793 viewport with a 987 × 571 game frame. Each cold trace requested seven game files. Both warm traces requested zero. The observations matched all four raw download hashes. The independent gate rejected this smoke set with exit 6 for short duration and insufficient cold and warm trials. A separate headless browser substitution failed with WRONG_DESKTOP_BROWSER before data collection. These checks exercise the measurement workflow only. They supply no physical desktop or phone results.

### Windows desktop timing results

On December 12, 2026, the installed Chrome and Edge channels ran sequentially on one HP OmniBook 7 Flip 16-au0xxx running Windows 11 Home 10.0.26300 in Balanced mode at 60 Hz. Both reported Intel Arc 140V via ANGLE Direct3D 11. The canvas acceleration status field was unavailable. Both used DPR 2. The visible Orchard page used a loopback server, a fresh browser context for each pair and a repeat visit for the warm sample. Each browser recorded six instrumented and two control samples of five minutes each after ten seconds of warmup.

| Browser | CSS viewport | Frames | p95 range (ms) | p99 range (ms) | Hitches | Worst interval (ms) | Cold first control (ms) | Warm first control (ms) |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Chrome 158.0.8127.108 | 1037 × 739 | 143,996 | 17.0–17.2 | 17.9–18.5 | 2 | 33.7 | 44.3–50.8 | 26.9–29.2 |
| Edge 159.0.4402.55 | 1029 × 742 | 143,989 | 17.0–17.2 | 17.8–19.0 | 6 | 44.0 | 44.7–49.4 | 25.6–29.1 |

Every cold sample requested seven files and every warm sample requested zero. Each browser recorded 2,322 instrumented movement holds with zero misses. The cold median p95 difference against the control was −0.1 ms for Chrome and +0.1 ms for Edge. Warm differences were zero. Mean host CPU utilization across sampling intervals was 14.0% and 14.4% respectively. Host utilization includes other processes.

All 16 raw files matched the SHA-256 digests in their observations. No interruptions were recorded. Recomputing the gate from the downloads on Linux reproduced both Windows summaries with no timing blockers. An earlier Chrome launch stopped before recording any data. A successful smoke run and that failed attempt are excluded from the full sample set.

Both sets qualify for hardware review. The timing runs leave memory calibration, manual interaction and embedding checks, other devices and shaped-network trials open. These numbers apply to this fixture on this machine.

### Headless website recovery

The [resilience command](../../devices.md#test-failures-in-embedded-games) passed with bundled Chromium 147, Firefox 148 and WebKit 26.4 on Linux and installed Chrome 158 and Edge 159 on Windows. Each check used a fresh 1280 × 900 headless context with simulated DPR 2. Orchard used 1,146 × 646 backing pixels for a 573 × 323 CSS canvas and collected its first apple while Prism showed a missing scene warning. After the scene returned, an injected quota error left move and undo working. The check observed no canvas move animation until reduced motion was turned off. The failed write was absent at the next mount. A successful write restored one move at the final mount. The host accepted keyboard input after removing both frames.

These checks exercise the bundled exports under controlled faults. Browser engine emulation, storage exceptions and simulated display settings leave the operator's physical device checks open.

### Calibration and cache evidence in the matrix

The [matrix](../../../release/matrix.mjs) rechecked the 16 original Windows samples against the recorded request lists. All eight cold runs requested the correct seven files once and all eight warm runs requested none. Both Windows and Linux reproduced the same open operator checks. In separate test copies with the matching headless calibration archives attached, the matrix rejected both slots for headless measurement, profile differences and growth. [Regression tests](../../../tests/device.mjs) cover altered versions, changed power settings, omitted archives, a substituted memory record, a linked directory and a rising reference followed by a flat candidate.

### Graphics recovery in Fir valley

The [graphics command](../../devices.md#verify-webgl-context-recovery) restored the original 922 × 397 pixel buffer after a forced WebGL context loss. Advancing the camera changed the buffer and moved the route to step one. Headless Chromium 147, WebKit 26.4 and installed Windows Chrome 158 and Edge 159 passed. Headless Linux Firefox 148 returned WEBGL_RECOVERY_UNAVAILABLE. Its visible browser mode passed on an isolated virtual Xvfb display. Each comparison used the same browser and context within one run. These checks cannot certify graphics hardware or the installed Firefox profile.

## Repeated mount measurement controls

In headless Linux Chromium 147, three repetitions of each combination below used fresh browsers, the same five checkpoints and garbage collection after frame removal. The table gives the median increase in JavaScript heap bytes between the warm baseline and cycle 20. The original driver used Playwright selectors and polling. The updated driver awaits the batch handler through CDP.

| Host contents | Original | Direct batch |
| --- | ---: | ---: |
| Orchard and Prism | 73,156 | 11,432 |
| Minimal frame markers | 72,848 | 11,244 |
| Host only, simulated cycle delay | 67,200 | 8,188 |
| Games plus a retained 4,096-element array each cycle | 397,756 | 340,468 |

The host-only change shows that the measurement method contributes to growth. No control values are subtracted from the release measurements. All six deliberate retention trials triggered the existing growth rule. All three direct game trials also triggered it, so the smaller increase still warrants investigation.

Separate four-process headless calibrations with the new driver on Windows Chrome 158 and Edge 159 stayed within their own reference ceilings and plateaued by cycle 20. Linux Chromium still reported growth. These observations cannot certify visible desktop memory or establish the absence of leaks. The [calibration instructions](../../devices.md#calibrate-repeated-mounts) explain how to keep old and new archives separate.

## Manual recording visibility

At 320 × 568, 390 × 844 and 844 × 390 in touch emulation, tapping Start left the entire game canvas below the viewport on Chromium and WebKit. Chromium continued recording and WebKit was still loading at the 1.2 second check. The [manual overlay](../../../release/manual.css) places the game and Stop control in the viewport without scrolling. All six repeated checks showed the whole canvas. The [visibility observer](../../../release/manual.js) interrupts a run when the frame drops below 99% intersection. A regression test moves the frame sideways while leaving document visibility unchanged. The device gate requires the new manual recording layout on phone submissions and refuses mixed probe digests. These layout tests establish no physical phone timing results.

## Visible desktop memory calibration

The installed Chrome 158.0.8127.108 and Edge 159.0.4402.55 channels ran sequentially on the same Windows 11 HP OmniBook used for the timing trials. The viewport and scale matched the original recordings in each browser. Each series used three fresh reference processes, then a fourth candidate process. The ceiling was fixed at the largest of the 15 reference readings before the candidate launched.

The first visible series used the cdp-batch driver with Playwright display queries. Both candidate runs stayed under or at their own limits but grew at every checkpoint. To examine observer effects, 16 additional headless runs crossed two browser channels with two repetitions and four conditions. All four runs with Playwright display reads reported growth. Zero of four with no display queries and zero of four with direct CDP display reads did so. All four direct runs with deliberately retained arrays reported growth. The two repetitions reversed the order of conditions.

The cdp-display collector reads the same visibility, viewport and scale information directly through CDP. The second visible series used entirely fresh references and the original strict growth rule. Memory readings are JavaScript heap bytes after garbage collection.

| Channel | Reference peaks | Limit | Candidate at 0, 5, 10, 15 and 20 cycles | Calibration result |
|---|---|---:|---|---|
| Chrome | 783688, 783444, 783968 | 783968 | 772760, 782356, 782584, 783672, 783444 | Growth warning on reference 3 |
| Edge | 784748, 784748, 784748 | 784748 | 773604, 783164, 783380, 784748, 784748 | No automatic memory blockers |

Chrome reference 3 rose from 772796 to 782372, 782568, 783688 and 783968 bytes. Its warning remains attached even though the candidate dropped by 228 bytes at the last checkpoint. Each checkpoint across both visible series had one document, 55 nodes and eight listeners. These counters cannot establish the absence of retained allocations. Operator checks and other device profiles remain open. Do not use these machine-specific ceilings for another device, browser build, method or fixture.

### Installed Firefox timing and browser coverage

On December 13, 2026, the installed Firefox 162.0 Store build ran the manual Orchard fixture on the same Windows laptop at 60 Hz. The visible viewport measured 1280 × 682 CSS pixels at DPR 2. Three cold and warm pairs had instrumentation enabled. One control pair had instrumentation disabled. Each trace lasted five minutes after warmup. A resize, hidden windows and a failure to acquire focus interrupted earlier attempts. The reviewed set uses complete pairs only.

All eight traces passed the timing gate on both Windows and Linux. Together they recorded 143,950 frame intervals, 34 hitches and a worst interval of 41.78 ms. Each trace had a p95 of 16.68 ms. The p99 range was 16.68 to 16.72 ms. First control took 41 to 53 ms cold and 84 to 104 ms warm. All 2,322 instrumented movement holds reached the draw probe. Separate server logs showed seven expected game files on each cold load and zero requests on each warm visit. The manual fixture logs were checked separately from the Chrome and Edge runner observations. Firefox memory references, the candidate and operator review remain open.

A separate compatibility exercise covered six starter kit exports and seven portfolio exports on Chrome 158, Edge 159, installed Windows Firefox 162, Linux Firefox 148, Chromium 147 and Linux WebKit 26.4. All 78 minute-long runs reached a gameplay checkpoint. A subsequent Bellrise reset timed out in Windows Firefox. Only 65 runs met both frame targets under the initial test conditions. Five WebKit cases still exceeded target in isolation. Two shorter passes ran all six configurations concurrently. The first reached 73 checkpoints. After clearing the Linux Firefox launch environment and allowing Bellrise to settle before scripted input, the second reached all 78. The starter Glimmer Post run in Linux Firefox recorded only 7.96 seconds of ten expected seconds of frame intervals. These scripted exercises leave physical Safari, mobile and manual checks open.

### Chrome memory follow-up

Two visible 120-cycle trials on the original Chrome build showed JavaScript heap changes of −92 and 0 bytes between cycles 25 and 120. Deliberately retained arrays produced increases over 1.55 MB. In separate 300-cycle tests, clearing the page's resource timing buffer did not stop growth in Chrome's embedder heap.

Four direct browser protocol trials used the same 300-cycle fixture and compared the first and last nine readings by median. With network inspection disabled the embedder heap rose by 25,616 and 30,232 bytes. With inspection enabled it rose by 1,385,696 and 1,405,680 bytes. Three attempts to collect the final comparison failed before a complete record was available. The final completed run retained two documents and 868 nodes throughout. The other three runs reported one document and 55 nodes. All four reported eight listeners. These results suggest that inspection affects browser memory readings. They do not resolve the original JavaScript heap warning. Keep the original calibration and its decision.
