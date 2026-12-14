# Local 0.2.0 candidate checks · 2026-12-12

See the [distribution and upgrade guide](../../release.md). Local tests used Node 22.23.4, npm 10.9.9 and Linux x64. The engine remains private in the workspace. The separate portfolio repositories were left unchanged.

- ED05. [Studio tests](../../../tests/studio.mjs) loaded the sample proposal from the original scene, discarded it, compared the full CLI and editor reviews, applied the two edits as one group, checked the resulting project digest, reversed the group and reapplied it. A follow-up preserved the source ranges and treated unreported cost as unknown. Stale inputs, duplicate escaped keys, oversized files, overlapping sources and negative costs were rejected. HTML-like author text remained text. This is a reproducible local workflow. The [independent trials](handoff-devices.md#independent-terminal-results) cover discovery, edits and recovery in Orchard. Studio parity and undo were exercised separately.
- REL01. [Candidate checks](../../../release/check.mjs) generated runtime and development CycloneDX inventories, third-party notices, an audit report, a source ZIP and runtime tarball. The lockfile lists 15 development packages, including an optional macOS dependency absent on this Linux host. No production dependencies. The npm audit reported zero known vulnerabilities at the time of the check. The tarball contained 57 files. A fresh TypeScript consumer imported all 26 entries. The declaration and export baseline starts at this candidate. [Negative checks](../../../tests/release.mjs) reject drift, missing integrity data and unexpected package files. A fresh offline install from the extracted source rebuilt the runtime to the same npm package integrity.
- REL02. [Nested deployment checks](../../../tests/embed.mjs) ran on headless Playwright Chromium 147.0.7727.15, Firefox 148.0.2 and WebKit 26.4 at 1366 × 900. The WebKit test initially lacked a functioning audio backend. A private Linux launcher with the missing libraries and GStreamer plugins enabled an actual AudioContext resume. All three passed focus, keyboard isolation, audio unlock, close invocation, navigation and 20 remount cycles. A targeted Chromium run after warmup returned to one document, 47 nodes and 28 listeners at every sample. Used JS heap rose from 1,918,508 to 1,972,064 bytes. This short sample leaves long-term heap behavior unresolved. No equivalent heap counters were collected in Firefox or WebKit. No physical handset or installed desktop product is certified.
- REL03. [Migration checks](../../../tests/upgrade.mjs) exercise a saved early Prism fixture with no engine/player.js, authored collection rules, nested export, stale backup refusal, modified script rejection and rollback. The actual earlier Orchard and Prism folders were upgraded to fresh directories. The original Orchard won on the third pickup. Prism replayed a 22-move solution by keyboard and touch. All ten included files in each restored folder matched their respective originals. Deployment rehearsals use loopback and require no hosting credentials. The [independent terminal trials](handoff-devices.md#independent-terminal-results) passed. Device verification remains open.

## Rebuilding earlier transfers

REL03. The [handoff tests](../../../tests/project-handoff.mjs) keep strict open behavior for a stale build, require both transfer digests for a rebuild, reject changed sources and leave no output if the browser is unavailable. The [installed check](../../../release/author.mjs) exercises the same preview and application with Orchard.

The saved narrated Glimmer Post adaptive edition had an earlier 0.2.0 player. Strict inspection rejected its old manifest. The [rebuild workflow](../../release.md#rebuild-a-transfer-with-an-updated-player) verified the game in Chromium with the current player. Both transfers retained revision `sha256:7797e446a9ae137815c8eb75f21317c4375b3dfa0388f6db93362066816e5843` and identical document strings. The previous CLI installed offline and opened the preserved backup. The resulting static rebuild matched all 37 files and paths in the saved ZIP. This is a local same-version migration and rollback check. The [independent Orchard trials](handoff-devices.md#independent-terminal-results) were completed separately. Device review remains open.

## Starter package verification

REL01 and REL03. The [release kit command](../../release.md#build-the-starter-kit) assembles all six template handoffs from a freshly installed CLI. Each reviewed site is checked against the pinned manifest, rebuilt from the handoff, then checked again inside the gallery. The [negative tests](../../../tests/release.mjs) reject file additions, omissions, path escapes, changed bytes, a wrong base path and the wrong manifest. A local rehearsal using the previously installed 0.2.0 CLI produced both ZIPs. The gallery opened and closed all six games on each of two Chromium viewport sizes without initial game requests or lost launcher focus. No deployment occurred.

## Repeated mounting on the device fixture

REL02. The [host exercise](../../devices.md#measure-repeated-mounts-on-a-device) runs a warmup and stops after every five removals for operator measurements. The [browser checks](../../../tests/embed.mjs) reached all four checkpoints at 390 × 844 in Chromium, Firefox and WebKit. They also interrupted a run and substituted an incorrectly unmuted Prism page to confirm both cases prevent continuation. The initial Chromium trial with matching warmup and measurement paths returned one document, 60 nodes and 19 listeners at baseline and every checkpoint after garbage collection. The release report stores those counters and heap readings under hostExercise in embed.json for Chromium. The viewport exercise does not establish phone memory use or sound behavior on hardware.

### Memory counter investigation

PERF04 and REL02. The first 20-cycle automated run had a rising JS heap even though its document, DOM and listener counts were flat. To investigate, a local diagnostic increased the batch stop from 20 to 200 in memory and used the same two games, cache-enabled loopback server, fresh Chromium 147 headless profiles and a 390 × 844 viewport. The diagnostic controlled Chromium directly through a local DevTools pipe, awaited each host batch and forced garbage collection before reading Runtime.getHeapUsage. The second condition also enabled Network before navigation. Neither condition intercepted requests.

| Completed cycles | JS bytes | JS bytes with Network | Embedder bytes | Embedder bytes with Network |
|---|---|---|---|---|
| 0 | 503552 | 503552 | 437688 | 449328 |
| 5 | 506316 | 506316 | 445128 | 481440 |
| 10 | 508084 | 508084 | 447168 | 509176 |
| 15 | 508460 | 508460 | 758784 | 532784 |
| 20 | 518332 | 515604 | 710400 | 564600 |
| 40 | 516684 | 516552 | 776824 | 682400 |
| 60 | 517804 | 516712 | 469248 | 767968 |
| 80 | 518876 | 517832 | 755528 | 1181864 |
| 100 | 520288 | 518596 | 492640 | 1257872 |
| 120 | 521420 | 518756 | 490960 | 1343664 |
| 140 | 521996 | 519332 | 493688 | 1238376 |
| 160 | 521996 | 519332 | 496648 | 1327272 |
| 180 | 521696 | 519032 | 499144 | 1415960 |
| 200 | 521732 | 519068 | 501128 | 1505560 |

Every sample in this pair had one document, 55 nodes and six listeners. The DevTools embedder counter was sensitive to network recording. The difference also appeared in an earlier pair whose temporary directory cleanup failed after capture. The repeat above waited for browser exit before cleanup. Neither counter measures total process memory. This diagnostic does not rule out retained game resources or establish a device budget. The [matrix](../../../release/matrix.mjs) now requires a method, calibration, byte cap and all five checkpoint measurements on each device. Physical calibration remains outstanding.

## Pinned website updates

CLI06 and REL03. [Project tests](../../../tests/cli.mjs) cover changed URL bases, added UTF-8 byte order marks, stale source revisions, occupied destinations, changes during staging and changes during playback. A previous export remained intact after a second pinned export. [Recipe tests](../../../tests/author-project.mjs) exercise revision and manifest rejection on Sunset Crossing. The [handoff rehearsal](../../../tests/handoff.mjs) rejects preview-only evidence and a different verification manifest. [Starter packaging](../../../release/kit.mjs) previews each of the six exports, builds with the reviewed revision and digest, checks byte counts and verifies against the same pins.

### Windows remount follow-up

On one Windows host with Intel Arc 140V graphics, installed Chrome 158.0.8127.108 and Edge 159.0.4402.55 ran headless at 1366 × 768. The static site matched all 35 files in the device kit. Four fresh profiles per browser and method repeated the 20-cycle exercise. Both browser and method combinations flagged MEMORY_GROWTH on the fourth run. Counts of documents, nodes and listeners stayed constant.

| Fourth run | Chrome JS heap increase | Edge JS heap increase |
|---|---:|---:|
| Playwright with normal instrumentation | 59,528 bytes | 59,188 bytes |
| Direct pipe without network recording | 11,708 bytes | 11,680 bytes |

A longer diagnostic altered the host stop to 200 and repeated it with inert child documents. The last 60 cycles showed a 264-byte decrease for games in both browsers and no change in either control. These single longer runs help investigate the initial rise. They do not replace the required hardware measurements.

A separate pair of per-browser snapshots compared shallow sizes before and after 20 cycles without querying resource entries. The net increase under V8 code nodes was 13,472 bytes in Chrome and 13,460 in Edge. Instruction streams represented 9,856 bytes in each. Array nodes decreased by 6,896 bytes in each. The ordinary object category increased by 16 bytes. Snapshot collection affects the measurement. These categories cannot identify all retained native, audio or GPU resources. Preserve the memory warning and obtain matched measurements on the intended devices. Raw snapshots remain outside distributions.

### Windows memory controls over 400 cycles

The Windows follow-up repeated three game trials and three inert-frame controls per browser in fresh headless profiles. One additional positive control per browser retained a 4,096-element array each cycle. The starting fixture matched all 35 exported files. Only the diagnostic copy extended the host stop to 400 and applied the control changes. A direct browser pipe requested garbage collection at baseline and every five cycles. All 14 runs reached all 81 checkpoints. Windows logged plugin pipe contention and renderer task manager warnings.

| Condition | Trials | JS change over cycles 0–20 | JS change over cycles 200–400 |
|---|---:|---:|---:|
| Chrome games | 3 | +11,708 B | +140 B |
| Edge games | 3 | +11,680 to +11,836 B | +140 to +296 B |
| Inert frames | 6 | +9,980 to +10,008 B | +11,372 B |
| Deliberately retained arrays | 2 | +340,640 to +340,680 B | +3,282,768 to +3,283,048 B |

The [same growth check](../../../release/matrix.mjs) flagged 13–18 of 77 overlapping 20-cycle windows per game run, 20 per inert run and all 77 per positive control. No run triggered the document, node or listener retention warning. That includes the retained arrays, which illustrates why DOM counts alone cannot establish cleanup. The game heap rose early and changed very little in the second half. These measurements keep the initial growth warning open and supply no calibrated device cap or GPU allocation bound.

### CLI calibration rehearsal

The [calibration command](../../devices.md#calibrate-repeated-mounts) measured three references and one candidate in fresh headless browser processes for each channel. The collector saved the maximum reference JS heap reading before launching the candidate. All runs used Playwright routing, a 1366 × 768 viewport and forced collection after each checkpoint. The Linux recheck reproduced the reported blockers from all three sets, including the two collected on Windows.

| Channel | Reference ceiling in bytes | Candidate peak in bytes | Warnings |
|---|---:|---:|---|
| Linux Chromium 147 | 1,879,656 | 1,879,660 | Growth and limit |
| Windows Chrome 158 | 1,982,824 | 1,982,824 | Growth |
| Windows Edge 159 | 1,983,020 | 1,982,440 | Growth |

Each of the nine references also showed strictly increasing JS heap readings across all five checkpoints. The four-byte overrun illustrates the sensitivity of a maximum with no margin. A virtual Xvfb run using a Chromium substitution exercised the visible collector, matched the same 1050 × 793 viewport four times and reproduced a growth warning on recheck. All four sets are lab diagnostics. Physical calibration remains open.

### Windows fixture generation and output locks

Two of 20 repeated Windows report reads hit EPERM while renaming temporary project or export directories. The [fixture](../../../release/embed.mjs) now calls the starter and build manifest generators in memory. Its 35 files matched the previously recorded site byte for byte. All 20 subsequent reads matched their eight observations per browser. The [website regression](../../../tests/embed.mjs) compares both game folders against ordinary CLI builds, including manifests.

A second Windows check created and exported 25 pairs of Orchard and Prism projects. All 50 exports matched their corresponding in-memory files. No retry was required in those 100 real directory renames. The [CLI fault test](../../../tests/cli.mjs) injects transient and persistent locks, a competing output and a revision change. Only the final directory rename is retried. Each attempt checks the destination and repeats any staged-build and revision checks.

### Remount diagnostics

An offline CLI installation check stopped at cycle 10 with REMOUNT_INCOMPLETE. Twelve instrumented reruns each reached cycle 20 in both the counter and snapshot phases. None reproduced the interruption. The original cause remains unknown. The collector now checks the host status before reading the observer's frame count and reports both values, the phase, script error count and blocked request count on failure. A [fault test](../../../tests/embed.mjs) injects an initially unmuted board, checks rejection during warmup and verifies the diagnostic omits page content. Growth and retention criteria remain unchanged.

## Cross-platform migration rehearsal

The installed 0.2.0 CLI upgraded local copies of the original 0.1.0 Orchard and early Prism projects on Linux and Windows. The two platforms produced identical bytes for all nine Orchard and ten Prism build files. The backup and restored copies each matched all ten included inputs per game. The original authored documents and source directories were unchanged. Both builds won with keyboard and touch under their respective /games/ paths.

A loopback deployment combined these exports with the four static host files in the device kit. The full interaction and Web Audio checks passed in headless Chromium and Firefox on both platforms and WebKit on Linux. Playwright WebKit 26.4 on Windows lacked AudioContext in both standalone and embedded pages. The sound activation test failed. A separate silent-mode run verified a disabled Silent button, a [Step] caption on movement, focus changes, navigation and repeated removal. This fallback does not pass the audio check. No physical speaker or Safari results are implied.

The [Windows PowerShell walkthrough](../../installed.md#windows-powershell) used a separate local folder with spaces, Windows PowerShell 5.1, Node 24.14.0 and npm 11.9.0. It installed the bundled CLI offline, checked Chromium, created Prism and verified the 22-move solution under /play/. The matching browser binaries were provisioned separately before the offline install. The Linux release build still uses Node 22.

## Warm cache deployment and rollback

REL03. With the previous packaged CLI we built Orchard twice under /play/ and changed the pickup goal from five to three. A one-hour private max-age on stable file URLs left Chromium 147 and Firefox 148 showing five on both visits after the update. WebKit 26.4 fetched the new rules. With revalidation and content-based ETags, all three showed five, five, three, three and five on successive visits in the same context. Each reused unchanged bytes. The [release check](../../release.md#check-a-returning-player-after-an-update) now repeats the revalidation case with the installed CLI and saves cache.json. The one-hour policy remains useful on the isolated timing fixture where files never change during the test.
