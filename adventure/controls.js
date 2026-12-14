import { actions } from "./player.js";
import { defaultControls, movementCodes } from "./mission.js";

const buttons = { up: 12, left: 14, down: 13, right: 15, run: 0 };
const directions = Object.keys(buttons);
function label(code) {
  return code
    .replace(/^Key/, "")
    .replace(/^Arrow/, "")
    .replace("ShiftLeft", "Left Shift")
    .replace("ShiftRight", "Right Shift");
}

export function movement(canvas, defaults = defaultControls) {
  const panel = document.querySelector("#bindings");
  const status = document.querySelector("#binding-status");
  const tips = document.querySelector("#tips");
  const fields = [];
  let input,
    bindings,
    controller,
    hasPad = false;
  function refresh() {
    for (const { action, slot, select } of fields)
      select.value = bindings[action].keys[slot] ?? "";
    const walk = ["up", "left", "down", "right"]
      .map((action) => label(bindings[action].keys[0]))
      .join(" / ");
    tips.textContent =
      "Tap a marker or walk with " +
      walk +
      " · " +
      label(bindings.run.keys[0]) +
      " to run";
  }
  function reset() {
    bindings = Object.fromEntries(
      directions.map((action) => [
        action,
        { keys: [...defaults[action]], buttons: [buttons[action]] },
      ]),
    );
    controller = defaults.gamepad === "standard";
    document.querySelector("#pad").checked = controller;
    refresh();
    status.textContent = "Original controls restored.";
  }
  for (const action of directions) {
    const row = document.createElement("div");
    const title = document.createElement("span");
    title.textContent = action[0].toUpperCase() + action.slice(1);
    row.append(title);
    for (const slot of [0, 1]) {
      const select = document.createElement("select");
      select.id = "bind-" + action + "-" + slot;
      select.setAttribute(
        "aria-label",
        title.textContent + (slot ? " alternate" : " primary"),
      );
      if (slot) select.add(new Option("None", ""));
      for (const code of movementCodes)
        select.add(new Option(label(code), code));
      fields.push({ action, slot, select });
      select.onchange = () => {
        const keys = bindings[action].keys;
        const next = select.value;
        const conflict =
          next && fields.find((f) => bindings[f.action].keys[f.slot] === next);
        if (conflict) {
          if (!keys[slot]) {
            status.textContent =
              label(next) + " already controls " + conflict.action + ".";
            refresh();
            return;
          }
          bindings[conflict.action].keys[conflict.slot] = keys[slot];
        }
        if (next) keys[slot] = next;
        else keys.splice(slot, 1);
        status.textContent = conflict
          ? "Swapped " + action + " and " + conflict.action + " keys."
          : "Updated " + action + ".";
        refresh();
      };
      row.append(select);
    }
    panel.append(row);
  }
  reset();
  status.textContent = "";
  document.querySelector("#reset-controls").onclick = reset;
  document.querySelector("#pad").onchange = (e) => {
    controller = e.target.checked;
  };
  function enable(active) {
    if (active && !input) input = actions(canvas, bindings, () => {});
    if (!active && input) {
      input.destroy();
      input = undefined;
      hasPad = false;
    }
  }
  function read() {
    if (!input || document.activeElement !== canvas || !document.hasFocus())
      return { x: 0, z: 0, run: false };
    let pad;
    if (controller) {
      try {
        pad = navigator
          .getGamepads?.()
          .find((p) => p?.connected && p.mapping === "standard");
      } catch {
        // Embedded pages may not have permission to read controllers.
        controller = false;
        document.querySelector("#pad").checked = false;
        status.textContent = "Gamepad access is unavailable on this page.";
      }
    }
    if (pad || hasPad) input.poll(pad);
    hasPad = !!pad;
    const held = (name) => Number(input.down(name));
    let x = held("right") - held("left"),
      z = held("down") - held("up");
    if (pad && !x && !z) {
      const [u, v] = pad.axes;
      const length = Math.hypot(u, v);
      if (Number.isFinite(length) && length > 0.22) {
        // Direction only. The game normalizes movement to a fixed walk speed.
        x = u / length;
        z = v / length;
      }
    }
    return { x, z, run: input.down("run") };
  }
  return { enable, read };
}
