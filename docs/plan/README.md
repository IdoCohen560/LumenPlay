# LumenPlay development plan

**Revision 4 · 2026-12-12 · Engine baseline 0.1.0 · Development candidate 0.2.0**

The goal is an open-source browser game engine that a person can operate through a terminal with their choice of coding LLM. A fresh agent should be able to turn a brief into a game, identify a broken asset, inspect what a player sees and hears, repair it, measure performance and export a website. The resulting game runs independently of the authoring model. A visual editor is an optional client.

| If you want to… | Read |
|---|---|
| See every outstanding capability and how to verify it | [Gap register](gaps.md) |
| Understand the proposed commands, project files and LLM boundaries | [Terminal contract](terminal.md) |
| Start or resume engine development | [First implementation sequence](execution.md) |
| Check evidence, budgets and release criteria | [Verification plan](verification.md) |
| Understand the rationale and measured limitations of 0.1.0 | [Historical comparison and benchmark](baseline.md) |

**Current position.** The [CLI](../cli.md) supports collect, prism and adventure workflows plus standalone subsystem probes. See the [live register](gaps.md) and [work queue](execution.md) for implemented checks, [independent terminal results](evidence/handoff-devices.md#independent-terminal-results) and pending hardware checks.

## Architecture decisions

1. **One operation, multiple clients.** A typed project library validates inputs and returns a change set or diagnostic. The CLI calls it first. Later the editor calls the same operations. A provider-specific agent adapter can be useful only after the plain shell workflow works. Keep APIs discoverable through schemas and examples.
2. **Separate authoring and play.** Node owns files, importers, generation, migrations, builds and tests. Browser code receives validated runtime data and explicitly bundled game systems. No model SDK, editor, development server or generator secret ships in a game. Preserve the zero-dependency core and current direct imports. Keep optional adapters lazy and publish separately only when a real consumer needs that boundary.
3. **Data survives tools.** Prefer versioned JSON with stable IDs, explicit references and deterministic formatting. Authored data, trusted code, generated outputs and ephemeral test traces have separate homes. Hand-editing files and using source control remain supported. Custom gameplay lives in reviewed TypeScript or JavaScript modules, with an explicit trust boundary for execution.
4. **Measure before replacing.** Compare the current X sweep with adaptive-axis and grid candidates against an oracle. Compare optional Three.js loaders and Rapier with smaller fixture-specific alternatives for transfer size, startup, sustained cost, licensing, disposal and fallback behavior. Record a measured decision per adapter. The earlier library list is a candidate pool.
5. **Preserve the website.** Support independent mounting, host-driven clocks, subpath builds, multiple instances and disposal. Keep keyboard and touch focus scoped. No game-specific lore, third-party portfolio paths or client secrets belong in the engine.

## Delivery order

Phase numbers express ordering, not release dates. The rows in a phase are a scope commitment for that phase. Direct prerequisites in the register allow independent prototypes. Closing a phase requires its rows and earlier exits, unless a recorded scope decision revises the milestone. Every phase adds terminal discovery, authoring or configuration, inspection, a reproducible failure case and a game example for the capability it introduces.

| Phase | Outcome | Demonstration required to close |
|---|---|---|
| 1 · First terminal game | Deliver the CLI loop and diagnose performance | Two independent agent sessions create, change, repair, play, profile and export a tiny game. An invalid change leaves the original intact. Reproduce the collision and timing probes |
| 2 · Portable worlds | Stabilize data, simulation, extensions and trust boundaries | Rebuild that game from prefabs. Replay identical inputs, reload a changed component, unload all resources and reject an untrusted hook |
| 3 · Content and player settings | Generalize generation, imports, builds, input, UI and saves | A puzzle loads a generated atlas and localized menu, resumes a migrated save and plays offline after export. Change one asset and inspect the rebuild |
| 4 · Renderer choices | Deliver a complete 2D path and optional 3D and compute paths | Export a tile game with zero 3D code. Traverse a textured streamed landscape, lose graphics context and restore or show a supported fallback |
| 5 · Physical play | Add optional solvers and controllers | A platformer and a driving course replay collisions, triggers, ray queries and resets within declared tolerances |
| 6 · Character production | Connect animation, audio, narrative and cameras | Move a rigged character through a conversation, save on a branch and resume in a second locale. Seek through the cinematic and compare audio and pose traces |
| 7 · Worlds and agents | Deliver scalable environmental effects, physical extensions and NPC systems | Traverse streamed terrain with agents, particles, water and smoke. Demonstrate reduced quality and bounded simulation workloads |
| 8 · Collaboration and tooling | Optional multiplayer and visual clients | Two clients recover from simulated loss. Reproduce an editor-created scene and graphs entirely from a terminal |
| 9 · Public release | Demonstrate compatibility and repeatable distribution | Test clean installs, migration and rollback, device budgets and licensing. Produce a local release candidate with evidence. Publishing is a separate explicit decision |

## How scope stays honest

The first practical product is the phase 1 terminal loop. The later editor, networking, physics and effects packages are opt-in. A missing optional feature stays visible in the register even when an earlier runtime ships. A browser lacking compute support needs a documented quality fallback or a clear unsupported result. A predictive, scientifically validated fire model would require its own datasets, domain validation and release criteria outside this visual engine.

**Planning assumptions to revisit.** Start with Node 22, TypeScript and npm to match the checkout. Use `lumen` as a working command name pending distribution checks. Begin with local assets and synthetic test fixtures. Reassess schema complexity after the second game, dependency weight before adopting each backend, and the release boundary after every phase. No timeline or engine parity is promised.

## Change log

| Date | Decision | Why | Revisit when |
|---|---|---|---|
| 2026-12-12 | Move terminal control, safe edits, export and automated play into phase 1 | People should be able to build through any terminal LLM from the first milestone | An independent agent cannot finish the starter without undocumented help |
| 2026-12-12 | Keep renderer and physics choices optional | A small game should avoid large unused dependencies | The representative fixtures expose an unacceptable integration or performance cost |
| 2026-12-12 | REL01–03 prepare 0.2.0 locally and migrate into a sibling folder | [The earlier Prism runtime](evidence/candidate.md) lacks a module and differs from the reviewed scripts. An in-place update would make rollback harder. The old project remains usable with its original tools | Review approved hashes when a template changes or another historical version needs support |

For subsequent changes record date, affected IDs, evidence, alternatives, chosen direction, compatibility impact and the next review trigger. Keep superseded IDs as references. Never edit the historical baseline to imply a new result.
