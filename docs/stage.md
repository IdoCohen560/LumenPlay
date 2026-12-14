# Motion clips, physics and cinematic playback

Use Node 22 and run `npm run build` in the checkout. Begin with the [stage recipe](../recipes/stage.json) and the original [stride fixture](../recipes/stride.bvh). The stage is a diagnostic scene with a robot, an inclined walkway and a cloth cape.

```sh
node cli/lumen.mjs schema stage --json
node cli/lumen.mjs stage --file recipes/stage.json --dry-run --json
node cli/lumen.mjs stage --file recipes/stage.json --bvh recipes/stride.bvh --units cm --dry-run --json
node cli/lumen.mjs stage --file recipes/stage.json --out rehearsal --speech --json
python3 -m http.server 8765 --bind 127.0.0.1 --directory rehearsal
```

Open [the inspector](http://127.0.0.1:8765/). Drag the time slider before playing. Play starts the audio clock and loads speech. Skip line jumps to the end of the current line, or to the end of the sequence between lines. Try Ragdoll, Recover and Reduced physics. Scrubbing returns to animation. The site includes the licensed runtime modules, a local copy of Three.js, the resolved scene in stage.json and a reusable retargeted clip in clip.json.

## Inspect a change from the CLI

- Change the slope, joint map or camera in a copy of the recipe. Preview the copy. Compare the height ratio, missing bindings, contact count, worst planted endpoint error and timestamped trace. Dry runs do not generate speech. Use a fresh directory for export.
- The inspector uses Y up and X uphill. Its procedural gait is designed for forward motion on a ramp. It adds the terrain height to the hips, swings each foot over half a stride and holds it fixed during stance. It drives head, arm_l and arm_r from the clip. Other joint rotations remain available in the exported clip. Arbitrary sidesteps, jumps or different proportions need a corresponding gait and contact model.
- Capture rotations and rest rotations are local quaternions in XYZW order. Each binding maps a named source to a unique target. Its basis rotates the source motion delta into target joint coordinates. Unmatched targets keep their rest rotations. Check the missing array before accepting a transfer. Root translation is relative to frame zero and scales by target height divided by source height.
- For BVH, pass both `--bvh` and `--units` with m, cm or mm. The file replaces capture data. Keep the source and target definitions and bindings in the recipe. Specify your rights to the clip and text in license. The parser reads one Y-up hierarchy with three root position channels followed by three rotation channels, three rotation channels per joint, and optional End Site blocks. XYZ permutations are supported. Names are lowercased and must match the recipe identifier format. Hierarchy offsets are parsed and the target rig supplies limb lengths. This path imports motion only. It does not reconstruct meshes or infer rest orientations.
- Bounds include 2 MiB for BVH input, 64 joints, 2,048 frames, 16,384 joint samples, 120 seconds of playback and 64 trace probes. The bundled motion is authored test data. Capture from physical tracking hardware remains untested.

## Runtime integration

```js
import { retarget, reach } from "lumenplay/rig";
const clip = retarget(source, target, capture, bindings);
const delta = clip.delta(previousSeconds, seconds);
const rotations = clip.pose(seconds);
const knee = reach(hip, ankleTarget, polePoint, thighLength, shinLength);
```

Send the root delta through your movement controller once. Apply the named rotations as local joint poses. Use the controller's actual world position to solve IK. The solver returns middle, end and residual error even for unreachable targets. Pose and translation loop by default. Pass false as the second argument for a clamped final frame. The optional `walker` helper in `lumenplay/stage` demonstrates complete pose sampling.

```js
import { timeline, transport } from "lumenplay/cinema";
const frame = timeline(sequence).sample(0.75);
const player = transport(audioContext, sequence, decodedBuffers);
player.play();
const { camera, light, pose, face, subtitle, events } = player.read();
```

Use an AudioContext supplied by the host. Populate decodedBuffers as a Map of audio IDs to AudioBuffers. Read once per rendered frame. Shots use seconds and linear interpolation. A cut holds the previous shot until the new key. The inspector treats camera coordinates as offsets from the hips. Pose controls the wave gesture. Markers fire once per run. Seeking suppresses crossed markers, stops old audio nodes and schedules active lines from the appropriate sample offset if playing. Pause, seek, play, skip, restart and dispose are available. Restart resets marker history.

Each line has a start time, duration, unique audio ID, subtitle and ordered phone cues relative to the line start. Map face to jaw opening, lip rounding and smile weights. Cues blend over 32 ms and the final pose closes over 40 ms. `--speech` invokes local English Flite as described in [generation](generation.md). Omit it for captions alone. Cue times are authored manually. Check alignment again after changing text or voices. Line durations can trim speech or leave a silent tail.

## Cloth and ragdoll

Use `constraints(rest, edges, pins, radius)` from `lumenplay/constraints`. Points are XYZ triples. Edges contain pairs of point indices. Call `release(animatedPose, velocity)` to start simulation, then `tick(animatedPose, distance, cutoff, heightAtXZ)` at 60 Hz. Read points to update bones or vertices. Pinned points follow the input pose. Call `recover(ticks)` to blend back. At the cutoff, tick resets to animation and returns zero solver work. A nearby object needs another release to resume simulation. The `cloth` helper creates a rectangular grid with two anchored corners and diagonal constraints.

This lightweight solver uses eight distance-constraint iterations and a height surface. It has no angular limits, self-collision or two-way rigid-body coupling. Use the [physics adapters](physics.md) for rigid contacts. See [motion checks](plan/evidence/stage.md) for measured behavior.
