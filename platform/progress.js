import { checkpoints } from "./player.js";
import { platformer } from "./platform.js";

export function openProgress(data, notice) {
  const digest = document.body.dataset.progress;
  if (!digest) throw Error("Missing gameplay digest");
  const key =
    "lumen.platform." +
    new URL(".", location.href).pathname +
    "." +
    data.saveSlot +
    "." +
    digest;
  const valid = (record) => {
    const stage = record?.stage;
    if (!Number.isInteger(stage) || stage < 0 || stage >= data.levels.length)
      return false;
    if (record.point === null) return true;
    try {
      platformer(data.levels[stage]).restoreCheckpoint(record.point);
      return true;
    } catch {
      return false;
    }
  };
  const slots = checkpoints(localStorage, key, 1, valid);
  const saved = slots.load();
  notice.textContent =
    saved && (saved.stage || saved.point)
      ? "Progress restored on this device."
      : "Saves on this device.";
  // Coalesce gameplay events and keep storage calls outside the physics loop.
  let timer, pending;
  function flush() {
    if (!pending) return;
    clearTimeout(timer);
    timer = undefined;
    const { stage, game } = pending;
    pending = undefined;
    try {
      slots.save({ stage, point: game?.saveCheckpoint() ?? null });
      notice.textContent = "Saved on this device.";
    } catch {
      notice.textContent = "Progress could not be saved.";
    }
  }
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flush();
  });
  return {
    saved,
    queue(stage, game) {
      pending = { stage, game };
      timer ??= setTimeout(flush, 200);
    },
    begin(stage) {
      pending = { stage };
      flush();
    },
  };
}
