import { test } from "node:test";
import assert from "node:assert/strict";
import { world2D, serializeScene } from "../dist/scene.js";

function level() {
  return {
    schemaVersion: 1,
    prefabs: {
      coin: {
        components: {
          sprite: { color: "orange", radius: 6 },
          score: { points: 1 },
        },
      },
      gem: { extends: "coin", components: { score: { points: 5 } } },
    },
    entities: [
      { id: "platform", transform: [0, 2, -2, 0, 10, 20] },
      {
        id: "left",
        parent: "platform",
        transform: [1, 0, 0, 1, 7, 3],
        prefab: "gem",
        overrides: { sprite: { color: "cyan" } },
      },
      { id: "right", prefab: "coin" },
    ],
  };
}
test("CORE01 portable scene data round trips and rejects malformed worlds", () => {
  const doc = level();
  const serialized = serializeScene(doc);
  assert.equal(serializeScene(JSON.parse(serialized)), serialized);
  for (const bad of [
    (d) => d.entities.push({ id: "right" }),
    (d) => (d.entities[0].parent = "left"),
    (d) => (d.entities[0].parent = "gone"),
    (d) => (d.prefabs.coin.extends = "gem"),
    (d) => (d.entities[2].prefab = "missing"),
    (d) => (d.entities[1].transform[0] = Infinity),
    (d) => (d.schemaVersion = 2),
    (d) => (d.entities[0].script = "ignore me"),
  ]) {
    const changed = level();
    bad(changed);
    assert.throws(() => world2D(changed));
  }
});
test("CORE02 reparent preserves affine world pose and removal during query is safe", () => {
  const world = world2D(level());
  const pose = world.matrix("left");
  assert.deepEqual(pose, [0, 2, -2, 0, 4, 34]);
  assert.throws(() => world.reparent("platform", "left"));
  world.reparent("left", null);
  assert.deepEqual(world.matrix("left"), pose);
  world.reparent("left", "platform");
  assert.deepEqual(world.matrix("left"), pose);
  const seen = [];
  for (const item of world.query("score", "sprite")) {
    seen.push(item.id);
    world.remove(item.id);
  }
  assert.deepEqual(seen, ["left", "right"]);
  assert.equal([...world.query()].length, 1);
});
test("CORE03 prefab variants propagate changes, preserve local fields and diagnose removed overrides", () => {
  const data = level();
  const world = world2D(data);
  const get = (id) => world.get(id).components;
  assert.equal(get("left").score.points, 5);
  assert.equal(get("right").score.points, 1);
  data.prefabs.coin.components.sprite.radius = 12;
  world.reload(data);
  assert.equal(get("left").sprite.color, "cyan");
  assert.equal(get("right").sprite.color, "orange");
  assert.equal(get("left").sprite.radius, 12);
  delete data.prefabs.coin.components.sprite.color;
  assert.throws(
    () => world.reload(data),
    (e) => e.pointer === "/entities/1/overrides/sprite/color",
  );
  assert.equal(get("left").sprite.color, "cyan");
});
test("CORE08 retain unchanged state across reloads and reject invalid edits atomically", () => {
  const data = level();
  const world = world2D(data);
  const before = world.get("right").state;
  before.set("time", 25);
  data.entities[1].overrides.sprite.color = "red";
  world.reload(data);
  assert.equal(world.get("right").state, before);
  assert.equal(world.get("left").components.sprite.color, "red");
  data.entities[0].parent = "gone";
  assert.throws(() => world.reload(data));
  assert.equal(world.get("right").state.get("time"), 25);
});
