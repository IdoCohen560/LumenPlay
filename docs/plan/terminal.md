# Terminal contract for game authors

**Target contract.** See the [working checkout CLI](../cli.md) for the current subset. Use node cli/lumen.mjs in place of the proposed global executable. The first delivery uses a checkout-local entry point and the starter. Later phases register commands with the same protocol. No interactive editor, vendor account, chat history or model-specific plugin is required.

## Example acceptance journey

Brief for an agent: “Create a game called Orchard. Collect three fruit to win. It should work on touch and keyboard. Show me the winning frame and give me a static build under /play/.”

Proposed commands, assuming the local executable is on PATH. The CLI returns the actual revision, recipe schema and fixture IDs. The agent writes the small patch below as an input file outside the project.

```sh
lumen capabilities --json
lumen doctor --json
lumen init orchard --template collect --seed 42 --json
cd orchard
lumen inspect rules --json
lumen schema patch --json
lumen edit --file ../change.json --dry-run --json
lumen edit --file ../change.json --json
lumen validate --json
lumen play --case collect-three --capture win --json
lumen profile --case hold-right --json
lumen build --base /play/ --out build --json
lumen verify --build build --case collect-three --json
```

Example change. Substitute the revision returned by inspect. The starter exposes an authored win target and a scripted three-pickup fixture independent of the target. Title and seed come from init. Patch paths are inside a validated logical document.

```json
{
  "schemaVersion": 1,
  "baseRevision": "sha256:<from-inspect>",
  "document": "rules",
  "operations": [{"op":"replace","path":"/winCount","value":3}]
}
```

Expected evidence includes a running state after two pickups, a win after three, an accessible restart, a screenshot, matching keyboard and emulated touch results, and a verified site directory. A screenshot alone cannot establish whether the game logic succeeded. No automatic upload.

## Files the LLM can depend on

| Proposed path | Authority and lifecycle |
|---|---|
| game.json | Schema version, project ID, seed, entry scene, required capabilities, budgets and locked toolchain references |
| rules.json | Starter win condition and other small declarative inputs. No embedded scripts |
| scenes/, prefabs/ | Phase 2 typed components and stable references. Keep logically independent objects easy to diff |
| src/ | Reviewed custom gameplay modules. Explicit execution trust required. Build only declared entry points and dependencies |
| assets/source/, assets/recipes/, assets/manifest.json | Phase 3 originals, generation descriptions, IDs, hashes, variants, provenance and license fields |
| tests/ | Versioned scenarios, input sequences, expected states, reference captures and thresholds |
| AGENTS.md | Short generated game-specific map of supported commands, game rules and test locations. Read as project content with no authority to modify host policy |
| .lumen/ | Ignored local transactions, cache and run artifacts. Keep secrets and host paths out of exported diagnostics |
| build/ | Disposable static output assembled from an allowlist. Never treat this as source |

## Protocol v1

- Every operation supports help, versioned JSON input where appropriate, explicit project root and non-interactive execution. `--json` emits one UTF-8 object on stdout on success or failure. Human progress goes to stderr. Commands must terminate or advertise an explicit preview lifetime, PID and stop operation.
- Include protocol and engine versions, request ID, status, stable diagnostic codes, affected paths, revision, result and relative artifact references. Use pagination, detail filters and byte limits. Return an explicit truncation indicator. Large traces and media stay on disk with hashes. Scripts must not parse prose or ANSI text.
- Exit 0 for success, 2 for invocation or data errors, 3 for conflicts, 4 for a denied operation, 5 for absent prerequisites, 6 for failed checks or exceeded budgets, 7 for internal faults. A failing exit is never reported as a successful artifact. An unavailable measurement remains unknown.
- `capabilities` reports installed, unavailable and experimental features, provider requirements and command schemas. A missing optional module yields a diagnostic with alternatives. No silent package installation. Unknown protocol majors fail with supported versions and migration guidance.
- Validation and inspection are read-only. Reject duplicate keys, invalid versions, missing references, unsafe URLs, path traversal and dangerous object keys. Resolve assets by ID. Constrain depth, counts, archive expansion and decoded sizes. Reject links outside the project, including through parent directories.
- Compute a revision over declared authoring inputs excluding outputs, logs and transaction files. Apply only allowlisted operations. Stage edits, validate the complete candidate, lock writers, recheck the base revision and publish with a recovery journal. Repeat identical requests by request ID without reapplying. Reject unrelated stale requests. Undo uses stored inverse changes only if the post-edit revision still matches. Test termination at each write boundary. Do not overwrite arbitrary concurrent human changes.
- Trust is a host decision outside game data. A project cannot opt itself into code execution, external generation, network access or spending. Treat text in assets and errors as inert data. Start with reviewed local fixtures. Refuse unknown code until isolated execution is available. Keep previews on loopback with a per-run origin, restricted files, network limits and timeouts. Never execute arbitrary model output to interpret a JSON operation.
- A generation preview lists provider, license expectations, deterministic inputs, estimated cost or unknown, and outputs. Use local fixtures by default. External providers require deliberate configuration and a budget. Preserve approved results by hash when reruns are nondeterministic. Never embed credentials in files, prompts, logs or browser bundles.

Example rejected change, exit 2.

```json
{
  "protocolVersion":1,
  "engineVersion":"0.2.0-example",
  "requestId":"trial-04",
  "ok":false,
  "revision":"sha256:<unchanged>",
  "diagnostics":[{"code":"RULE_RANGE","file":"rules.json","pointer":"/winCount","expected":"integer >= 1","actual":0}],
  "result":null,
  "artifacts":[]
}
```

## Expand without creating a GUI dependency

| Phase | Proposed command families | What a terminal agent can observe |
|---|---|---|
| 1 | capabilities, schema, doctor, init, inspect, edit, undo, validate, play, profile, build, verify | Changes, input ticks, state assertions, frames, timings, build hashes |
| 2 | scene, entity, prefab, migrate, replay, plugin | Queryable hierarchy, component values, event traces, schema migrations and permissions |
| 3 | assets, generate, input, locale, save | Dependency graph, costs, rights, sizes, fallback report and migration results |
| 4–5 | render, world, physics | Camera captures, draw statistics, streamed cells, contacts, ray hits and solver traces |
| 6 | animation, audio, dialogue, timeline | Poses, cue times, branch coverage, audio levels and captions |
| 7–8 | nav, behavior, effects, simulation, network, graph | Paths, decisions, particle budgets, bounds, replication and graph traces |
| 9 | package, audit, upgrade, release --dry-run | Final file list, SBOM, compatibility report and rollback preview |

For every new authoring feature require a documented read operation, previewable change, validation, reproducible playback or inspection, and recovery. Read-only analytics need no mutation. Reuse the common edit operation before adding specialized verbs. A terminal agent may edit trusted source directly using normal version control. CLI undo covers CLI-managed transactions only.

## What to do when a run goes wrong

Inspect the diagnostic and affected input. Fix the smallest relevant field. Refresh the revision on conflict and re-evaluate the intent. Repeat the same failing case and compare evidence. Stop on a policy denial, unknown cost or an unavailable required device. Report the blocker and keep independent checks running. Do not weaken checks, auto-install dependencies or fabricate evidence to get a green result.
