import test from "node:test";
import assert from "node:assert/strict";
import { compare, summarize } from "../cli/profile.mjs";
import { loop } from "../dist/index.js";
test("PERF04 compare matching environments and detect a single hitch", () => {
  const samples = Array.from({ length: 120 }, () => ({
    elapsedMs: 16,
    updateMs: 2,
    drawMs: 3,
    droppedMs: 0,
  }));
  const base = {
    samples,
    profile: { cpu: "fixture", width: 800 },
    schemaVersion: 1,
  };
  const trace = structuredClone(base);
  trace.samples[41].elapsedMs = 80;
  assert.deepEqual(summarize(trace.samples).hitches, [41]);
  assert.equal(compare(base, trace).regression, true);
  const slow = samples.map((s) => ({ ...s, elapsedMs: 45 }));
  assert.equal(summarize(slow, 30).hitches.length, 0);
  assert.equal(summarize(slow, 60).hitches.length, 120);
  assert.throws(() => summarize(slow, 0), /INVALID_TARGET/);
  trace.profile.width = 600;
  assert.throws(() => compare(base, trace), /PROFILE_MISMATCH/);
});
test("PERF03 reports a foreground stall and resets elapsed time when returning to the tab", (t) => {
  const doc = new EventTarget();
  let frame;
  for (const [name, value] of Object.entries({
    document: doc,
    requestAnimationFrame: (cb) => {
      frame = cb;
      return 1;
    },
    cancelAnimationFrame: () => {
      frame = null;
    },
  })) {
    const prev = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (prev) Object.defineProperty(globalThis, name, prev);
      else delete globalThis[name];
    });
  }
  let ticks = 0;
  const samples = [];
  const game = loop(
    () => ticks++,
    () => {},
    undefined,
    60,
    (s) => samples.push(s),
  );
  game.start();
  frame(0);
  frame(250);
  assert.equal(ticks, 5);
  assert.ok(Math.abs(samples.at(-1).droppedMs - 166.6667) < 0.001);
  doc.hidden = true;
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(frame, null);
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  frame(60000);
  assert.equal(samples.at(-1).elapsedMs, 0);
  assert.equal(ticks, 5);
  game.destroy();
});

test("PERF04 route traces compare hitch rates across different gameplay frame counts", () => {
  const route = (n, hitches) => ({
    schemaVersion: 1,
    revision: "test",
    profile: { workload: "island-route-1", targetHz: 60 },
    route: {
      branch: 0,
      finish: "last",
      won: true,
      legs: [
        {
          stop: 0,
          firstFrame: 0,
          lastFrame: n - 1,
          meters: n * 0.1,
          inputToDrawMs: 1,
          durationMs: n * 16,
        },
      ],
    },
    samples: Array.from({ length: n }, (_, i) => ({
      leg: 0,
      meters: 0.1,
      elapsedMs: i < hitches ? 40 : 16,
      updateMs: 1,
      drawMs: 2,
      droppedMs: 0,
    })),
  });
  const first = route(100, 2),
    second = route(200, 4);
  const sameRate = compare(first, second);
  assert.equal(sameRate.regression, false);
  assert.equal(sameRate.hitchRateDelta, 0);
  assert.equal(compare(first, route(100, 3)).regression, true);
  assert.throws(() => compare(first, route(0, 0)), /INVALID_SAMPLE_COUNT/);
  assert.throws(() => compare(first, route(4097, 0)), /INVALID_SAMPLE_COUNT/);
  assert.throws(() => summarize(first.samples), /INVALID_SAMPLE_COUNT/);
  const truncated = structuredClone(first);
  truncated.samples.pop();
  assert.throws(() => compare(truncated, second), /INVALID_ROUTE_TRACE/);
  const different = structuredClone(first);
  different.route.legs[0].stop = 1;
  assert.throws(() => compare(different, second), /INVALID_ROUTE_TRACE/);
  different.profile.speech = true;
  assert.throws(() => compare(different, second), /PROFILE_MISMATCH/);
  second.profile.workload = "island-route-2";
  assert.throws(() => compare(first, second), /PROFILE_MISMATCH/);
});

test("Saved route traces have complete motion and stay comparable within each workload", async () => {
  const { readFileSync } = await import("node:fs");
  const traces = Array.from({ length: 8 }, (_, i) =>
    JSON.parse(
      readFileSync("docs/plan/evidence/route-profiles/" + (i + 1) + ".json"),
    ),
  );
  for (const trace of traces) {
    const branch = trace.route.branch;
    assert.deepEqual(
      trace.route.legs.map((s) => s.stop),
      branch ? [2, 1, 0, 3] : [0, 1, 2, 3],
    );
    assert.ok(Number.isFinite(compare(traces[branch], trace).hitchRateDelta));
  }
});

test("Scenery comparisons keep route, inputs, resolution and lighting matched", async () => {
  const { readFileSync } = await import("node:fs");
  const runs = Array.from({ length: 8 }, (_, i) =>
    JSON.parse(
      readFileSync("docs/plan/evidence/scenery-profiles/" + (i + 1) + ".json"),
    ),
  );
  for (const i of [0, 2, 4, 6]) {
    const first = runs[i],
      second = runs[i + 1];
    assert.notEqual(first.quality.cacheScenery, second.quality.cacheScenery);
    assert.deepEqual(
      { ...first.quality, cacheScenery: false },
      { ...second.quality, cacheScenery: false },
    );
    assert.ok(Number.isFinite(compare(first, second).p95DeltaMs));
    for (const { quality, scenery, samples } of [first, second]) {
      for (const mode of ["direct", "refresh", "reuse"])
        assert.equal(
          scenery[mode],
          samples.filter((s) => s.scenery === mode).length,
        );
      assert.equal(scenery.direct, quality.cacheScenery ? 0 : samples.length);
      assert.ok(samples.every((s) => s.scale === 1 && !s.shadows));
    }
  }
});
