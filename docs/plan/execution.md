# Engineering handoff and work queue

**State** Work spans phases 1 through 9. Consult [the register](gaps.md) and recent [navigation and networking](evidence/agents-network.md), [character](evidence/stage.md), [audio](evidence/audio.md) and [effects](evidence/effects.md) checks. [Independent Orchard trials](evidence/handoff-devices.md#independent-terminal-results) passed the two-family target. Device measurements remain open. [Isolated previews, scene edits, timeline replay and graph editors](evidence/studio.md) have local evidence. [Proposal review and local candidate checks](evidence/candidate.md) cover the current artifacts. The [handoff and device fixtures](evidence/handoff-devices.md) are available for evaluation. Next work requires installed browser and physical device evidence before final release review.

## Existing checkout

Use Node 22. Read [AGENTS.md](../../AGENTS.md), [the current API](../../README.md), the relevant subsystem context and only the required rows of the register. Check tracked and untracked changes. Preserve staged work. The default tests build TypeScript and exercise browser fixtures. On a fresh machine, follow the root README for dependency and browser setup.

```sh
git status --short
node --version
npm run build
npm test
npm pack --dry-run
```

Current commands may write generated distribution files. Capture baseline failures separately before changing code. The historical collision probe lives in [baseline.md](baseline.md). To locate an item without a model-specific tool, run `grep -F '| CLI01 |' docs/plan/gaps.md`. Match the first column for the owning row.

## Ordered work packets

Each packet should leave a reviewable increment. Directory names below are proposed. Keep CLI dependencies out of the browser export. Commit and publish only under the operator's repository policy.

| ID | First change and affected areas | Prove it before moving on |
|---|---|---|
| CLI01 | Add a Node-only entry in cli/, reusable command descriptors, protocol v1 and a local npm script. Implement only version, help, capabilities, schema and doctor. Test as subprocesses in tests/cli.* | Parse stdout for every outcome, simulate a missing browser, invalid flag and non-TTY, compare workspace hashes and ensure browser imports never resolve CLI code |
| SEC01 | Define root resolution, allowlists, trusted starter policy, resource bounds and redaction in shared CLI helpers. Review create.mjs and server.mjs boundaries | Fixtures with traversal, symlinks, hostile text, fake credentials and oversized input cause no execution, disclosure or external writes |
| CLI02 | Extract the starter copier from create.mjs. Preserve npm run create compatibility. Add manifest, rules and the seeded collection fixture under starter/ | Generate twice in new directories. Compare relative hashes, launch both and prove existing files survive an interrupted init |
| CLI03 | Define project and rules schemas, canonical revision inputs and scoped inspector. Return diagnostics without importing game code | Missing file, invalid win count, malformed JSON and stale schema report a bounded error at the correct location |
| CLI04 | Start with single-document replace operations and atomic undo. Extend to journaled multi-file operations before scene edits | Run two writers, a duplicate request, dry-run, forced termination and undo after a manual edit. Verify original or complete new state on recovery |
| CLI05 | Factor ephemeral serving and browser teardown from tests. Add an explicit tick driver, scenario runner, status assertions and artifacts. Keep test hooks out of production bundles | Play the seeded starter by keyboard and emulated touch. Force an exception and timeout. Check nonzero exit and zero lingering servers |
| PERF01 | Instrument loop boundaries in src/ and optional renderer counters. Add profile output to the scenario runner and retain raw distributions | Attribute synthetic stalls, record a 250 ms timing gap and report missing counters honestly. Compare overhead with instrumentation disabled |
| PERF02 | Build a brute-force collision oracle. Compare adaptive sweep and grid candidates against the current implementation in src/world.ts | Match all unique pairs, preserve input order, document callback ordering and run the [benchmark gate](verification.md) |
| PERF03 | Add observable dropped-time policy and quality hysteresis. Integrate the optional controller in Orbital | Verify CPU-bound, display-capped and GPU-responsive synthetic traces, tab restoration and stable quality recovery |
| CLI06 | Build an allowlisted static export from the starter using temporary staging and manifest hashes. Verify under a non-root base path | Run on a clean local origin with external network blocked. Include no authoring code, secrets, debug bridges or dependency directories |
| CLI07 | Ship concise generated instructions, fixtures and an independent agent evaluation. Record any undocumented steps as defects | Complete the two-session trial in [verification.md](verification.md), including repair, without source-tree knowledge or a GUI |

**First change boundary.** CLI01 must discover the actual runtime and report planned features as unavailable. It must never advertise a successful play or build command before implementation. Keep the current game generator, rendering and target package API unchanged in that first increment. A successful CLI01 leaves a second agent able to enumerate implemented commands and explain a setup failure.

## Repeat for later packets

For each row, start with its acceptance probe and a failing fixture. Record the data contract, changed paths, consumer example, negative case, compatibility impact and performance budget before coding. Split a large row into child IDs when it spans unrelated changes. Keep the parent open until all children and their integration probe pass. Reuse the first terminal journey as a regression on each phase. If a prerequisite is missing, record the blocker and take the next independent row in the current phase.

### Prompt for a future coding agent

> Work on exactly one eligible LumenPlay gap, starting with CLI01 if it remains open. Read AGENTS.md and docs/plan/README.md. Identify direct prerequisites, current changes and the row's acceptance probe. Add a failing regression, implement the smallest complete change, run targeted and integration checks, inspect package contents and update the register with evidence. Preserve unrelated work. Report changed files, actual results, remaining risks and the next eligible ID. Do not publish or contact external providers.

### Durable record for each change

Store a concise note in the repository under docs/plan/evidence with a stable ID and revision when implementation begins. Keep binaries and raw logs as linked artifacts with hashes and retention information. Never record credentials or private prompts.

```text
ID and state transition
Owner, date, engine revision and dependency versions
Inputs, seed, trust policy and fixture paths
Decision, rejected option and compatibility consequences
Commands, exit codes and observed assertions
Device profile, measurements and artifact references
Skipped checks, remaining risk and rollback procedure
Next eligible IDs and reason
```

Update the state cell and link the note from that row. Record changes to direction in the roadmap change log, including failing evidence and review trigger. Reopen verified items if a regression invalidates their evidence.
