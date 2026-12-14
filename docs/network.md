# Local multiplayer and replay

The optional `lumenplay/network` runtime handles validated inputs, snapshots, client prediction and interpolation. The Node WebSocket host is a development fixture in the checkout. Its loopback address, in-memory invites and local origin checks are intended for local tests. Internet deployment needs its own authenticated service and transport policy.

## Simulate delivery

```sh
npm run build
node cli/lumen.mjs schema network --json
node cli/lumen.mjs network --file recipes/network.json --dry-run --json
node cli/lumen.mjs network --file recipes/network.json --out run1 --json
node --test tests/network.mjs
```

The CLI exercises two replicas of the [arena movement fixture](../recipes/network.json) in memory. Each command block supplies one axial unit input or rest per player for a number of ticks. Choose 0–6 ticks each for minimum delay and additional random jitter, and 0–65 percent loss. The trace covers at most 600 commanded ticks. Every 24th tick bypasses simulated loss to keep outstanding predictions bounded. A final neutral command and 64 settling ticks use reliable delivery. The runtime rejects new prediction above 64 pending commands. The simulation checks convergence before verifying both replicas against the final server checkpoint.

The output includes the original recipe, accepted inputs per tick, snapshots and samples every 12 ticks, and a summary with the final digest. The CLI independently replays accepted commands through a fresh authority. Check maxError for the largest distance between a client's live prediction and server state. MaxCorrection bounds movement of the presentation point toward the prediction to 1.5 units per tick. These measures answer different questions. Tune prediction, send cadence and interpolation delay using representative inputs before choosing a visual budget.

## Connect a client

The [loopback host](../multiplayer/host.mjs) uses the pinned ws development package. Its start function binds an ephemeral local port. The calling host must schedule ticks and supply each participant with its own invitation through a trusted channel. The [two-page test](../tests/network.mjs) demonstrates orchestration with Playwright. Run the following in a Node module in the repository root.

```js
import { localSession } from "./multiplayer/host.mjs";
const session = await localSession();
const timer = setInterval(() => session.advance(), 50);
const invite = session.invite(0);
// Pass session.url and invite privately to a page at session.origin.
// At shutdown
clearInterval(timer);
await session.close();
```

From a browser page served by that host, use the following module. The host serves only a blank page and the reviewed network runtime. In your own site bundle the same runtime and configure your own server origin.

```js
import { arena, connect, interpolate, approach } from "/network.js";
const client = await connect(url, invite, arena);
client.send({ x: 1, y: 0 });
const mine = client.local.predicted;
const other = client.local.sample(1 - client.owner, client.local.tick - 2, interpolate);
const display = approach(previousDisplay, mine, 1.5);
```

Wait for `client.closed` after closing the socket. Reconnect using the most recent client.resume in place of the invite. A join rotates the code and restores the last acknowledged state. The old connection's pending input is discarded. Keep codes out of URLs, bookmarks, diagnostics and logs. Invites expire when the host exits.

## Adapt the runtime

Supply initial states, strict validInput and validState predicates and a pure apply reducer. States and inputs must round-trip through JSON. Each reducer advances one owned state. Resolve shared-world interactions in host code. A server accepts at most one command per player per tick, retaining the highest valid sequence received before the tick. Rate-limit sends to the host tick rate. The reference host closes a connection above 16 messages per tick, limits client frames to 512 bytes and bounds outgoing snapshots and queued bytes. Rejections never apply state supplied by the client.

A replica discards old snapshots, retires acknowledged inputs and replays remaining predictions. The 32-frame history provides interpolated remote states. Sampling outside the window uses the nearest endpoint. The system has no durable account store, persistent session recovery after host shutdown or automatic rollback of arbitrary game systems. See [measured results](plan/evidence/agents-network.md).
