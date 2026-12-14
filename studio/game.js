import { viewport, button, read, $ } from "./render.js";
import { gameRules } from "./rules.js";

async function boot() {
  const rules = JSON.parse(new TextDecoder().decode(await read("rules.json")));
  const game = gameRules(rules);
  const view = await viewport(undefined, true);
  const body = document.body;
  const nav = document.querySelector("nav");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  document.querySelector("h1").textContent = view.project.title;
  let progress;
  if (rules.saveSlot) {
    const status = document.createElement("small");
    status.id = "progress";
    status.setAttribute("role", "status");
    $("notice").after(status);
    try {
      const { openProgress } = await import("./progress.js");
      progress = await openProgress(rules, status);
    } catch {
      status.textContent = "Local saves unavailable. You can still play.";
    }
  }
  let turn = progress?.turn ?? game.initial(),
    enabled = false,
    speech,
    animation,
    idle,
    previous,
    pose,
    transition = 0,
    last = -Infinity;
  const voice = $("voice");
  voice.hidden = !body.hasAttribute("data-voice");
  function silence() {
    speech?.pause();
    speech = undefined;
  }
  function narrate() {
    silence();
    $("notice").textContent = "";
    if (!enabled || document.hidden) return;
    const clip = (speech = new Audio("voice/" + turn.state + ".wav"));
    clip.play().catch(() => {
      if (clip === speech)
        $("notice").textContent = "Voice unavailable. Read the text above.";
    });
  }
  voice.onclick = () => {
    enabled = !enabled;
    voice.textContent = enabled ? "Voice on" : "Voice off";
    voice.setAttribute("aria-pressed", String(enabled));
    narrate();
  };
  function stopDrawing() {
    clearTimeout(idle);
    cancelAnimationFrame(animation);
  }
  function draw(now) {
    stopDrawing();
    const state = game.state(turn);
    const t = reduced.matches
      ? 1
      : Math.min(1, Math.max(0, (now - transition) / 480));
    if (previous) {
      const blend = t * t * (3 - 2 * t);
      const mix = (a, b) => a + (b - a) * blend;
      const positions = state.positions.map((p) => {
        const prior = previous.positions.find((v) => v.entity === p.entity);
        return prior
          ? { entity: p.entity, x: mix(prior.x, p.x), y: mix(prior.y, p.y) }
          : p;
      });
      pose = { ...state, at: mix(previous.at, state.at), positions };
      view.show(pose, now / 1000);
      if (t === 1) previous = undefined;
    } else if (now - last >= 1000 / fps) {
      view.draw(now / 1000);
      last = now;
    }
    if (document.hidden || reduced.matches) return;
    if (previous || fps >= 30) animation = requestAnimationFrame(draw);
    else if (fps)
      idle = setTimeout(
        () => {
          animation = requestAnimationFrame(draw);
        },
        Math.max(0, 1000 / fps - (now - last) - 8),
      );
  }
  const fps = Math.min(
    60,
    Math.max(
      0,
      ...view.project.sprites
        .filter((s) => s.frames.length > 1)
        .map((s) => s.fps),
    ),
  );
  function display(focus = false) {
    const state = game.state(turn);
    body.dataset.state = turn.state;
    body.dataset.outcome = state.outcome;
    body.dataset.values = JSON.stringify(turn.values);
    $("meters").replaceChildren(
      ...rules.meters.map((m) => {
        const span = document.createElement("span"),
          value = document.createElement("b");
        value.textContent = turn.values[m.id] + " / " + m.max;
        span.append(m.label, value);
        return span;
      }),
    );
    document.querySelector("h2").textContent = state.title;
    $("message").textContent = state.text;
    nav.replaceChildren(
      ...game.options(turn).map((a, i) => {
        const el = button(a.label, () => {
          previous = pose;
          transition = performance.now();
          turn = game.move(turn, a.id);
          progress?.save(turn);
          display(true);
        });
        el.dataset.action = a.id;
        el.setAttribute("aria-keyshortcuts", String(i + 1));
        const key = document.createElement("kbd");
        key.textContent = i + 1;
        key.setAttribute("aria-hidden", "true");
        el.prepend(key);
        return el;
      }),
    );
    if (state.outcome !== "play") nav.append(button("Play again", reset));
    if (focus) nav.firstElementChild.focus({ preventScroll: true });
    if (!previous) {
      pose = state;
      view.show(state);
    }
    draw(performance.now());
    narrate();
  }
  function reset() {
    turn = game.initial();
    progress?.save(turn);
    previous = undefined;
    display(true);
  }
  $("reset").onclick = reset;
  document.addEventListener("keydown", (event) => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.repeat ||
      !/^[1-9]$/.test(event.key)
    )
      return;
    nav.children[Number(event.key) - 1]?.click();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      silence();
      stopDrawing();
    } else draw(performance.now());
  });
  reduced.addEventListener("change", () => draw(performance.now()));
  addEventListener("pagehide", () => {
    silence();
    stopDrawing();
  });
  addEventListener("pageshow", () => draw(performance.now()));
  display();
}
boot().catch(() => {
  $("message").textContent = "Scene unavailable. Check the game export.";
  document.body.dataset.error = "load";
});
