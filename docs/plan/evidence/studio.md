# Isolated previews and optional editor · 2026-12-12

Run `npm run build` followed by `node --test tests/isolate.mjs tests/studio.mjs` on the supported Linux x64 host with Playwright Chromium installed. Confirm the positive isolation tests ran. A skipped test provides no evidence for that host.

- SEC02. [Isolation checks](../../../tests/isolate.mjs) exercised missing bootstrap, guest attempts to read a host file and environment, loopback HTTP and WebSocket requests, DOM and worker access, CPU and memory exhaustion, oversized results and extra or unknown drawing fields. The local listener received zero requests. Rejected runs created no site. Chromium rendered the validated data with the bundled viewer. See the [drawing protocol and limits](../../isolation.md).
- ED01. [Editor checks](../../../tests/studio.mjs) dragged a crystal onto the scene, edited position and rotation, reparented it to the balloon and exercised undo and redo. CLI replay matched the SHA-256 of the downloaded project and preserved world X at 360. Stale revisions, cyclic parenting, singular transforms, invalid choices and overlapping lines produced no output.
- ED02. The same session set a cut and pose at four seconds, linked two lines and added a third. Camera X stayed at zero at three seconds and reached 25 at four. The editor and ZIP player matched all nine terminal samples, including choices and subtitles. Both followed the choice during playback. The ZIP was exercised under a nested URL. See the [authoring guide](../../studio.md).

The inspector is a silent 2D scene example. These tests do not establish physical-device performance, arbitrary browser script isolation or independent agent usability.

## Material and decision graphs

- ED03. [Material checks](../../../tests/graph.mjs) edited the mix weight and particle count in Chromium. A WebGL2 pixel changed and the low-tier pool showed 12 live particles. The downloaded graph produced the same fragment shader with the terminal compiler. Both paths rejected a circular dependency with the same message. Unknown operators and malformed colors and weights failed schema validation. See [material authoring](../../effects.md).
- ED04. [Behavior checks](../../../tests/navigation.mjs) followed the pursuit node to tick four and compared the highlighted order to the CLI trace. Replacing pursuit with wait changed the digest. The downloaded graph and browser agreed on the edited tick. Reset restored the starting tick. Headless tests rejected an unsupported operator, unknown action, cycle and a one-node budget with no export. See [behavior debugging](../../agents.md).

Run `node --test tests/graph.mjs tests/navigation.mjs` after building. Graphics checks used software WebGL2 in Chromium.

## Standalone player

The [player tests](../../../tests/studio.mjs) used the sample scene and crossing edit. The CLI verified the exported bytes, nine probes and a choice under /scene/. Modified player code and unexpected files were rejected. In a 390 × 844 Chromium viewport the scene stayed in place through the first prompt. The browser decoded both local voices and the tests observed buffer scheduling, cancellation when choosing a path, muting, partial-line seeking and fallback when the wind clip was unavailable. An overlong clip failed before publication. These checks use a local speech tool and an emulated browser. Physical output and perceptual speech quality remain unverified.

## Conditional destinations

The [turn tests](../../../tests/rules.mjs) charge one fuel for landing and choose a destination from the remaining fuel. Keyboard and touch playbacks cover both destinations for the same action. The generated suite covers 14 transitions from 13 actions. Omitting just the last step on one route leaves every action covered and reports the specific missing destination. The original five-route suite remains unchanged for the original rules.
