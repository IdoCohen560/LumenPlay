import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
test("R05 warmup, tier bypass, framebuffer result and GLSL source location", () => {
  const { result } = JSON.parse(
    execFileSync(process.execPath, ["cli/lumen.mjs", "shaders", "--json"]),
  );
  assert.equal(result.fault.variant, "fixture");
  assert.match(result.fault.excerpt, /invalidToken/);
  assert.deepEqual(
    result.tiers.map((t) => t.lateCompiles),
    [0, 0],
  );
});
