import { transport } from "../dist/cinema.js";

// Schedule only the selected route. A prompt can finish speaking while
// the animation waits for a decision, but no later line is queued.
export function narration(project, pause, resume) {
  const button = document.getElementById("voice");
  const notice = document.getElementById("voiceState");
  const buffers = new Map();
  const prompts = new Set(project.branches.map((b) => b.from));
  let context,
    clock,
    enabled = false,
    loaded = false;
  button.hidden = false;
  function stop() {
    clock?.dispose();
    clock = undefined;
  }
  function unavailable() {
    stop();
    enabled = false;
    button.textContent = "Enable voice";
    button.setAttribute("aria-pressed", "false");
    notice.textContent = "Voice unavailable. Captions remain on.";
  }
  async function load(line) {
    if (!/^[a-z][a-z0-9_-]{0,31}$/.test(line.audio)) return;
    const response = await fetch("voice/" + line.audio + ".wav", {
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw Error("missing clip");
    buffers.set(
      line.audio,
      await context.decodeAudioData(await response.arrayBuffer()),
    );
  }
  button.onclick = async () => {
    if (enabled) {
      enabled = false;
      stop();
      button.textContent = "Enable voice";
      button.setAttribute("aria-pressed", "false");
      notice.textContent = "Captions only";
      return;
    }
    const prior = pause();
    button.disabled = true;
    notice.textContent = "Preparing voice";
    try {
      context ??= new AudioContext();
      await context.resume();
      if (!loaded) {
        await Promise.allSettled(project.sequence.lines.map(load));
        loaded = buffers.size === project.sequence.lines.length;
      }
      if (!buffers.size || context.state !== "running")
        throw Error("audio unavailable");
      enabled = true;
      button.textContent = "Mute voice";
      button.setAttribute("aria-pressed", "true");
      notice.textContent = loaded
        ? "Voice ready"
        : "Some lines use captions only";
    } catch {
      unavailable();
    } finally {
      button.disabled = false;
      if (!document.hidden) resume(prior);
    }
  };
  addEventListener("pagehide", (e) => {
    stop();
    if (!e.persisted) context?.close();
  });
  return {
    stop,
    play(time) {
      stop();
      if (!enabled) return;
      if (context.state !== "running") return unavailable();
      const clips = new Map();
      for (const line of project.sequence.lines) {
        if (line.at + line.duration <= time) continue;
        if (buffers.has(line.audio))
          clips.set(line.audio, buffers.get(line.audio));
        if (prompts.has(line.audio)) break;
      }
      try {
        clock = transport(context, project.sequence, clips);
        clock.seek(time);
        clock.play();
      } catch {
        unavailable();
      }
    },
    time() {
      if (!clock) return;
      if (context.state !== "running") return unavailable();
      return clock.read().time;
    },
  };
}
