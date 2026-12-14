// Passive capture only. No synthetic clicks, input fixes or network requests.
const target = document.querySelector("#target");
const events = [];
const secureContext = window.isSecureContext;
const subtleCrypto = Boolean(globalThis.crypto?.subtle);
document.querySelector("#origin").textContent = subtleCrypto
  ? "Asset verification API available."
  : "Web Crypto unavailable. Check HTTPS before testing asset integrity.";
let overflow = false;
function classify() {
  if (overflow) return "overflow";
  if (events.some((e) => !e.trusted)) return "untrusted";
  const types = events.map((e) => e.type);
  if (types.includes("pointercancel") || types.includes("touchcancel"))
    return "cancelled";
  if (events.some((e) => e.multiple) || new Set(types).size !== types.length)
    return "multiple";
  const start = types.indexOf("touchstart");
  const end = types.indexOf("touchend");
  const click = types.indexOf("click");
  if (start < 0) return events.length ? "no-touch-start" : "ready";
  if (end < 0) return "no-touch-end";
  if (click < 0) return "no-click";
  return start < end && end < click ? "complete" : "out-of-order";
}
function render() {
  const status = classify();
  document.querySelector("#status").textContent = status;
  document.querySelector("#report").value = JSON.stringify(
    {
      schemaVersion: 1,
      secureContext,
      subtleCrypto,
      status,
      events,
      deviceVerified: false,
    },
    null,
    2,
  );
}
for (const type of [
  "pointerdown",
  "pointerup",
  "pointercancel",
  "touchstart",
  "touchend",
  "touchcancel",
  "click",
]) {
  target.addEventListener(
    type,
    (e) => {
      if (overflow) return;
      if (events.length >= 32) overflow = true;
      else
        events.push({
          type,
          trusted: e.isTrusted,
          atMs: Math.round(e.timeStamp),
          multiple:
            (e.touches?.length ?? 0) > 1 || (e.changedTouches?.length ?? 0) > 1,
        });
      render();
    },
    { passive: true },
  );
}
render();
