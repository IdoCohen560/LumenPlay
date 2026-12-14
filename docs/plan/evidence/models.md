# 3D generation and preview · 2026-12-12

Reproduce with the [model walkthrough](../../models.md) and [regression tests](../../../tests/model.mjs). Local Node 22, pinned Three.js, glTF Validator and Chromium with SwiftShader.

- GEN03 generated a seven-joint courier with look and stride clips, a static grove, material maps, box proxies and near and far GLBs for both models. The initial independent validator run exposed missing tangents. After adding them and eliminating unreferenced seam vertices all four files produced zero validator messages. Invalid units, dimensions, parent order, references, license, extra properties and missing far geometry failed. A changed binary failed reconstruction before pack activation.
- DATA02 supports these generated meshes and textures. External scene conversion and compressed GPU textures remain open. GEN03 has concrete generation evidence while its broader DATA02 dependency remains partial.
- R03 loaded the exported site under a nested path and switched motion, detail and shadow settings. Near geometry contains 5,516 triangles and far geometry contains 756. At the default angle shadow rendering doubled triangle submissions to 11,032 and 1,512 respectively. Turning off shadows returned to 756 in the far view. The test checks actual browser output, motion differences, mobile viewport width and map assignments. Reference lighting tolerances and hardware checks remain open.

The runtime package has no added production dependency. The optional viewer includes local copies of Three.js modules and both license notices. Roll back by restoring the prior static directory and its trusted manifest together.
