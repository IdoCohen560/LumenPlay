# Simulation systems

The optional `lumenplay/systems` module is independent of the renderer and DOM. Use it with the fixed-step clock or a host update loop. Run `node --test tests/systems.mjs` after building for executable examples.

## Lifecycle and event ownership

```js
import { session, pool } from 'lumenplay/systems'
const game = session('menu', {menu:['play'], play:['retry'], retry:['play']})
const stars = pool(() => ({age:0}), 1000, star => { star.age = 0 })
const id = stars.acquire()
game.listen('transition', () => { stars.get(id).age = 0 }, stars.signal(id))
game.system(10, dt => {
  const star = stars.get(id)
  if (star) star.age += dt
})
game.enter('play')
game.tick(1/60)
stars.release(id)
stars.destroy()
game.destroy()
```

Systems execute in ascending order. Equal priorities keep registration order. Subscriptions and systems return removal functions. Nested events wait for the current listeners to finish. Invalid transitions throw. Pool handles only name a single lease. Serialize stable game IDs for persistence. Use reset to clear pooled data, and dispose to release permanent resources. Detach subscriptions before disposing external objects.

## Jobs

Pass a host-owned worker factory to jobs. Send one structured-cloneable request to the worker and respond with one message. Each active job has a dedicated worker and the queue defaults to two concurrent jobs and a maximum of 64 outstanding requests. The local fallback runs when workers are unavailable. A local computation must yield and check its abort signal for cooperative cancellation. The caller must handle rejected promises.

```js
import { jobs, session } from 'lumenplay/systems'
const scene = session('playing', {playing:[]})
const paths = jobs(({a,b}) => a+b, {
  worker: () => new Worker(new URL('./sum.js', import.meta.url))
})
const result = await paths.run({a:2,b:3}, scene.signal)
scene.destroy()
paths.destroy()
```

The matching sum.js contains `onmessage = ({data}) => postMessage(data.a + data.b)`. Never let an untrusted project specify a worker URL. This is a task scheduler, not a code sandbox.

## Adapter trust and replay

Register reviewed factories with `adapters({display: () => cleanup})`. Each factory runs on mount and returns its cleanup function. Call inspect with a JSON record containing exactly id, api (1) and a list of capability names. Mount only resolves IDs in the host registry. A manifest cannot supply executable hooks. Unload using the function returned from mount.

Pass a list of zero-based tick and action records to replay. Call step once per fixed update. Apply the provided actions and return a finite JSON snapshot of the simulation state. Keep wall time, GPU handles and render rate out of it. Compare the resulting arrays using firstDivergence. Checksums are lightweight regression diagnostics. They do not provide authentication or a proof of deterministic execution across machines.
