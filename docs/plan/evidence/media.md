# Media pipeline · 2026-12-12

Run `npm run build && node --test tests/generate.mjs` from a checkout with Chromium and Firefox installed. See the [generation workflow](../../generation.md).

- GEN01 passed on Node 22.23.4. A preview left only the input file. Two separate runs produced identical asset hashes. Reusing the destination verified cached output, a seed edit changed revision, and replacing an atlas failed integrity checks. No credentials were supplied. The lock covers the local provider and declared tool inputs.
- GEN02 produced the atlas, icon and material maps. Chromium and Firefox rendered opaque, transparent and opaque pixels at the same point across two frames and a loop. Removing the normal map caused a load failure. Invalid pivots, dimensions, palette references and duplicate output IDs failed validation. Broader image import remains under DATA02.
- GEN04 produced score, effect, captions and local English voice with FFmpeg Flite. Both browsers rendered a nonzero offline mix, verified loop flags and selected Spanish text for es-MX. PCM tests checked peaks and endpoints. The voice branch is optional on machines without Flite. Additional voice languages, recorded lines, listening tests and rights review remain.
- DATA02 added bounded PNG decompression, chunk checksums, scanline validation and PCM alignment checks. Tests rejected a damaged stream even after its checksum was recomputed. Full 3D and compressed texture conversion remain open.

The optional runtime module is separate from the starter. Remove its import and restore a previous trusted asset manifest to roll back a media change.
