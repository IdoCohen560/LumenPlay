# Author a 3D model from the terminal

Use Node 22 with dependencies installed and the runtime built. Start with the [jointed courier](../recipes/courier.json) and [grove](../recipes/grove.json). Both samples are original MIT-licensed assets. The model command runs locally with no API keys.

```sh
node cli/lumen.mjs schema model --json
node cli/lumen.mjs model --file recipes/courier.json --dry-run --json
node cli/lumen.mjs model --file recipes/courier.json --environment recipes/grove.json --viewer --out preview3d --json
node cli/lumen.mjs assets pack --project preview3d --json
python3 -m http.server 4191 --bind 127.0.0.1 --directory preview3d
```

Visit [the local inspector](http://127.0.0.1:4191/). Drag or focus the canvas and press the left and right arrow keys. Try both clips, switch detail levels, and compare high, low and disabled shadows. Reduced motion starts in the rest pose. The inspector requires WebGL 2. Serve from localhost or HTTPS for browser integrity checks.

The output directory must be new. Preview with --dry-run to compile in memory and obtain sizes, hashes and triangle counts. Use --viewer for the static inspector and --environment to add a second recipe in the same coordinate system. Without these flags the output contains just two binary glTF files and an [asset catalog](assets.md). To update an inspector, rebuild into a fresh directory. The optional pack and the inspector have independent manifests.

## Recipe contract

Use the schema for field shapes and bounds. Keep the entire recipe under 64 KiB. Unknown properties are errors. The generator supports up to 128 parts, 12 materials, 48 joints, 16 clips, 96 total animation tracks and 32 collision boxes.

- Choose a lowercase ID and supply the license you have rights to use. The license declaration and the full recipe are embedded in the binary. Keep sensitive information out of recipes.
- Use meters and Y up. All centers and pivots use the same model space at rest. Size is full width, height and depth. Box, cylinder, cone and sphere parts can have different sizes on all three axes.
- Define each material with a hex color, roughness and metallic value. The seed controls texture noise. The near mesh includes embedded 64 pixel albedo and normal maps and tangent vectors. The far mesh uses 16 pixel albedo maps, fewer radial segments and skips parts marked near. Keep at least one part marked both.
- For static assets leave joints and clips empty and use a single hyphen for each part's joint. For skinned parts declare the root first with parent set to a hyphen, then declare children after their parents. Each part binds rigidly to one joint. The compiler derives local transforms and inverse bind matrices.
- Animation tracks contain evenly spaced XYZ Euler keyframes in degrees across the clip duration in seconds. The compiler writes quaternion tracks. Repeat the opening pose at the end for a seamless loop. The inspector plays the first model's clips.
- Collisions are axis-aligned boxes in scene extras. Read them from scene.userData.collisions when using Three.js. Physics adapters must apply the model transform. The inspector displays the count and does no collision response.

## Deployment and checks

Copy the viewer output as a unit, including the license notices. Its scripts, textures, controls and loader are local. Each detail tier is fetched on first selection and retained for switching back. The triangle counter includes shadow passes. The displayed counts depend on culling and camera angle. At rest the viewer skips repeat GPU submissions until the scene or camera changes.

The packer handles GLBs from this compiler only. It rebuilds from the embedded source using the installed toolchain and compares the entire file. Rebuild from original recipes when changing versions. The browser validates file sizes and digests against a trusted manifest. Keep the site and manifest on a trusted origin. Decoded sizes are estimates and exclude driver-specific allocations. General third-party model import, smooth multi-joint vertex weighting, compressed embedded GLB textures and automatic distance switching remain future work.

Run `node --test tests/model.mjs` after building. The suite uses a development-only glTF validator and headless Chromium. Set LUMEN_CAPTURE to an existing local directory to save near and far screenshots.
