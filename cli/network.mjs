import path from "node:path";
import { read, parse, requireValue, encode, safe, hash } from "./common.mjs";
import { record, array, integer, check } from "./recipe.mjs";
import {
  arena,
  authority,
  replica,
  interpolate,
  approach,
} from "../dist/network.js";
import { publish } from "./project.mjs";
const input = record({ x: integer(-1, 1), y: integer(-1, 1) });
export const networkSchema = record({
  schemaVersion: { const: 1 },
  seed: integer(0, 4294967295),
  delay: integer(0, 6),
  jitter: integer(0, 6),
  loss: integer(0, 65),
  commands: array(
    record({ ticks: integer(1, 120), inputs: array(input, 2, 2) }),
    64,
    1,
  ),
});
function simulate(data) {
  let seed = data.seed;
  const rng = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const server = authority(arena);
  const clients = arena.initial.map((_, i) =>
    replica(arena, i, server.snapshot()),
  );
  const shown = arena.initial.slice(),
    queue = new Map();
  const log = [],
    checkpoints = [];
  let tick = 0,
    dropped = 0,
    stale = 0,
    maxCorrection = 0,
    maxError = 0,
    peakPending = 0;
  function transmit(receive, reliable = false) {
    if (!reliable && rng() * 100 < data.loss) {
      dropped++;
      return;
    }
    const at = tick + data.delay + Math.floor(rng() * (1 + data.jitter));
    if (!queue.has(at)) queue.set(at, []);
    queue.get(at).push(receive);
  }
  function deliver() {
    for (const receive of queue.get(tick) ?? []) receive();
    queue.delete(tick);
  }
  function advance(inputs, reliable = false) {
    if (inputs)
      clients.forEach((c, i) => {
        // A reliable fence every 24 ticks bounds unacknowledged prediction under sustained loss.
        const packet = c.send(inputs[i]);
        peakPending = Math.max(peakPending, c.pending);
        transmit(
          () => {
            if (server.submit(i, packet) === "stale") stale++;
          },
          reliable || tick % 24 === 0,
        );
      });
    deliver();
    const { accepted, snapshot } = server.advance();
    log.push(accepted);
    clients.forEach((c) =>
      transmit(
        () => {
          if (!c.receive(snapshot)) stale++;
        },
        reliable || tick % 24 === 0,
      ),
    );
    deliver();
    const samples = clients.map((c, i) => {
      const predicted = c.predicted;
      const old = shown[i];
      const position = (shown[i] = approach(old, predicted, 1.5));
      maxCorrection = Math.max(
        maxCorrection,
        Math.hypot(old.x - position.x, old.y - position.y),
      );
      const actual = snapshot.players[i].state;
      maxError = Math.max(
        maxError,
        Math.hypot(predicted.x - actual.x, predicted.y - actual.y),
      );
      return {
        predicted,
        position,
        remote: c.sample(1 - i, c.tick - 1.5, interpolate),
      };
    });
    if (tick % 12 === 0) checkpoints.push({ snapshot, samples });
    tick++;
  }
  for (const block of data.commands)
    for (let n = 0; n < block.ticks; n++) advance(block.inputs);
  advance(
    [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ],
    true,
  );
  for (let i = 0; i < 64; i++) advance(null, true);
  const final = server.snapshot();
  // Drain the final reliable checkpoint after measuring prediction convergence.
  const replay = authority(arena);
  for (const [i, commands] of log.entries()) {
    for (const cmd of commands)
      requireValue(
        replay.submit(cmd.owner, cmd) === "accepted",
        "REPLAY_COMMAND",
      );
    const snapshot = replay.advance().snapshot;
    if (i % 12 === 0)
      requireValue(
        hash(encode(snapshot)) === hash(encode(checkpoints[i / 12].snapshot)),
        "REPLAY_DIVERGENCE",
        { tick: i + 1 },
      );
  }
  const converged = clients.every(
    (c, i) =>
      !c.pending &&
      hash(encode(c.predicted)) === hash(encode(final.players[i].state)) &&
      hash(encode(shown[i])) === hash(encode(c.predicted)),
  );
  requireValue(
    converged &&
      maxCorrection <= 1.500001 &&
      hash(encode(replay.snapshot())) === hash(encode(final)),
    "NETWORK_DIVERGENCE",
  );
  for (const client of clients) {
    client.receive(final);
    requireValue(
      client.tick === final.tick &&
        final.players.every(
          (p, index) =>
            hash(encode(client.sample(index, client.tick, interpolate))) ===
            hash(encode(p.state)),
        ),
      "NETWORK_CHECKPOINT",
    );
  }
  return {
    log,
    checkpoints,
    report: {
      ticks: tick,
      converged,
      peakPending,
      dropped,
      stale,
      maxError,
      maxCorrection,
      digest: hash(encode(final)),
      final,
    },
  };
}
export function network(root, v) {
  const data = parse(
    read(v.file ?? path.join(root, "network.json"), "network"),
    "network",
  );
  check(networkSchema, data, "");
  requireValue(
    data.commands.every((c) => c.inputs.every(arena.validInput)) &&
      data.commands.reduce((n, c) => n + c.ticks, 0) <= 600,
    "INVALID_COMMANDS",
  );
  const output = v.out ?? "network-run";
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(output), "INVALID_OUTPUT");
  const { log, checkpoints, report } = simulate(data);
  if (!v["dry-run"])
    publish(safe(path.join(root, output)), {
      "network.json": encode(data),
      "inputs.json": encode(log),
      "checkpoints.json": encode(checkpoints),
      "report.json": encode(report),
    });
  return {
    output,
    dryRun: !!v["dry-run"],
    checkpoints: checkpoints.length,
    ...report,
  };
}
