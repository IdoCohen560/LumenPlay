# Navigation and NPC decisions

Run `npm run build` first. The [example](../recipes/nav.json) describes a patrol on an integer map over 32 ticks. The inspector replays the same graph in the browser.

```sh
node cli/lumen.mjs schema nav --json
node cli/lumen.mjs nav --file recipes/nav.json --dry-run --json
node cli/lumen.mjs nav --file recipes/nav.json --out route --json
python3 -m http.server 8765 --bind 127.0.0.1 --directory route
```

Open [the route inspector](http://127.0.0.1:8765/). Compare tick 0 when the agent hears a sound, tick 2 when a gate changes and tick 4 when pursuit interrupts investigation. The CLI reports the decision path, selected action, interrupted action, sensed facts, position change, goal, search status, operations and cancellation at each tick. Compare digests for repeat runs of the same recipe.

## Bake and query a map

Use `.` for open floor, `#` for walls and `+` for cells that moving obstacles can occupy. For a moving platform or cart mark its entire route with plus signs. Pass the complete current list of blocked cells on each change. Do not close a gate on an actor. Coordinates are integer column and row, starting at zero. Use this for a planar map or for the ground plane of a 3D scene. Bake clearance into the map for the actor radius.

```js
import { navigation } from "lumenplay/navigation";
const mesh = navigation(["..+..", "..#..", "..+.."]);
mesh.obstacles([[2, 0]]);
const route = mesh.search([0, 1], [4, 1], abortController.signal);
function update() {
  const { status, work } = route.step(16);
  if (status === "found") return route.path();
  if (status === "pending") return;
  return status;
}
```

Adjacent equal floor spans merge into convex rectangular regions. Each dynamic cell stays independent. Portals connect shared edges. Breadth-first search minimizes region hops. This can produce longer walks than a shortest-distance search. Portal waypoints permit direct movement within a rectangle. Use `waypoint(index)` to read the route incrementally from the first crossing through the destination. The full `path()` includes the start and removes adjacent duplicates.

Search and reverse path construction share the work limit. A blocked endpoint or exhausted search returns unreachable. Calling cancel, aborting the signal or changing obstacles invalidates stale results. Restart from the current position. Separate maps are required for overlapping floors. The runtime supports up to 256 × 256 cells. The CLI limits maps to 64 × 64.

## Make decisions

The optional `lumenplay/behavior` entry exposes `observer(config)` and a generic `behavior(tree, conditions, actions)`. Use the latter with a set of named facts and `decide(facts, budget)`. A select node tries alternatives in order. A sequence requires each preceding condition to succeed. A when node tests a fact. The first selected action ends the decision and returns its name to the host. Stop the interrupted action before starting a replacement. Each tick reevaluates higher priorities. A budget overrun returns limited with no action. The CLI rejects such traces.

The observer computes omnidirectional grid sight with occlusion, first audible sound in input order and a finite memory of the last stimulus. Sight takes priority. Hearing uses radius without wall attenuation. The example walks one cell per tick. Decision and search budgets are independent. Sensing and map updates have their own input bounds. The graph cannot execute scripts. Cycles, shared subtrees, disconnected nodes and unknown operations fail validation. See [verification](plan/evidence/agents-network.md).

## Debug and edit the behavior tree

Open the exported route inspector. Numbers next to nodes show evaluation order for the displayed tick. Ticks and crosses mark the result of visited conditions. A highlighted action marks the result. Select a node and use **Next visit** to skip ticks where that node is inactive.

Select pursue and jump to tick four. Change its action to wait, then choose Apply. The inspector reruns the complete input from the beginning so that memory, cancellations and interruptions reflect the new decisions. An invalid replay leaves the previous accepted scenario in place. Save JSON downloads the last accepted scenario. Reset restores the original. To replay a download, run `node cli/lumen.mjs nav --file /path/to/nav.json --dry-run --json`.

The visual editor changes branch operators, named conditions and actions. Change topology by editing the JSON child lists. Each node must be reachable exactly once from the root. The runtime rejects unknown operations, cycles and excessive depth. The CLI rejects a tick exceeding the scenario's node budget with `DECISION_LIMIT`.
