import { read, parse, hash, fail, requireValue } from "./common.mjs";
import { record, array, integer, check } from "./recipe.mjs";

const directions = ["Up", "Down", "Left", "Right"];
const keys = directions.map((d) => "Arrow" + d),
  buttons = directions.map((d) => "tap" + d);
const step = record({
  action: { enum: [...keys, ...buttons, "tap", "wait", "restart", "undo"] },
  ticks: integer(1, 1200),
  point: array(integer(1, 799), 2, 2),
  playerBounds: array(integer(0, 800), 4, 4),
  count: integer(0, 256),
  won: { enum: [true, false] },
});
step.required = ["action", "count", "won"];
step.properties.action.description =
  "Arrow keys and restart work in both templates. Use tap with point [x,y] or wait for collect. Use tapLeft, tapRight, tapUp, tapDown or undo for prism.";
step.properties.ticks.description =
  "Collect only. Defaults to 1. Maximum total 18000.";
step.properties.point.description =
  "Required only for tap. Interior logical canvas coordinate x 1..799 and y 1..449.";
step.properties.playerBounds.description =
  "Collect only. Optional inclusive player center [left, top, right, bottom] in 800 by 450 logical pixels.";
step.properties.count.description =
  "Expected pickup count or Prism move count after this action.";
export const replaySchema = record({
  schemaVersion: { const: 1 },
  template: { enum: ["collect", "prism"] },
  steps: array(step, 256, 1),
});

export function readReplay(template, file) {
  requireValue(file, "MISSING_REPLAY", {
    remedy: "Supply --file with a document matching schema replay.",
  });
  const raw = read(file, "replay");
  const data = parse(raw, "replay");
  try {
    check(replaySchema, data, "");
  } catch (e) {
    if (!e.diagnostic) throw e;
    fail(2, "INVALID_REPLAY", {
      pointer: e.diagnostic.pointer,
      remedy: "Compare the input with schema replay --json.",
    });
  }
  requireValue(template === data.template, "REPLAY_TEMPLATE_MISMATCH");
  let ticks = 0;
  const prism = template === "prism";
  for (const [i, s] of data.steps.entries()) {
    if (s.playerBounds) {
      const [left, top, right, bottom] = s.playerBounds;
      requireValue(
        !prism && left <= right && top <= bottom && bottom <= 450,
        "INVALID_PLAYER_BOUNDS",
        { pointer: "/steps/" + i + "/playerBounds" },
      );
    }
    const valid = prism
      ? !s.ticks && !s.point && !["tap", "wait"].includes(s.action)
      : !buttons.includes(s.action) &&
        s.action !== "undo" &&
        (s.action === "tap" ? s.point && s.point[1] < 450 : !s.point);
    requireValue(valid, "INVALID_REPLAY_ACTION", {
      pointer: "/steps/" + i,
      template,
    });
    if (!prism) ticks += s.ticks ?? 1;
  }
  requireValue(ticks <= 18000, "REPLAY_TICK_LIMIT", { maximum: 18000 });
  return {
    data,
    summary: { template, steps: data.steps.length, ticks, hash: hash(raw) },
  };
}
export async function replay(page, script, base, capture) {
  const prism = script.data.template === "prism";
  const checkpoints = [];
  const canvas = page.locator("canvas");
  if (prism) await page.waitForSelector("canvas[data-state=playing]");
  else {
    await page.waitForFunction(
      () => typeof window.positions === "function",
      null,
      { polling: 30 },
    );
    await page.evaluate(() => window.step(1));
  }
  for (const [index, s] of script.data.steps.entries()) {
    const key = keys.includes(s.action);
    if (key) {
      await canvas.focus();
      if (prism) await page.keyboard.press(s.action);
      else await page.keyboard.down(s.action);
    } else if (s.action === "tap") {
      const box = await canvas.boundingBox();
      await page.touchscreen.tap(
        box.x + (s.point[0] * box.width) / 800,
        box.y + (s.point[1] * box.height) / 450,
      );
    } else if (s.action !== "wait") {
      const selector =
        s.action === "restart"
          ? prism
            ? "#reset"
            : "button"
          : s.action === "undo"
            ? "#undo"
            : '[data-move="' + s.action.slice(3) + '"]';
      const button = page.locator(selector);
      if (!(await button.isVisible()) || !(await button.isEnabled()))
        fail(6, "REPLAY_ACTION_UNAVAILABLE", {
          pointer: "/steps/" + index + "/action",
          action: s.action,
        });
      await button.tap();
    }
    let actual;
    if (prism)
      actual = await page.evaluate(() => ({
        count: Number(document.querySelector("output").textContent),
        won: document.querySelector("canvas").dataset.state === "won",
      }));
    else {
      const state = await page.evaluate((n) => window.step(n), s.ticks ?? 1);
      if (key) await page.keyboard.up(s.action);
      actual = {
        tick: state.tick,
        count: state.score,
        won: state.won,
        player: state.player,
        fruit: state.won ? null : state.fruit,
      };
    }
    const box = s.playerBounds;
    const outside =
      box &&
      !(
        actual.player[0] >= box[0] &&
        actual.player[0] <= box[2] &&
        actual.player[1] >= box[1] &&
        actual.player[1] <= box[3]
      );
    if (outside || actual.count !== s.count || actual.won !== s.won)
      fail(6, "REPLAY_DIVERGENCE", {
        pointer: "/steps/" + index,
        expected: { count: s.count, won: s.won, playerBounds: box },
        actual,
        remedy:
          "Compare this checkpoint with the intended input and current revision.",
      });
    checkpoints.push(actual);
  }
  return {
    ...script.summary,
    base,
    checkpoints,
    ...(capture ? { png: await page.screenshot() } : {}),
  };
}
