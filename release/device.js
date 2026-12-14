import { analyze, duration } from "./trace.js";
const $ = (q) => document.querySelector(q);
const form = $("form"),
  status = $("output");
const fixture = await (await fetch("./fixture.json")).json();
let running, report;
function stop(reason) {
  if (!running) return;
  const { frame, trace, events, observer } = running;
  events.abort();
  observer?.disconnect();
  running = null;
  frame.remove();
  $("#cancel").disabled = true;
  for (const el of form.elements) el.disabled = false;
  if (reason) trace.interruptions.push(reason);
  report = trace;
  $("#save").disabled = false;
  const data = trace.samples.length ? analyze(trace) : null;
  status.textContent = reason
    ? "Interrupted · " + reason
    : "Finished · " + data.frames + " frames";
  $("pre").textContent = JSON.stringify(
    {
      firstControllableMs: trace.firstControllableMs,
      transferBytes: trace.transferBytes,
      interruptions: trace.interruptions,
      ...data,
      hitchIndices: undefined,
    },
    null,
    2,
  );
}
$("#cancel").onclick = () => stop("operator");
$("#save").onclick = () => {
  const a = document.createElement("a");
  a.download =
    "orchard-" +
    report.profile.run +
    "-" +
    report.profile.cache +
    "-" +
    Date.now() +
    ".json";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(report)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
};
form.onsubmit = (event) => {
  event.preventDefault();
  if (running || document.hidden) return;
  const options = Object.fromEntries(new FormData(form));
  const { warmup, record } = duration(options.run);
  const trace = {
    schemaVersion: 1,
    fixture,
    started: new Date().toISOString(),
    profile: {
      ...options,
      hz: Number(options.hz),
      ua: navigator.userAgent,
      viewport: [innerWidth, innerHeight],
      dpr: devicePixelRatio,
      renderer: "canvas2d",
      gpu: options.gpu || "unknown",
      refreshHz: Number(options.refreshHz) || null,
      quality: "standard",
      reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    },
    firstControllableMs: null,
    transferBytes: null,
    drawCallsPerGameFrame: null,
    residentCanvases: null,
    mediaDecodeMs: null,
    longTasks: null,
    inputToNextFrameMs: [],
    motion: options.meter === "on" ? [] : null,
    samples: [],
    interruptions: [],
  };
  for (const el of form.elements) el.disabled = true;
  $("#cancel").disabled = false;
  $("#save").disabled = true;
  $("pre").textContent = "";
  const frame = document.createElement("iframe"),
    events = new AbortController();
  const context = (running = { trace, frame, events });
  const { signal } = events;
  const started = performance.now();
  status.textContent = "Loading";
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) stop("hidden");
    },
    { signal },
  );
  window.addEventListener("resize", () => stop("resized"), { signal });
  const timer = setTimeout(() => stop("timeout"), warmup + record + 60000);
  signal.addEventListener("abort", () => clearTimeout(timer));
  frame.title = "Automatic Orchard run";
  frame.src =
    options.meter === "on" ? "./metered/index.html" : "./Orchard/index.html";
  frame.onload = function ready() {
    if (context !== running) return;
    const win = frame.contentWindow,
      doc = win.document,
      canvas = doc.querySelector("canvas");
    if (!canvas || doc.querySelector("span")?.textContent !== "0 / 3") {
      if (performance.now() - started > 15000) stop("load failed");
      else requestAnimationFrame(ready);
      return;
    }
    trace.profile.gameViewport = [win.innerWidth, win.innerHeight];
    const entries = [
      ...win.performance.getEntriesByType("navigation"),
      ...win.performance.getEntriesByType("resource"),
    ];
    trace.transferBytes = entries.every((e) => Number.isFinite(e.transferSize))
      ? entries.reduce((total, e) => total + e.transferSize, 0)
      : null;
    if (win.PerformanceObserver?.supportedEntryTypes.includes("longtask")) {
      trace.longTasks = [];
      const observer = (context.observer = new win.PerformanceObserver(
        (list) => {
          for (const entry of list.getEntries())
            trace.longTasks.push([entry.startTime, entry.duration]);
        },
      ));
      observer.observe({ type: "longtask", buffered: true });
    }
    let start,
      previous,
      direction,
      pressed,
      motion,
      elapsed = 0,
      shown = -1;
    function submit(now, metrics, drawnX) {
      if (context !== running) return;
      if (start === undefined) {
        start = now;
        trace.firstControllableMs = performance.now() - started;
      }
      if (pressed !== undefined) {
        trace.inputToNextFrameMs.push(performance.now() - pressed);
        pressed = undefined;
      }
      // A reversal can take multiple frames because simulation and drawing
      // interpolate. Compare adjacent submitted positions, including holds.
      if (motion && motion.delay === null) {
        if ((drawnX - motion.from) * motion.sign > 0) {
          motion.to = drawnX;
          motion.delay = performance.now() - motion.start;
        } else motion.from = drawnX;
      }
      const next =
        Math.floor((now - start) / 800) % 2 ? "ArrowLeft" : "ArrowRight";
      if (direction !== next) {
        if (direction)
          canvas.dispatchEvent(
            new win.KeyboardEvent("keyup", { code: direction }),
          );
        // Only report complete holds. The last may be cut off by the timer.
        if (motion)
          trace.motion.push([
            motion.sign,
            motion.from,
            motion.to,
            motion.delay,
          ]);
        pressed = performance.now();
        if (metrics)
          motion = {
            sign: next === "ArrowRight" ? 1 : -1,
            from: drawnX,
            to: null,
            delay: null,
            start: pressed,
          };
        canvas.dispatchEvent(new win.KeyboardEvent("keydown", { code: next }));
        direction = next;
      }
      if (now - start >= warmup) {
        if (previous !== undefined) {
          const ms = now - previous;
          trace.samples.push(
            metrics
              ? [ms, metrics.updateMs, metrics.drawMs, metrics.droppedMs]
              : [ms],
          );
          elapsed += ms;
        }
        previous = now;
      }
      const second = Math.floor((now - start) / 1000);
      if (second !== shown) {
        shown = second;
        status.textContent =
          now - start < warmup
            ? "Warming up"
            : "Recording · " +
              Math.floor(elapsed / 1000) +
              " / " +
              record / 1000 +
              " s";
        if (doc.querySelector("span").textContent !== "0 / 3") {
          stop("route changed");
          return;
        }
      }
      if (elapsed >= record) stop();
    }
    if (options.meter === "on") {
      let time = 0;
      win.recordSample = (s, drawnX) => {
        time += s.elapsedMs;
        submit(time, s, drawnX);
      };
    } else {
      function next(now) {
        submit(now);
        if (context === running) win.requestAnimationFrame(next);
      }
      win.requestAnimationFrame(next);
    }
  };
  $("#fixture").replaceChildren(frame);
};
