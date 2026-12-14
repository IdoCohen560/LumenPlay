const host = document.querySelector("main");
function mountGames() {
  const games = ["Orchard", "Prism"].map((name) => {
    const frame = document.createElement("iframe");
    frame.title = name;
    frame.src = "./" + name + "/index.html";
    return frame;
  });
  host.replaceChildren(...games);
  return games;
}
document.querySelector("#mount").onclick = () => {
  batch.disabled = true;
  mountGames();
  document.querySelector("input").focus();
};
document.querySelector("#remove").onclick = () => {
  host.replaceChildren();
  batch.disabled = completed === 20 || failed;
};

const batch = document.querySelector("#batch");
const stop = document.querySelector("#stop");
const progress = document.querySelector("#progress");
const manual = document.querySelectorAll("#mount, #remove");
let warmed = false;
let completed = 0;
let active = false;
let failed = false;

// Use one set of DOM methods throughout the measurement. Reading methods
// from each new child realm introduces variable browser code allocations.
// Never retain child nodes or documents between cycles.
const select = Function.call.bind(Document.prototype.querySelector);
const content = Function.call.bind(
  Object.getOwnPropertyDescriptor(Node.prototype, "textContent").get,
);
const attribute = Function.call.bind(Element.prototype.getAttribute);
async function cycle() {
  const [orchard, prism] = mountGames();
  const start = performance.now();
  while (active) {
    if (performance.now() - start > 15000)
      throw Error("Games did not become ready within 15 seconds.");
    const orchardDoc = orchard.contentDocument,
      prismDoc = prism.contentDocument;
    const score = orchardDoc && select(orchardDoc, "header span");
    if (
      score &&
      content(score) === "0 / 3" &&
      prismDoc &&
      select(prismDoc, "canvas[data-state]")
    ) {
      const audio = select(prismDoc, "#audio");
      if (!audio || attribute(audio, "aria-pressed") !== "false")
        throw Error("Prism did not start muted.");
      // Allow the newly initialized games to render before removal.
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  host.replaceChildren();
  if (!active) throw Error("Interrupted.");
  if (window.frames.length !== 0) throw Error("A game frame remained.");
}

function interrupt() {
  if (!active) return;
  active = false;
  host.replaceChildren();
}
stop.onclick = interrupt;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) interrupt();
});
window.addEventListener("pagehide", interrupt);

batch.onclick = async () => {
  if (batch.disabled || document.hidden) return;
  active = true;
  batch.disabled = true;
  stop.disabled = false;
  for (const button of manual) button.disabled = true;
  try {
    if (!warmed) {
      progress.textContent = "Warming up both games";
      await cycle();
      warmed = true;
      batch.textContent = "Run 5 cycles";
      batch.disabled = false;
      progress.textContent =
        "0 / 20 · Record baseline memory and listeners now.";
      return;
    }
    for (let i = 0; i < 5; i++) {
      progress.textContent = "Running cycle " + (completed + 1) + " of 20";
      await cycle();
      completed++;
    }
    progress.textContent =
      completed + " / 20 · Record memory and listeners now.";
    batch.disabled = completed === 20;
  } catch (error) {
    failed = true;
    progress.textContent =
      completed + " / 20 · " + error.message + " Reload to restart.";
  } finally {
    active = false;
    host.replaceChildren();
    stop.disabled = true;
    for (const button of manual) button.disabled = !failed && completed < 20;
  }
};
