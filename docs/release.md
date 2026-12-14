# Local distribution and migration

Version 0.2.0 is a public [developer preview](https://github.com/IdoCohen560/LumenPlay/releases/tag/v0.2.0). Physical device testing remains incomplete. The npm packages retain the private flag to prevent accidental registry publication. The MIT license remains in place. The runtime tarball supports ESM imports. The source ZIP includes the authoring CLI, editor, examples, fixtures, tests and compiler inputs. CLI protocol and game document schema remain at version 1. Keep the previous checkout until migrated projects have passed their own play tests.

## Verify a local candidate

Use Node 22 with npm 10, the locked dependencies, installed Playwright browsers, speech tools and a host capable of the [isolation checks](isolation.md). See [setup](../README.md). Populate the npm cache before checking the archive. Set LUMEN_ESPEAK to an absolute path if your local eSpeak NG executable is outside PATH.

```sh
npm ci --ignore-scripts
npm run release:check
```

The audit queries the configured npm registry. The clean archive install and runtime consumer installation use the local cache and disable dependency scripts. The command writes to a fresh candidate directory under .local-play. It has no deployment or publish step. A failure stops candidate creation. A separate [hardware matrix check](devices.md#check-the-hardware-matrix) fails when mandatory device results are missing. Passing these checks does not qualify physical devices or independent terminal agents.

- **report.json** records build tools, counts and SHA-256 digests. Keep it alongside the artifacts. Compare hashes before using an archive. A digest stored beside a download does not authenticate its author.
- **runtime.cdx.json** and **development.cdx.json** contain CycloneDX bills of materials generated from the lockfile. The development list includes optional packages for other operating systems. The notices file collects installed dependency licenses and bundled notices. The two Rapier packages declare Apache-2.0 without shipping the text. The report includes that license text from the installed TypeScript distribution. Review third-party content, generated assets and optional system speech tools separately before redistribution.
- **lumenplay-0.2.0.tgz** contains the declared runtime and types, shared world module, package metadata, README and LICENSE. The core ceiling is 50 KiB for the sum of the separately gzipped index and world JavaScript modules. The check installs the package in an empty consumer, compiles a strict TypeScript program importing every entry point and runs the compiled program in Node.
- **lumenplay-cli-0.2.0.tgz** installs the [standalone authoring command](installed.md). The [packager](../release/author.mjs) selects tools from the rebuilt archive and bundles nine packages from the clean locked install. It includes development notices and the source lockfile digest used for asset caching. The release check installs with an empty npm cache, compares installed file hashes and runs the installed executable in a separate workspace. It checks the Orchard patch preview, capture and nested export, Prism replay, isolation, device fixture, Studio export, physics and both 3D adventure routes. Browsers and system speech executables are separate prerequisites.
- **LumenPlay-source.zip** contains the paths in [the source manifest](../release/source.json). Review this allowlist when adding files. The check scans included text for selected credential patterns, verifies extracted bytes, reinstalls dependencies, deletes the extracted dist directory and builds it from source through the test suite. Any skipped test fails this check. A second pack must match the original integrity hash.
- **audit.json** contains the dependency audit result. The check also rejects changes to the reviewed license set, unpinned direct packages, unexpected registry origins, missing integrity metadata, extra tarball files and declaration drift. Compare edits to the exported types and [API baseline](../release/api.json) before deliberately updating it. The declaration hashes flag changes for review. They cannot determine semantic compatibility or detect all behavioral regressions.

## Build the starter kit

Run `npm run release:kit` from a trusted checkout with the same prerequisites as release:check. This single command runs the full candidate checks, then uses the newly installed CLI in an empty workspace to build and verify all six [starter templates](projects.md). It also runs every [local tool probe](cli.md#check-the-host-before-authoring). This maintainer workflow needs the speech providers and the restricted Linux worker even though the default starter websites use captions. Treat a failed probe as a setup issue and check the named tool before retrying.

The [kit builder](../release/kit.mjs) uses the [starter catalog](../release/starters.json) for titles, genres and descriptions. The catalog must cover the CLI template IDs exactly once. Each handoff is reopened and rebuilt with its original base path. Each site must match its verified build manifest before and after the gallery is assembled. The [gallery check](../release/showcase.mjs) loads the finished ZIP contents from a loopback server at desktop and phone viewport sizes. It checks lazy loading, canvas or player readiness, one active game at a time, closing and focus restoration. It also moves the Prism player and starts a delivery in Glimmer Post.

The command writes two additional files into the same fresh candidate directory after all checks succeed.

- **LumenPlay-starter-kit.zip** includes the editable handoffs, six individual site ZIPs, gallery, offline CLI, runtime, source archive, browser reviews and operator instructions. Extract it privately. Use the SHA256SUMS file to check extracted files. The embedded report covers the input candidate, while the enclosing candidate report also covers both ZIPs.
- **LumenPlay-showcase.zip** contains only the static gallery with index.html at its root. Extract this version to a static host. For a local preview serve the extracted directory with `python3 -m http.server 4191 --bind 127.0.0.1`.

Compare individual website manifests to check game reproducibility. The kit includes host observations, request IDs and rendered screenshots, so the entire ZIP can vary across runs. The [independent terminal results](plan/evidence/handoff-devices.md#independent-terminal-results) cover a specific CLI package. The physical device matrix remains open.

## Upgrade or restore a project

Use a trusted checkout. Supported old projects use the reviewed 0.1.0 collect and Prism runtimes, including the earlier Prism without engine/player.js. The earlier 0.2.0 development collect template with the gold square can also be migrated to the illustrated starter. The 0.2.0 Prism starter with fixed WASD bindings can be upgraded to support custom movement keys. The old and new development builds report 0.2.0, so the runtime fingerprint determines eligibility. Adventure and Studio use separate recipe formats. Their source recipes remain the inputs for rebuilding. Back up the entire working directory independently if you need other files. Migration preserves the engine project inputs listed in the dry run. It excludes build outputs, private state, edit history, repository metadata and unrelated files. Modified executables or customized agent instructions require manual review.

Example with an existing sibling folder named Orchard. Choose fresh output names. Obtain the exact revision from a dry run. No command overwrites the source.

```sh
node cli/lumen.mjs upgrade --project Orchard --out Orchard-v2 --dry-run --json > plan.json
revision=$(node -p 'require("./plan.json").result.revision')
node cli/lumen.mjs upgrade --project Orchard --out Orchard-v2 --revision "$revision" --json
node cli/lumen.mjs validate --project Orchard-v2/project --json
node cli/lumen.mjs build --project Orchard-v2/project --base /play/ --out build --json
node cli/lumen.mjs verify --project Orchard-v2/project --build build --json
node cli/lumen.mjs restore --project Orchard-v2/backup --out restored --revision "$revision" --dry-run --json
node cli/lumen.mjs restore --project Orchard-v2/backup --out restored --revision "$revision" --json
```

The upgrade creates Orchard-v2 with project, backup and migration.json together. It keeps the authored document bytes and original seed. Verify follows the authored goal. Pass `--case collect-three` to enforce the three-pickup scenario. The migration accepts exact prior starter instructions, keeps their bytes in the backup and writes current CLI guidance in the new project. For Prism use `solve` to inspect the route. Restore creates Orchard-v2/restored alongside the backup. Use the original runtime tooling with the restored folder. A stale hash, modified runtime, link or existing destination stops the operation. Keep the recorded revision outside the backup and compare it before restoring.

See the [device measurement guide](devices.md) for cold and warm trials, raw timing reports and the evidence gate. The [independent terminal trial](handoff.md) has a separate read-only project check. Run `npm run release:agents -- gate trials` to [compare the paired terminal trials](handoff.md#compare-independent-trials) before reviewing operator logs.

## Check a returning player after an update

When a file can change under the same URL, serve it with `Cache-Control: no-cache` and a content-based `ETag`. Apply this to the HTML entry, scripts, styles, JSON and other mutable files. Configure the static host or CDN to revalidate these paths. A build manifest alone cannot invalidate a browser cache. Reserve long-lived immutable caching for versioned URLs whose bytes will never change. Keep older versioned files available while sessions can reference them.

Publish each complete build as a unit and keep the prior directory for rollback. Verify the old game, the updated game and the restored game in the same browser session without clearing the cache. Check what the player sees and whether requests for changed files receive new bytes. Test the actual host separately if it uses redirects, a service worker or a CDN.

The [release rehearsal](../release/cache.mjs) serves two manifest-checked Orchard exports at the same loopback URL under /play/. Only the goal and its manifest change. Each headless browser visits the original twice, the update twice and the rollback once. The displayed goal must follow 5, 5, 3, 3, 5. Each return must revalidate at least one unchanged resource with a conditional request and HTTP 304. The changed rules must return HTTP 200 on update and rollback. Inspect `cache.json` for both manifest hashes, browser versions and request results. The test only covers the local hosting policy.

## Rehearse an embedded deployment

```sh
node release/embed.mjs embed-site
python3 -m http.server 8082 --bind 127.0.0.1 --directory embed-site
```

Open http://127.0.0.1:8082/games/index.html and choose Mount games. The host mounts Orchard and Prism in separate iframes. Type in the host input, click the Prism canvas and use the up arrow. Enable audio with the Sound button. Move focus to Orchard and collect a pickup. Remove both games. Confirm typing still works, navigate away, return and repeat. To embed one of these games, host the corresponding static directory and point a titled iframe at its index.html. Give the frame room for the controls. These same-origin examples assume trusted game code.

The automated [embed test](../tests/embed.mjs) serves the static files over loopback, rejects off-origin requests and repeats mounting and removal 20 times. It also exercises the [device remount controls](devices.md#measure-repeated-mounts-on-a-device) at a 390 × 844 viewport and checks cancellation and each five-cycle checkpoint. Chromium records document, DOM, listener and heap samples after forced garbage collection. The regular suite uses Playwright Chromium and Firefox. Set LUMEN_WEBKIT=1 for Playwright WebKit, or use an absolute path to a trusted WebKit launcher. The candidate check requires all three and records embed.json. Playwright WebKit on Linux cannot certify Safari or a physical iPhone. Follow the [device protocol](plan/verification.md) for release measurements.

### Frame styling

The sample host leaves the game iframe square. In a Linux headless WebKit comparison, a 10 px corner radius on the iframe increased p95 frame time from 17 to 19 ms in four short paired runs. If your site needs a rounded card, put the decoration outside the playable area and avoid clipping the moving content. Measure the final page on target devices with its actual CSS. See [website measurements](devices.md).

## Rebuild a transfer with an updated player

Use `handoff inspect` or `handoff open` to reproduce a website exactly. Both reject a different build hash. When changing player or speech tools intentionally, `handoff rebuild` can produce a new website from the same editable sources. This is useful between 0.2.0 development builds. The original handoff must still match the current engine version, schema, template and source revision. Collect and Prism include runtime bytes in their revision. Use the starter upgrade procedure above if those runtime files changed.

Keep a trusted copy of the prior CLI, any speech tools and the original website. Obtain OLD from the recorded handoff digest including the sha256 prefix. Verify the old transfer with its original tools first. A digest from an unknown sender cannot authenticate the content. The current CLI checks the source revision but cannot certify the previous website.

From an empty working directory containing prior.json, preview with the new CLI. Add --speech on every handoff command for a narrated game.

```sh
lumen handoff rebuild --file prior.json --digest "$OLD" --out Updated --zip --dry-run --json > plan.json
```

Compare result.previous.manifestHash with result.build.manifestHash and review the base path, narration setting, source revision and document hashes. Use --play in the preview for an early browser check. Once reviewed, use the new transfer digest from result.digest as the target. The command refuses changed input or a different rebuild. Application always runs the template's browser verifier before creating Updated.

```sh
NEW=$(node -p "require('./plan.json').result.digest")
lumen handoff rebuild --file prior.json --digest "$OLD" --out Updated --zip --target "$NEW" --json
lumen handoff inspect --file Updated/handoff.json --digest "$NEW" --json
lumen inspect --project Updated/project --json
```

Updated contains the editable project, replacement handoff.json, migration.json with both digests and the exact original under backup/handoff.json. With --zip, serve only the extracted site.zip contents. Keep the backup and source files private. Review the game visually and listen to any audio before changing a deployed site. Recovery uses the original CLI and the original digest in a new directory.

```sh
"$OLD_LUMEN" handoff open --file Updated/backup/handoff.json --digest "$OLD" --out Restored --play --json
```
