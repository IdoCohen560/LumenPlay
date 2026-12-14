import test from "node:test";
import assert from "node:assert/strict";
import { assetRegistry, assetStore, fetchAsset } from "../dist/assets.js";
import { createHash } from "node:crypto";
const asset = (id, dependencies = []) => ({
  id,
  dependencies,
  path: id + ".bin",
  bytes: 4,
  decodedBytes: 8,
  license: "MIT",
  origin: "fixture",
  sha256: createHash("sha256").update("test").digest("hex"),
});
const manifest = (...assets) => ({ schemaVersion: 1, assets });
const a = asset("a"),
  b = asset("b", ["a"]),
  c = asset("c");
test("DATA01 registry validates IDs, provenance, paths, sizes and cycles", () => {
  const r = assetRegistry(manifest(a, b, c));
  assert.deepEqual(
    r.plan(["b", "a"]).assets.map((x) => x.id),
    ["a", "b"],
  );
  assert.equal(r.all.decodedBytes, 24);
  for (const m of [
    manifest(a, a),
    manifest(b),
    manifest({ ...a, license: " " }),
    manifest({ ...a, path: "../a.bin" }),
    manifest({ ...a, decodedBytes: 1e10 }),
    manifest({ ...a, dependencies: ["b"] }, b),
  ])
    assert.throws(() => assetRegistry(m));
});
test("DATA03 leases share work, cancel independently and evict under pressure", async () => {
  const loaded = [],
    disposed = [];
  const store = assetStore(
    assetRegistry(manifest(a, b, c)),
    16,
    async (item, signal, deps) => {
      loaded.push(item.id);
      if (item.id === "b") assert.equal(deps.get("a"), "a");
      return item.id;
    },
    (id) => disposed.push(id),
  );
  const ctrl = new AbortController();
  const first = store.acquire(["b"], ctrl.signal);
  const second = store.acquire(["b"]);
  ctrl.abort();
  await assert.rejects(first, { name: "AbortError" });
  const lease = await second;
  assert.deepEqual(loaded, ["a", "b"]);
  await assert.rejects(store.acquire(["c"]), /budget/);
  lease.release();
  lease.release();
  const other = await store.acquire(["c"]);
  assert.deepEqual(disposed, ["b"]);
  assert.equal(store.bytes, 16);
  other.release();
  store.destroy();
  assert.deepEqual(disposed.sort(), ["a", "b", "c"]);
  assert.equal(store.bytes, 0);
});
test("DATA03 canceled outstanding results are disposed and retry succeeds", async () => {
  let finish;
  const disposed = [];
  const store = assetStore(
    assetRegistry(manifest(a)),
    8,
    () => new Promise((r) => (finish = r)),
    (v) => disposed.push(v),
  );
  const ctrl = new AbortController();
  const first = store.acquire(["a"], ctrl.signal);
  await Promise.resolve();
  ctrl.abort();
  await assert.rejects(first);
  finish(1);
  const second = store.acquire(["a"]);
  await Promise.resolve();
  finish(2);
  assert.equal((await second).values.get("a"), 2);
  assert.deepEqual(disposed, [1]);
  store.destroy();
});
test("fetchAsset checks origin, streamed length and hash", async (t) => {
  const url = new URL("https://fixture.invalid/");
  globalThis.location = url;
  t.after(() => delete globalThis.location);
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("test"),
  );
  assert.equal(new TextDecoder().decode(await fetchAsset(a, url)), "test");
  await assert.rejects(
    fetchAsset(a, new URL("https://other.invalid/")),
    /Local assets/,
  );
  for (const [body, why] of [
    ["longer", /large/],
    ["no", /Incomplete/],
    ["evil", /integrity/],
  ]) {
    mock.mock.mockImplementation(async () => new Response(body));
    await assert.rejects(fetchAsset(a, url), why);
  }
});
test("DATA04 pack only new blobs, verify rollback and guard against tampering", async (t) => {
  const { assets } = await import("../cli/assets.mjs");
  const { mkdtempSync, rmSync, cpSync, readFileSync, writeFileSync } =
    await import("node:fs");
  const { join } = await import("node:path");
  const root = mkdtempSync(join((await import("node:os")).tmpdir(), "audio-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of ["assets.json", "media"])
    cpSync(new URL("../demo/" + name, import.meta.url), join(root, name), {
      recursive: true,
    });
  const first = assets(root, "pack", {});
  assert.equal(first.written, 7);
  assert.equal(assets(root, "pack", {}).written, 0);
  const lines = join(root, "media", "lines.json");
  writeFileSync(lines, readFileSync(lines, "utf8").replace("Follow", "Track"));
  const second = assets(root, "pack", {});
  assert.equal(second.written, 1);
  assert.equal(second.reused, 6);
  const active = join(root, "asset-pack", "current.json");
  assets(root, "activate", { revision: first.revision });
  const saved = readFileSync(active, "utf8");
  const target = JSON.parse(saved).assets.find((a) => a.id === "ping");
  writeFileSync(join(root, "asset-pack", target.path), "broken");
  assert.throws(
    () => assets(root, "activate", { revision: second.revision }),
    /ASSET_MISMATCH/,
  );
  assert.equal(saved, readFileSync(active, "utf8"));
});

test("DATA03 startup overtakes queued work, promotes shared dependencies and caps concurrent loads", async () => {
  const d = asset("d"),
    e = asset("e", ["a"]);
  const order = [];
  let finish;
  let running = 0,
    peak = 0;
  const store = assetStore(
    assetRegistry(manifest(a, b, c, d, e)),
    40,
    async (item) => {
      order.push(item.id);
      peak = Math.max(peak, ++running);
      if (item.id === "c") await new Promise((resolve) => (finish = resolve));
      running--;
      return item.id;
    },
    () => {},
    { concurrency: 1 },
  );
  const warm = store.prefetch(["c", "d", "b"]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(order, ["c"]);
  const first = store.acquire(["e"]);
  finish();
  const lease = await first;
  await warm;
  assert.deepEqual(order, ["c", "a", "e", "d", "b"]);
  assert.equal(peak, 1);
  assert.equal(store.bytes, 40);
  lease.release();
  store.destroy();
});
test("DATA03 starting play reclaims speculative reservations under pressure", async () => {
  const order = [];
  const store = assetStore(
    assetRegistry(manifest(a, b, c)),
    16,
    async (item) => {
      order.push(item.id);
      return item.id;
    },
    () => {},
    { concurrency: 1 },
  );
  const warm = store.prefetch(["b"]);
  const lease = await store.acquire(["c"]);
  assert.equal(await warm, false);
  assert.deepEqual(order, ["c"]);
  assert.equal(store.bytes, 8);
  lease.release();
  assert.equal(await store.prefetch(["b"]), true);
  assert.equal(store.bytes, 16);
  store.destroy();
});
test("DATA03 aborting a queued level cancels its entire dependency closure", async () => {
  const order = [];
  let finish;
  const store = assetStore(
    assetRegistry(manifest(a, b, c)),
    24,
    async (item) => {
      order.push(item.id);
      if (item.id === "c") await new Promise((resolve) => (finish = resolve));
      return item.id;
    },
    () => {},
    { concurrency: 1 },
  );
  const playing = store.acquire(["c"]);
  const level = new AbortController();
  const canceled = store.acquire(["b"], level.signal);
  await new Promise((resolve) => setImmediate(resolve));
  level.abort();
  await assert.rejects(canceled, { name: "AbortError" });
  finish();
  const lease = await playing;
  assert.deepEqual(order, ["c"]);
  assert.equal(store.bytes, 8);
  lease.release();
  store.destroy();
});

test("DATA03 failed dependencies invalidate queued dependents and destruction releases pending callers", async () => {
  let fail = true;
  const store = assetStore(
    assetRegistry(manifest(a, b, c)),
    24,
    async (item) => {
      if (item.id === "a" && fail) throw Error("decode failed");
      if (item.id === "c") return new Promise(() => {});
      return item.id;
    },
    () => {},
  );
  await assert.rejects(store.acquire(["b"]), /decode failed/);
  assert.equal(store.size, 0);
  fail = false;
  const lease = await store.acquire(["b"]);
  lease.release();
  const pending = store.acquire(["c"]);
  await Promise.resolve();
  store.destroy();
  await assert.rejects(pending);
  assert.equal(store.bytes, 0);
});

test("DATA01 depth limits hold independent of manifest order", () => {
  const chain = Array.from({ length: 65 }, (_, i) =>
    asset("step" + i, i ? ["step" + (i - 1)] : []),
  );
  assert.equal(
    assetRegistry(manifest(...chain.slice(0, 64))).all.assets.length,
    64,
  );
  for (const assets of [chain, [...chain].reverse()]) {
    assert.throws(() => assetRegistry(manifest(...assets)), /depth limit/);
  }
});

test("DATA03 retry only temporary failures and preserve origin, bounds and integrity checks", async (t) => {
  const url = new URL("https://fixture.invalid/nested/games/");
  globalThis.location = url;
  t.after(() => delete globalThis.location);
  let requests = 0;
  const fake = t.mock.method(globalThis, "fetch", async (u, opts) => {
    assert.equal(u.href, url.href + "a.bin");
    assert.equal(opts.credentials, "omit");
    assert.equal(opts.redirect, "manual");
    return ++requests === 1
      ? new Response("busy", { status: 503 })
      : new Response("test");
  });
  const load = (item = a) => fetchAsset(item, url, undefined, { retries: 1 });
  assert.equal(new TextDecoder().decode(await load()), "test");
  assert.equal(requests, 2);
  for (const [body, status, headers] of [
    ["bad!", 200],
    ["long!", 200],
    ["x", 200],
    ["", 404],
    ["", 302],
    ["", 503, { "Retry-After": "120" }],
  ]) {
    requests = 0;
    fake.mock.mockImplementation(async () => {
      requests++;
      return new Response(body, { status, headers });
    });
    await assert.rejects(load());
    assert.equal(requests, 1);
  }
  for (const path of [
    "../a.bin",
    "/a.bin",
    "https://fixture.invalid/a.bin",
    "%2e%2e/a.bin",
  ])
    await assert.rejects(load({ ...a, path }));
  for (const opts of [
    { retries: 3 },
    { retries: -1 },
    { timeoutMs: 0 },
    { timeoutMs: Infinity },
  ])
    await assert.rejects(fetchAsset(a, url, undefined, opts), /policy/);
  assert.equal(requests, 1);
});

test("DATA03 caller cancellation stays independent of deadlines and aborts retry backoff", async (t) => {
  const url = new URL("https://fixture.invalid/");
  globalThis.location = url;
  t.after(() => delete globalThis.location);
  const caller = new AbortController();
  const fake = t.mock.method(
    globalThis,
    "fetch",
    async (_, { signal }) =>
      new Promise((_, reject) => {
        const timer = setTimeout(() => reject(Error("Ignored deadline")), 500);
        signal.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(signal.reason);
          },
          { once: true },
        );
      }),
  );
  await assert.rejects(fetchAsset(a, url, caller.signal, { timeoutMs: 20 }), {
    name: "TimeoutError",
  });
  assert.equal(caller.signal.aborted, false);
  fake.mock.mockImplementation(
    async () => new Response("busy", { status: 502 }),
  );
  const waiting = fetchAsset(a, url, caller.signal, { retries: 2 });
  await new Promise((r) => setTimeout(r, 20));
  caller.abort();
  await assert.rejects(waiting, { name: "AbortError" });
  assert.equal(fake.mock.callCount(), 2);
  await assert.rejects(fetchAsset(a, url, caller.signal), {
    name: "AbortError",
  });
  assert.equal(fake.mock.callCount(), 2);
});

test("DATA03 a stalled response body times out and a shared retry restarts from byte zero", async (t) => {
  const { createServer } = await import("node:http");
  let requests = 0;
  const server = createServer((req, res) => {
    if (++requests === 1) {
      res.write("te");
      return;
    }
    res.end("test");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
    delete globalThis.location;
  });
  const base = new URL("http://127.0.0.1:" + server.address().port + "/play/");
  globalThis.location = base;
  const store = assetStore(
    assetRegistry(manifest(a)),
    8,
    (item, signal) =>
      fetchAsset(item, base, signal, { timeoutMs: 500, retries: 1 }),
    () => {},
  );
  t.after(() => store.destroy());
  const [one, two] = await Promise.all([
    store.acquire(["a"]),
    store.acquire(["a"]),
  ]);
  assert.equal(requests, 2);
  assert.equal(one.values.get("a"), two.values.get("a"));
  assert.equal(new TextDecoder().decode(one.values.get("a")), "test");
  one.release();
  two.release();
});

test("DATA01 pinned registry rejects a substituted manifest before JSON parsing and limits streamed bytes", async (t) => {
  const { fetchRegistry } = await import("../dist/assets.js");
  const base = new URL("https://fixture.invalid/game/");
  globalThis.location = base;
  t.after(() => delete globalThis.location);
  let text = JSON.stringify(manifest(a, b));
  const digest = () => createHash("sha256").update(text).digest("hex");
  const expected = digest();
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(text),
  );
  await assert.rejects(fetchRegistry("../other", base), /revision/);
  assert.equal(mock.mock.callCount(), 0);
  const r = await fetchRegistry(expected, base);
  assert.equal(r.plan(["b"]).bytes, 8);
  assert.equal(
    mock.mock.calls[0].arguments[0].href,
    base.href + expected + ".json",
  );
  text = "{bad";
  await assert.rejects(fetchRegistry(expected, base), /integrity/);
  text = JSON.stringify(manifest(b));
  await assert.rejects(fetchRegistry(digest(), base), /Unknown asset/);
  text = " ".repeat(256 * 1024 + 1);
  await assert.rejects(fetchRegistry(digest(), base), /large/);
});
