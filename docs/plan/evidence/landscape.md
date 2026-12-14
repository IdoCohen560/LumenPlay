# Terrain and rendering checks · 2026-12-12

Build and run `node --test tests/landscape.mjs tests/shaders.mjs`. See [usage and limits](../../landscape.md).

- R04. The [browser test](../../../tests/landscape.mjs) renders the exported route under a nested URL in Chromium with software WebGL2. Each of six frames matched the PNG produced with all trees submitted at the same LODs. At 720 × 600 the first view drew 70 near and 435 distant trees in two instance batches. The frustum excluded 1,392 and the wall occluded 102. Total scene submissions ranged from 13 to 16. Tests also cover partially exposed bounds and both directions of the detail switch.
- R07. The route loaded 75 cells, released 50 and maintained 25 residents with 960,600 bytes of terrain arrays. The inspector disposed evicted geometries. The route left the edited cell and returned to 1,999 trees after a view with 2,000. A separate adjacent-cell test went both ways across zero, teleported and cleared twice.
- FX02. Repeating a signed coordinate with the same seed matched all buffers. Shared edge normals and positions matched across both axes. Height queries agreed with all 2,048 triangle centroids to within 1e-10 world units.
- R05. The [CLI probe](../../../cli/shaders.mjs) warmed two shader stages on low and four on high. The first draw compiled zero additional stages on both. A single bright texel yielded red channel values 255 and 128 respectively. An intentional compilation failure identified the fragment variant and source line 3. Both tiers could bypass softening.

These are functional checks on software rendering. Physical GPU time, browser heap limits and continuous movement under mobile load remain unmeasured.

## Repeated traversal

The [terminal review](../../landscape.md#review-a-route-from-the-terminal) passed 24 full-buffer comparisons across two passes, six stops and two viewport sizes in Chromium. Both passes kept 25 cells resident per view. The CLI test also checks four screenshot records and rejects occupied output and conflicting modes. The installed CLI repeats the review in the [offline package check](../../../release/author.mjs).

## R07 terrain update cost

On the local Linux build host with Node 22.23.4, a complete 49-cell replacement with 128 trees per cell took a median 18.79 ms before grid reuse and 6.91 ms afterward. The comparison alternated versions for 15 samples after three warmups, moving from (10000, 10000) to (-10000, -10000) at seed zero. The current implementation samples each grid height once and reads neighboring values for the normal, generating additional heights at the edges. Positions, normals and indices matched byte for byte across 135 combinations of size, coordinate and seed. The test suite checks normals against independently queried neighboring surfaces from size 1 to 254.

For a browser comparison set radius 3, trees 128, lod 8, seed zero and no removals. Visit (10000, 10000), (-10000, -10000), (0, 6), (0, 22), (0, -1) and (31, -32). In one review per version with Chromium 147 software WebGL, the largest observed moveMs across both layouts fell from 27.9 to 13.7. All four PNG hashes matched. These samples include synchronous geometry setup and exclude drawing. Repeated trials on physical devices are still needed to assess visible frame pacing.

Disposable installed copies detected three injected failures. Culling every tree caused a pixel mismatch at stop 0. Skipping geometry disposal raised the count to 37 at stop 4, above the 28 allowed. Keeping the camera at the first stop failed the step check at stop 1. None published a review directory.
