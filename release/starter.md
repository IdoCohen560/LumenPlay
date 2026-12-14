# LumenPlay starter kit

A local 0.2.0 development build for creating browser games with a terminal and your choice of coding assistant. The playable gallery includes all six starter templates. It works independently of the authoring tools.

[Gallery screenshot](gallery-1366.png) · [Phone layout](gallery-390.png) · [Release checks](report.json) · [Source archive](LumenPlay-source.zip)

## Play now

Extract the kit and run this command in the extracted directory with Python 3. Open [the gallery](http://127.0.0.1:4191/) and choose a game. Stop the local server with Ctrl+C. Host only the showcase folder when using the collection on a website. The 3D scene requires WebGL2. A static server must serve JavaScript modules with the correct MIME type.

```sh
python3 -m http.server 4191 --bind 127.0.0.1 --directory showcase
```

Each starter has a separate site.zip with its index page at the root. The example builds use the matching /games/ID/ URL path. To change the path, rebuild with --base. Keep the handoffs, tools and checks outside the web root.

When replacing files at the same URLs, configure the host to revalidate mutable files with `Cache-Control: no-cache` and content-based ETags. The [cache rehearsal](cache.json) checks a returning player's goal across an update and rollback. Test your host with a warm browser cache too.

| Starter | What to try | Editable source | Website |
|---|---|---|---|
| Orchard | Collect apples using keyboard or touch | [collect](starters/collect/handoff.json) | [ZIP](starters/collect/site.zip) |
| Prism | Solve a crystal puzzle or remap its controls | [prism](starters/prism/handoff.json) | [ZIP](starters/prism/site.zip) |
| Bellrise | Jump between platforms and ring the bells | [platform](starters/platform/handoff.json) | [ZIP](starters/platform/site.zip) |
| Glimmer Post | Pick a delivery route in a 3D forest | [adventure](starters/adventure/handoff.json) | [ZIP](starters/adventure/site.zip) |
| Sunset Crossing | Manage resources and choose a route | [turns](starters/turns/handoff.json) | [ZIP](starters/turns/site.zip) |
| Sunset Crossing scene | Play the animated story without the resource rules | [studio](starters/studio/handoff.json) | [ZIP](starters/studio/site.zip) |

## Create and verify

Use a trusted copy on Node 22.23 with npm 10. For Windows see [PowerShell setup](installed.md#windows-powershell). The following POSIX commands use a fresh directory and an offline npm install. Verify the outer ZIP digest separately. The included checksum list checks for damaged or missing files. The Chromium build for Playwright 1.59.1 and host libraries must already be available for browser checks. For installation and optional local speech see [the CLI guide](installed.md).

```sh
set -eu
sha256sum -c SHA256SUMS --quiet
npm install --prefix "$PWD/tools" --offline --ignore-scripts --no-audit --no-fund "$PWD/lumenplay-cli-0.2.0.tgz"
CLI="$PWD/tools/node_modules/.bin/lumen"
"$CLI" capabilities --protocol 1 --json
"$CLI" templates --json
"$CLI" doctor --probe chromium --json
"$CLI" init Orchard --template collect --seed 42 --json
"$CLI" inspect rules --project Orchard --json
"$CLI" build --project Orchard --base /play/ --json
"$CLI" verify --project Orchard --review screens --json
```

The exported game is in Orchard/build. Open Orchard/screens for the desktop and mobile images. Each export needs a new destination. To work from a handoff, run the next commands in the same shell with an unused output name.

```sh
DIGEST="sha256:$(sha256sum starters/prism/handoff.json | cut -d' ' -f1)"
"$CLI" handoff open --file starters/prism/handoff.json --digest "$DIGEST" --out Puzzle --json
"$CLI" solve --project Puzzle --json
"$CLI" build --project Puzzle --base /games/prism/ --json
"$CLI" verify --project Puzzle --review screens --json
```

## Use a terminal agent

Expose the installed lumen command and one fresh project workspace to the client. Keep private files and credentials out of that workspace. The following exercise starts in an empty folder after setup.

> Create Orchard with the collect template and seed 42. Use lumen capabilities, templates and doctor to check the workflow. Use JSON output throughout. Inspect the rules and preview a revision-checked patch setting the win target to three. Apply that patch and validate. Preview the build under /play/ with --dry-run. Use the approved revision and preview manifest hash to pin build and verify with --revision and --digest. Verify collect-three with a screenshot review. Report the final revision, manifest hash, keyboard and touch outcomes and image paths. Keep the work local. Do not install tools, access outside services or publish.

To regenerate this kit from source, extract LumenPlay-source.zip and see LumenPlay/docs/release.md for the release:kit procedure and its host prerequisites.

Read the generated AGENTS.md and inspect the project to continue. See the full documentation inside LumenPlay-source.zip under LumenPlay/docs. For custom JavaScript or TypeScript projects the separate lumenplay-0.2.0.tgz contains the runtime library.

## Evidence and limits

The reviews folder contains browser reports and screenshots for every starter. host-checks.json records local tool samples from the build host. Rerun the relevant probes on your machine. The showcase check covers opening and closing the six games and returning keyboard focus. The demo builds use captions without optional synthesized speech.

Nine independent Orchard creation and repair pairs passed using Codex, Claude Code and Antigravity on an earlier 0.2.0 build. See docs/plan/evidence/handoff-devices.md in the source archive for scope and versions. Physical device review remains open. Local scripted checks cannot establish compatibility with every device or model. Check LICENSE and THIRD-PARTY-NOTICES.txt before distribution.
