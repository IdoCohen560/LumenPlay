# Optional rigid-body physics

The simulation CLI runs bounded JSON scenes with the local Rapier compatibility package. Start with the [orb and trigger fixture](../recipes/physics.json).

```sh
node cli/lumen.mjs schema physics --json
node cli/lumen.mjs simulate --file recipes/physics.json --json
```

Set gravity to two or three components to select the solver. Use meters, seconds and a consistent Y-up frame. Commands execute in input order before each numbered step. The result contains sampled poses, up to 64 contact changes, the full contact count, final ray queries and a SHA-256 digest of the reported trace. A matching digest checks those observations only. Compare samples numerically across platforms. The CLI allows up to 64 bodies, 3,600 ticks, eight watched bodies and 16 ordered sample ticks. The product of tick count and squared body count is limited to 1,500,000. Use smaller cases when iterating with an agent.

Bodies use full box dimensions, a single ball radius or a capsule half-height and radius. In the CLI a rotation is an array containing one angle in radians for 2D or a unit quaternion in XYZW order for 3D. A zero joint length requests a fixed connection. Positive lengths request a rope. A sensor reports overlap changes without pushing the other body. The upper 16 bits of groups specify membership and the lower 16 specify accepted groups.

## Browser use

Install just the provider your game needs. The engine adapter accepts a host-initialized module. Tests pin @dimforge/rapier2d-compat and @dimforge/rapier3d-compat at 0.19.3 as development dependencies. Neither provider ships in the runtime tarball. Use a bundler or an import map for the bare module names below.

```js
import R from '@dimforge/rapier2d-compat'
import {physics} from 'lumenplay/physics'

await R.init()
const sim = physics(R, {gravity: [0, -9.81], hz: 60})
sim.add({id: 'floor', kind: 'fixed', position: [0, -0.5], shape: {box: [12, 1]}})
sim.add({id: 'orb', kind: 'dynamic', position: [0, 3], shape: {ball: 0.25},
  bounce: 0.5, continuous: true})
for (let i = 0; i < 180; i++) sim.step()
console.log(sim.state('orb'), sim.ray([2, 3], [0, -1], 5))
sim.destroy()
```

A game loop should call step once per fixed tick. The return value contains contact changes with body IDs, started and sensor fields. Read poses after stepping. Queries use the last completed physics step. A ray normalizes its direction and reports distance. A sweep moves a ball along a displacement and reports the fraction traveled. Queries ignore sensors by default. The optional filter accepts groups, ignore and sensors. The runtime uses a number for a 2D rotation.

Use trusted local modules only. The browser fixture restricts scripts to the same origin with the additional wasm-unsafe-eval permission for WebAssembly compilation. Do not add general JavaScript eval permission. Review provider license notices when bundling. The pinned compatibility wrappers currently emit a deprecation warning on initialization. CLI JSON is on stdout and the warning is on stderr.

## Character, vehicle and prop controls

- Add a position-based kinematic body and call sim.character(id). Each tick, call walk with a desired displacement, including a small downward component when staying grounded. The result contains movement, grounded and a supporting body ID when available. Set stepHeight, minWidth, slope in radians, snap and offset at creation. Call sim.move on moving platforms before walk. The carry correction covers translating flat supports. Rotating supports need additional handling.
- Character geometry matters. At 60 Hz the test climbed a 0.2 m step with a 0.6 by 1.6 by 0.6 m box and with a capsule of half-height 0.42 m and radius 0.38 m. A narrower capsule of radius 0.30 m stalled at that edge. Test each authored rig and obstacle.
- Add a dynamic box chassis in 3D and call sim.vehicle(id). Tune track, wheelbase, radius, suspension, power and braking to its mass. Use drive with throttle and steer in the range −1 through 1 and brake in the range 0 through 1. Inputs persist. Read wheels after each step. The controller uses ray contacts, Y up, Z forward and the contacted surface's friction. Reset the chassis through sim.reset to clear velocity, wheel state and input.
- Import breakable from the same module. Pass the simulation, an unrotated fixed anchor ID, an array of unrotated dynamic piece specs at rest, and options such as `{threshold: 4, debrisLimit: 3}`. The host supplies an impact value to fracture. At threshold, fixed joints release and excess pieces are removed. Call rebuild to restore the original assembly. Keep the anchor stationary and reserve all piece IDs until destroy. Geometry is authored in advance.

Destroy controllers and props when leaving a level. Destroy the world to release the underlying WebAssembly objects. Replay tolerances, driver versions and browser coverage are in the [test record](plan/evidence/tiles-physics.md).
