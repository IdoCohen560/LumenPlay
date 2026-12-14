// Browser storage is untrusted. Restore only a turn the compiler reached.
import { checkpoints } from "../dist/player.js";

export async function openProgress(rules, status) {
  const res = await fetch("progress.json", {
    redirect: "error",
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw Error("Progress table unavailable");
  const { digest, rows } = await res.json();
  if (!digest || digest !== document.body.dataset.progress)
    throw Error("Stale progress table");
  const key =
    "lumen.turns." +
    new URL(".", location.href).pathname +
    "." +
    rules.saveSlot +
    "." +
    digest;
  const states = new Set(rows.map((row) => JSON.stringify(row)));
  const valid = (row) =>
    Array.isArray(row) &&
    row.length === rules.meters.length + 1 &&
    typeof row[0] === "string" &&
    row[0].length <= 32 &&
    row.slice(1).every(Number.isSafeInteger) &&
    states.has(JSON.stringify(row));
  const slots = checkpoints(localStorage, key, 1, valid);
  const saved = slots.load();
  const turn = saved
    ? {
        state: saved[0],
        values: Object.fromEntries(
          rules.meters.map((m, i) => [m.id, saved[i + 1]]),
        ),
      }
    : undefined;
  status.textContent =
    turn && JSON.stringify(saved) !== JSON.stringify(rows[0])
      ? "Progress restored on this device."
      : "Saves on this device.";
  return {
    turn,
    save(next) {
      try {
        slots.save([next.state, ...rules.meters.map((m) => next.values[m.id])]);
        status.textContent = "Saved on this device.";
      } catch {
        status.textContent = "Progress could not be saved. You can still play.";
      }
    },
  };
}
