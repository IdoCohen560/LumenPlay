# LumenPlay 0.1.0 capability review
12 December 2026 · Source audit, official documentation and local microbenchmarks

## What is missing for general-purpose browser games?

LumenPlay supplies useful runtime primitives. A developer still writes the connections between content, game objects, rendering, animation, audio and persistence for every game. Prioritize a repeatable path from imported content to a measured, deployable game.

Scope covers the shipped [browser API](../../src/index.ts), [world API](../../src/world.ts), [generator](../../create.mjs), [content script](../../assets.py) and both demos. A dependency used by an example counts as available through integration. It counts as engine functionality only if a consumer can use it through a supported engine workflow. References include built-in features, optional packages and editor tools. They do not imply identical browser support. Unity documents [web-specific constraints](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-technical-overview.html). PlayCanvas provides a useful browser comparison.

## Capability inventory

The final column is a proposed development test for each area. It describes work still to do.

| Area | LumenPlay today | Reference capability | What a developer should be able to do |
|---|---|---|---|
| Profiling | FPS-based scale, short frame sample | [Unity Profiler](https://docs.unity3d.com/6000.0/Documentation/Manual/Profiler.html), [Unreal profiling](https://dev.epicgames.com/documentation/en-us/unreal-engine/introduction-to-performance-profiling-and-configuration-in-unreal-engine), [PlayCanvas Inspector](https://developer.playcanvas.com/user-manual/optimization/) | Attribute a hitch to update, asset decode, rendering or GPU time where available. Export a trace. |
| Content production | One Python script generates a sheet, WAVs and speech for Night Relay | [PlayCanvas asset registry](https://developer.playcanvas.com/user-manual/assets/), [Unreal packaging](https://dev.epicgames.com/documentation/en-us/unreal-engine/packaging-your-project) | Import source assets, validate references, build compressed variants and report sizes and attribution. Keep generators replaceable. |
| Loading and memory | Whole-file requests, batch decode, cache with clear | [Unity Addressables](https://docs.unity3d.com/Packages/com.unity.addressables@2.7/manual/index.html), [Unity Web memory](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-memory.html) | Start before optional content downloads. Cancel a level load, share dependencies and release unused resources under a budget. |
| World model | Scene callbacks and hand-written state | [Unity Prefabs](https://docs.unity3d.com/6000.0/Documentation/Manual/Prefabs.html), [Unreal gameplay framework](https://dev.epicgames.com/documentation/en-us/unreal-engine/gameplay-framework-in-unreal-engine) | Save a hierarchy with stable IDs, transforms, components and nested reusable templates. Instantiate, override and reload it. |
| Editor | Edit JS and reload | [PlayCanvas Editor](https://developer.playcanvas.com/user-manual/editor/), [Blueprints](https://dev.epicgames.com/documentation/en-us/unreal-engine/blueprints-visual-scripting-in-unreal-engine) | Inspect and move entities, undo changes and preview play. Visual scripting can follow a stable data format. |
| 2D | Horizontal sheets, Canvas drawing, hand-built backgrounds | [Unity manual](https://docs.unity3d.com/6000.0/Documentation/Manual/UnityManual.html) | Import a tile map and atlas, scroll a camera, cull invisible tiles and draw layered sprites. |
| 3D | Orbital directly creates Three.js meshes and cameras | [Unity LOD](https://docs.unity3d.com/6000.0/Documentation/Manual/class-LODGroup.html), [Three.js glTF loader](https://threejs.org/docs/pages/GLTFLoader.html) | Load a textured GLB with a supported material profile, compressed textures, instancing and quality tiers. |
| Large worlds | One active scene, manual replacement | [Unreal World Partition](https://dev.epicgames.com/documentation/en-us/unreal-engine/world-partition-in-unreal-engine) | Stream nearby cells, evict distant assets and test repeat visits for growth. |
| Physics | Rectangle overlap and X-axis sweep | [Unity physics](https://docs.unity3d.com/6000.0/Documentation/Manual/PhysicsSection.html), [Chaos](https://dev.epicgames.com/documentation/en-us/unreal-engine/physics-in-unreal-engine) | Raycast, resolve contacts, trigger events and run a character controller through optional 2D and 3D adapters. |
| Animation | Single numeric tracks and frame indices | [Unity animation](https://docs.unity3d.com/6000.0/Documentation/Manual/AnimationOverview.html), [Animation Blueprints](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-blueprints-in-unreal-engine) | Import a skeleton, blend idle into run, crossfade on interrupts and emit a footstep event at the right pose. |
| Cinematics | Manual sequencing | [Sequencer](https://dev.epicgames.com/documentation/en-us/unreal-engine/cinematics-and-movie-making-in-unreal-engine) | Scrub camera, subtitles, animation and sound together. Seek and skip without duplicate events. |
| Sound | Three channel groups, mute and gain, decoded buffers | [Unity mixer](https://docs.unity3d.com/6000.0/Documentation/Manual/AudioMixer.html), [MetaSounds](https://dev.epicgames.com/documentation/en-us/unreal-engine/metasounds-in-unreal-engine) | Stream long tracks, spatialize sound, duck music for speech and prioritize nearby voices. |
| Dialogue | Linear text with optional WAV, manual advance | [Unity Localization](https://docs.unity3d.com/Packages/com.unity.localization@1.5/manual/index.html), [Sequencer](https://dev.epicgames.com/documentation/en-us/unreal-engine/cinematics-and-movie-making-in-unreal-engine) | Choose a branch, change locale, select a translated voice, fall back to captions and save progress. Branching is a proposed project feature. |
| Controls and UI | Canvas keyboard and primary pointer, example DOM menus | [Unity actions](https://docs.unity3d.com/Packages/com.unity.inputsystem@1.11/manual/Actions.html), [Unity UI overview](https://docs.unity3d.com/6000.0/Documentation/Manual/UnityManual.html) | Remap actions, use gamepads and simultaneous touches, navigate menus by keyboard and persist accessibility settings. |
| AI and navigation | Game-specific code | [Unreal AI](https://dev.epicgames.com/documentation/en-us/unreal-engine/artificial-intelligence-in-unreal-engine) | Route agents around obstacles and inspect states or behavior trees. |
| Effects | Hand-coded visuals, Three.js points | [Niagara](https://dev.epicgames.com/documentation/en-us/unreal-engine/overview-of-niagara-effects-for-unreal-engine) | Author emitters, curves and reusable effects with reduced-cost alternatives. An effect alone cannot establish a predictive fire model. |
| Persistence | No save API | [Unreal saving](https://dev.epicgames.com/documentation/en-us/unreal-engine/saving-and-loading-your-game-in-unreal-engine) | Store versioned saves, migrate older records and recover from interrupted writes or storage limits. |
| Multiplayer | No transport or synchronization | [Unreal replication](https://dev.epicgames.com/documentation/en-us/unreal-engine/networking-and-multiplayer-in-unreal-engine) | Test authoritative state, interpolation, reconnection and latency in a separate multiplayer package. |
| Shipping | Starter file copier, local demo server, ESM package | [Unreal packaging](https://dev.epicgames.com/documentation/en-us/unreal-engine/packaging-your-project), [Unity web builds](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-building.html) | Build a static game under a URL subpath, report transfer size, and verify an upgrade cannot mix incompatible assets. |

## Measurements that change priorities

Run the snippet at the end from the repository root with the existing compiled engine. Node 22.23.4, Linux x64. Two runs, 15 calls per layout per run. Values are the range of run medians. Data generation is excluded. These are CPU microbenchmarks, not device frame rates.

| Non-overlapping unit boxes | Shared X, distinct Y | Distinct X and Y |
|---|---:|---:|
| 1,000 | 0.89–0.90 ms | 0.026–0.029 ms |
| 5,000 | 28.5–31.1 ms | 0.047–0.048 ms |
| 10,000 | 111.8–126.2 ms | 0.134–0.147 ms |

- **Collision candidates.** [world.ts](../../src/world.ts#L87) always sweeps X. The 5,000-box column forces 12,497,500 candidate checks without a single hit. Test adaptive axis selection and a spatial grid against a brute-force correctness oracle. Include dense overlap, moving objects and large bodies before choosing.
- **Quality control.** Feeding [performanceBudget](../../src/world.ts#L103) ten seconds of steady 50 Hz intervals at a 60 Hz target reduced the resolution multiplier to 0.5. It stayed at 1 at 55 Hz. This synthetic input cannot tell us how a GPU responds. Detect when lowering resolution fails to help, then restore clarity and flag CPU work or a display cap.
- **Time loss.** A 250 ms elapsed input to the default [clock](../../src/index.ts#L1) advanced 83.3 ms. The five-step cap limits runaway catch-up. Expose dropped time and separate gameplay time from audio and network clocks.
- **Coverage.** [Night Relay tests](../../tests/game.mjs#L55) log 120 frame intervals without a performance threshold. They inspect audio start calls and state. [Orbital tests](../../tests/world.mjs) use software WebGL. Neither establishes sustained device performance, audible mix quality or physical mobile behavior.

## Suggested build order

1. **Make slowdowns reproducible.** Add benchmark scenes for crowds, animated characters, streamed environments and dialogue. Record cold start, bytes, p50/p95/p99 frame intervals, long frames, update cost, draw calls, dropped time and memory where observable. Use fixed device profiles and separate 30 and 60 Hz targets. Include real iOS Safari and Android Chrome. Compare a five-minute run with the first minute.
2. **Define portable data.** Specify versioned scene, prefab and asset schemas with stable IDs. Keep renderer handles outside serialized state. Validate references, byte and decoded-size budgets, paths and content types before activation. Keep executable scripts out of imported data. Test malformed files, cancellation and repeated scene swaps.
3. **Prove the interfaces with three games.** A tile-based puzzle validates UI, localization and saves. A character level validates physics, animation and spatial sound. A streamed landscape validates memory, LOD and effects. Use a common build command and test deployment under a subdirectory. Keep a 2D game free of 3D dependencies.
4. **Build authoring tools on the proven formats.** Start with a runtime inspector, hierarchy, asset browser and edit/save/reload. Add a timeline, navigation tools and optional network modules based on measured demand.

Keep timing, lifecycle, scene data, resource contracts and diagnostics in core. Evaluate [Three.js GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html) and [AnimationMixer](https://threejs.org/docs/pages/AnimationMixer.html) behind an optional renderer package and [Rapier](https://rapier.rs/docs/user_guides/javascript/getting_started_js/) as a physics candidate. Benchmark transfer, startup, memory and disposal before adopting them. WebGPU, a bespoke renderer and visual scripting can wait until a representative game shows a need.

**Confidence** is high on shipped capabilities and the measured behaviors. Priorities are engineering recommendations. Device results, team effort and production scalability remain unverified. The audit used direct vendor documentation because the search connector rejected authentication. No engine files were changed.

## Reproduce the historical probe

```sh
node --input-type=module <<'JS'
import {clock,performanceBudget,collisions} from './dist/index.js'
console.log(process.version,process.platform,process.arch)
let sim=0
clock(t=>sim+=t)(.25)
console.log("250ms stall, simulated seconds",sim)
for(const hz of [30,50,55,60]){
  const b=performanceBudget()
  for(let i=0;i<10*hz;i++)b.sample(1/hz)
  console.log('input Hz',hz,'resolution scale',b.scale)
}
for(const n of [1000,5000,10000]) for(const column of [true,false]){
  const items=Array.from({length:n},(_,i)=>({x:column?0:i*2,y:2*i,w:1,h:1}))
  const run=collisions(),times=[]
  for(let k=0;k<15;k++){
    const t=performance.now()
    run(items,()=>{})
    times.push(performance.now()-t)
  }
  console.log(n,column?'column':'diagonal','median ms',times.sort((a,b)=>a-b)[7])
}
JS
```
