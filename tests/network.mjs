import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { WebSocket } from "ws";
import { chromium } from "playwright";
import { localSession } from "../multiplayer/host.mjs";
import {
  authority,
  replica,
  arena,
  interpolate,
  approach,
} from "../dist/network.js";
import { network } from "../cli/network.mjs";
test("NET01 local authority rejects invalid ownership, stale commands, unbounded deltas and extra fields", () => {
  const host = authority(arena);
  const move = { owner: 0, seq: 1, input: { x: 1, y: 0 } };
  assert.equal(host.submit(1, move), "ownership");
  for (const input of [
    { x: 1, y: 1 },
    { x: NaN, y: 0 },
    { x: 0, y: 2 },
    { x: 0, y: 0, state: 7 },
    null,
  ])
    assert.equal(host.submit(0, { ...move, input }), "invalid");
  assert.equal(host.submit(0, { ...move, score: 99 }), "invalid");
  assert.equal(host.submit(0, { ...move, seq: 65 }), "window");
  assert.equal(host.submit(0, move), "accepted");
  assert.equal(host.submit(0, move), "stale");
  assert.equal(host.submit(0, { ...move, seq: 2 }), "accepted");
  move.input.x = -1;
  assert.deepEqual(host.advance().snapshot.players[0], {
    ack: 2,
    state: { x: 5, y: 8 },
  });
  assert.equal(host.submit(0, move), "stale");
  assert.equal(host.submit(0, { ...move, seq: 3 }), "accepted");
  host.disconnect(0);
  assert.equal(host.advance().snapshot.players[0].ack, 2);
});
test(
  "NET01 actual loopback protocol and message ceilings",
  { timeout: 12000 },
  async (t) => {
    const host = await localSession();
    t.after(() => host.close());
    const open = async () => {
      const ws = new WebSocket(host.url, { origin: host.origin });
      await once(ws, "open");
      return ws;
    };
    const send = async (ws, msg) => {
      const response = once(ws, "message");
      ws.send(JSON.stringify(msg));
      return JSON.parse((await response)[0].toString());
    };
    const ws = await open();
    const code = host.invite(0);
    const welcome = await send(ws, { join: code });
    assert.equal(welcome.owner, 0);
    assert.notEqual(welcome.resume, code);
    const cmd = { owner: 1, seq: 1, input: { x: 1, y: 0 } };
    assert.equal((await send(ws, cmd)).status, "ownership");
    assert.equal(
      (await send(ws, { ...cmd, owner: 0, input: { x: 10, y: 0 } })).status,
      "invalid",
    );
    const closed = once(ws, "close");
    ws.send("a".repeat(513));
    assert.equal((await closed)[0], 1009);
    const stale = await open();
    const rejected = once(stale, "close");
    stale.send(JSON.stringify({ join: code }));
    assert.equal((await rejected)[0], 1008);
    assert.deepEqual(
      host.advance().snapshot.players.map((p) => p.state),
      arena.initial,
    );
    const rate = await open();
    await send(rate, { join: host.invite(1) });
    const limit = once(rate, "close");
    for (let i = 0; i < 17; i++) rate.send(JSON.stringify(cmd));
    assert.equal((await limit)[0], 1008);
    const wrong = new WebSocket(host.url, { origin: "https://other.invalid" });
    await once(wrong, "error");
  },
);
test(
  "NET01 two Chromium pages join, predict, acknowledge, rotate resume codes and recover",
  { timeout: 20000 },
  async (t) => {
    const host = await localSession();
    t.after(() => host.close());
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const join = async (i, code) => {
      const page = await browser.newPage();
      await page.goto(host.origin);
      assert.equal(
        await page.evaluate(
          async ({ url, code }) => {
            const { connect, arena } = await import("/network.js");
            window.messages = [];
            window.client = await connect(url, code, arena, (m) =>
              messages.push(m),
            );
            return client.owner;
          },
          { url: host.url, code },
        ),
        i,
      );
      return page;
    };
    const a = await join(0, host.invite(0)),
      b = await join(1, host.invite(1));
    assert.equal(host.connected, 2);
    await a.evaluate(() => client.send({ x: 1, y: 0 }));
    await b.evaluate(() => client.send({ x: 0, y: 1 }));
    for (const p of [a, b])
      await p.waitForFunction(() => messages[0] === "accepted");
    assert.equal(await a.evaluate(() => client.local.predicted.x), 5);
    assert.equal(host.snapshot().players[0].state.x, 4);
    const tick = host.advance().snapshot;
    for (const p of [a, b])
      await p.waitForFunction(
        () => client.local.tick === 1 && client.local.pending === 0,
      );
    assert.deepEqual(
      tick.players.map((p) => p.state),
      [
        { x: 5, y: 8 },
        { x: 28, y: 9 },
      ],
    );
    const resume = await a.evaluate(async () => {
      client.close();
      await client.closed;
      return client.resume;
    });
    for (let i = 0; i < 20 && host.connected === 2; i++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(host.connected, 1);
    const restored = await join(0, resume);
    assert.deepEqual(
      await restored.evaluate(() => client.local.predicted),
      tick.players[0].state,
    );
    assert.ok(
      await restored.evaluate((code) => client.resume !== code, resume),
    );
    await restored.evaluate(() => client.send({ x: 1, y: 0 }));
    await restored.waitForFunction(() => messages[0] === "accepted");
    assert.equal(host.advance().snapshot.players[0].ack, 2);
  },
);
test("NET02 reconciliation replays pending inputs, interpolates remote samples and ignores late frames", () => {
  const server = authority(arena),
    client = replica(arena, 0, server.snapshot());
  const a = client.send({ x: 1, y: 0 });
  client.send({ x: 1, y: 0 });
  const b = client.send({ x: 0, y: 1 });
  server.submit(0, a);
  server.submit(1, { owner: 1, seq: 1, input: { x: -1, y: 0 } });
  const early = server.advance().snapshot;
  client.receive(early);
  assert.deepEqual(client.predicted, { x: 6, y: 9 });
  assert.deepEqual(client.sample(1, 0.5, interpolate), { x: 27.5, y: 8 });
  server.submit(0, b);
  client.receive(server.advance().snapshot);
  assert.equal(client.pending, 0);
  assert.deepEqual(client.predicted, { x: 5, y: 9 });
  assert.equal(client.receive(early), false);
  assert.throws(() => client.receive({ ...early, tick: 5 }), /ack/);
  assert.deepEqual(approach({ x: 0, y: 0 }, { x: 3, y: 4 }, 2.5), {
    x: 1.5,
    y: 2,
  });
  for (let i = 0; i < 64; i++) client.send({ x: 1, y: 0 });
  assert.throws(() => client.send({ x: 0, y: 1 }), /backpressure/);
});
test("NET02 replay loss, jitter, delayed inputs, checkpoint comparison and independent log replay", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lp-net-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const run = (...extra) =>
    JSON.parse(
      execFileSync(process.execPath, [
        "cli/lumen.mjs",
        "network",
        "--file",
        "recipes/network.json",
        "--project",
        root,
        "--json",
        ...extra,
      ]),
    ).result;
  const dry = run("--dry-run");
  assert.deepEqual(fs.readdirSync(root), []);
  const report = run();
  assert.equal(report.digest, dry.digest);
  assert.ok(
    report.converged &&
      report.dropped > 0 &&
      report.stale > 0 &&
      report.maxError > 0 &&
      report.maxCorrection < 1.500001,
  );
  const log = JSON.parse(
    fs.readFileSync(path.join(root, report.output, "inputs.json")),
  );
  const checkpoints = JSON.parse(
    fs.readFileSync(path.join(root, report.output, "checkpoints.json")),
  );
  const server = authority(arena);
  for (const [i, frame] of log.entries()) {
    for (const command of frame) server.submit(command.owner, command);
    const { snapshot } = server.advance();
    if (i % 12 === 0) assert.deepEqual(snapshot, checkpoints[i / 12].snapshot);
  }
  assert.deepEqual(server.snapshot(), report.final);
  assert.ok(!JSON.stringify(log).includes("resume"));
  const recipe = JSON.parse(fs.readFileSync("recipes/network.json"));
  const file = path.join(root, "extreme.json");
  for (const [delay, jitter, loss] of [
    [0, 0, 0],
    [6, 6, 65],
  ]) {
    fs.writeFileSync(file, JSON.stringify({ ...recipe, delay, jitter, loss }));
    const out = network(root, { file, "dry-run": true });
    assert.ok(out.converged && out.peakPending <= 64);
    if (!loss) assert.equal(out.maxError, 0);
  }
});
