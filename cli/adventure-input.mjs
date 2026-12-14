import { fail } from "./common.mjs";

// Only the isolated iframe gets a probe for the current action state.
export function inspectMovement(script) {
  const marker = "const controls = movement(canvas, g.controls);";
  if (script.split(marker).length !== 2) fail(6, "INPUT_PROBE_MISSING");
  return script.replace(
    marker,
    marker + "\nwindow.readMovement = controls.read;",
  );
}

export async function checkMovement(page, embedded, bindings) {
  const canvas = embedded.locator("canvas");
  const probe = await canvas.evaluate((canvas, bindings) => {
    const read = () => window.readMovement();
    const key = (code, options = {}, type = "keydown") => {
      const event = new KeyboardEvent(type, {
        code,
        bubbles: true,
        cancelable: true,
        ...options,
      });
      return !document.activeElement.dispatchEvent(event);
    };
    const up = (code) => key(code, {}, "keyup");
    const idle = () => {
      const state = read();
      return state.x === 0 && state.z === 0 && !state.run;
    };
    const right = bindings.right[0];
    canvas.focus();
    for (const mod of ["ctrlKey", "metaKey", "altKey"]) {
      if (key(right, { [mod]: true }) || !idle()) return mod;
      up(right);
    }
    for (const [action, axis, value] of [
      ["up", "z", -1],
      ["down", "z", 1],
      ["left", "x", -1],
      ["right", "x", 1],
      ["run", "run", true],
    ]) {
      for (const code of bindings[action]) {
        if (!key(code) || read()[axis] !== value) return action;
        up(code);
        if (!idle()) return "release";
      }
    }
    key(right);
    document.querySelector("#view").focus();
    if (key(right) || !idle()) return "button";
    canvas.focus();
    if (!idle()) return "blur";
    up(right);
    let pad = null;
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: () => [null, pad],
    });
    try {
      pad = {
        connected: true,
        mapping: "standard",
        axes: [0.1, 0],
        buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
      };
      if (!idle()) return "deadzone";
      pad.buttons[0].pressed = pad.buttons[14].pressed = true;
      if (bindings.gamepad === "off") return idle() ? null : "disabled";
      const dpad = read();
      if (dpad.x !== -1 || !dpad.run) return "dpad";
      pad.buttons[0].pressed = pad.buttons[14].pressed = false;
      pad.axes = [0, 0.9];
      if (read().z !== 1) return "stick";
      pad.mapping = "";
      if (!idle()) return "mapping";
      pad.mapping = "standard";
      pad.buttons[0].pressed = true;
      if (!read().run) return "button zero";
      pad = null;
      if (!idle()) return "disconnect";
    } finally {
      delete navigator.getGamepads;
    }
    return null;
  }, bindings);
  if (probe) fail(6, "ADVENTURE_INPUT_FAILED", { probe });
  // Use real keyboard focus traversal and the exported select controls.
  await page.keyboard.press("Tab");
  if (
    !(await embedded
      .locator("#view")
      .evaluate((el) => document.activeElement === el))
  )
    fail(6, "ADVENTURE_TAB_FAILED");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Escape");
  await embedded.locator("#controls summary").click();
  const left = embedded.locator("#bind-left-0"),
    right = embedded.locator("#bind-right-0");
  await right.selectOption(bindings.left[0]);
  if ((await left.inputValue()) !== bindings.right[0])
    fail(6, "ADVENTURE_SWAP_FAILED");
  await embedded.locator("#resume").click();
  const mapped = await canvas.evaluate((canvas, code) => {
    canvas.dispatchEvent(new KeyboardEvent("keydown", { code }));
    const result = window.readMovement().x;
    canvas.dispatchEvent(new KeyboardEvent("keyup", { code }));
    return result;
  }, bindings.left[0]);
  if (mapped !== 1) fail(6, "ADVENTURE_REBIND_FAILED");
  await page.keyboard.press("Escape");
  await embedded.locator("#reset-controls").click();
  if ((await right.inputValue()) !== bindings.right[0])
    fail(6, "ADVENTURE_RESET_FAILED");
  await embedded.locator("#controls summary").click();
  await embedded.locator("#resume").click();
}
