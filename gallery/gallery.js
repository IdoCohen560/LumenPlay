import { gameSlot } from "./embed.js";
const $ = (s) => document.querySelector(s);
const dialog = $("dialog"),
  slot = gameSlot($("#slot"));
let active, launcher;
function play(game) {
  const frame = slot.open("games/" + game.id, game.title);
  // Escape inside an iframe does not bubble to the host dialog.
  frame.addEventListener("load", () => {
    frame.contentDocument?.addEventListener("keydown", (event) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !event.isComposing &&
        slot.frame === frame
      ) {
        event.preventDefault();
        dialog.close();
      }
    });
  });
  active = game;
  $("#name").textContent = game.title;
  if (!dialog.open) dialog.showModal();
  slot.frame.focus();
}
$("#restart").onclick = () => play(active);
$("#back").onclick = () => dialog.close();
dialog.onclose = () => {
  if (!dialog.open) {
    slot.close();
    active = undefined;
    launcher?.focus({ preventScroll: true });
    launcher = undefined;
  }
};
function element(type, text) {
  const el = document.createElement(type);
  if (text !== undefined) el.textContent = text;
  return el;
}
function draw({ title, games, covers }) {
  document.title = $("h1").textContent = title;
  const cards = games.map((game, i) => {
    const item = element("article");
    const button = element("button");
    button.setAttribute("aria-label", "Play " + game.title);
    button.setAttribute("aria-haspopup", "dialog");
    const art = element("span");
    art.className = "art";
    if (covers) {
      const img = element("img");
      img.alt = "";
      img.loading = "lazy";
      img.src = "./covers/" + game.id + ".png";
      art.append(img);
    } else {
      const glyph = element("span", String(i + 1).padStart(2, "0"));
      glyph.setAttribute("aria-hidden", "true");
      art.append(glyph);
    }
    const line = element("span");
    line.className = "line";
    line.append(element("strong", game.title), element("span", "▶"));
    button.append(art, element("small", game.genre), line);
    button.onclick = () => {
      launcher = button;
      play(game);
    };
    item.append(button, element("p", game.description));
    $("#games").append(item);
    return item;
  });
  const choices = [null, ...new Set(games.map((g) => g.genre))];
  const filters = choices.map((genre) => {
    const button = element("button", genre ?? "All games");
    button.onclick = () => {
      let total = 0;
      cards.forEach((card, i) => {
        card.hidden = genre !== null && games[i].genre !== genre;
        if (!card.hidden) total++;
      });
      for (const b of filters)
        b.setAttribute("aria-pressed", String(b === button));
      $("#count").textContent = total + (total === 1 ? " game" : " games");
    };
    $("#filters").append(button);
    return button;
  });
  filters[0].click();
  $("#filters").hidden = choices.length < 3;
}
try {
  const r = await fetch("./collection.json", {
    credentials: "omit",
    redirect: "error",
  });
  if (!r.ok) throw Error();
  draw(await r.json());
} catch {
  $("h1").textContent = "Could not load this collection.";
}
