import { conversation } from "./dialogue.js";
import { soundstage } from "./audio.js";
const script = await (await fetch("./script.json")).json();
const get = (s) => document.querySelector(s);
const language = get("#locale"),
  notice = get("#notice"),
  sound = get("#sound");
const storage = "lumen.dialogue." + script.revision;
for (const lang of new Set(script.lines.map((l) => l.locale)))
  language.add(new Option(lang, lang));
let session = conversation(script),
  ctx,
  mix,
  voice,
  music,
  serial = 0;
async function decode(id) {
  if (!/^[a-z][a-z0-9_-]{0,55}$/.test(id)) throw Error("id");
  const response = await fetch("./audio/" + id + ".wav", {
    redirect: "error",
    credentials: "omit",
  });
  if (!response.ok) throw Error("missing");
  return ctx.decodeAudioData(await response.arrayBuffer());
}
async function speak(line, key) {
  sound.textContent = "Loading voice";
  try {
    const buffer = await decode(line.audio);
    if (key !== serial) return;
    voice = mix.play(buffer, "speech");
    sound.textContent = "Voice";
  } catch {
    if (key === serial) sound.textContent = "Captions only";
  }
}
function render() {
  const key = ++serial;
  voice?.stop();
  voice = undefined;
  const line = session.view();
  language.value = session.save().locale;
  get("article").lang = line.locale;
  get("h1").textContent = line.speaker;
  get("#caption").textContent = line.text;
  get("#node").textContent = line.id;
  get("output").textContent = "Flags · " + (line.flags.join(", ") || "none");
  sound.textContent = line.skipped
    ? "Skipped"
    : line.audio
      ? "Voice ready"
      : "Captions only";
  get("#skip").disabled = !line.audio;
  get("nav").replaceChildren(
    ...line.choices.map((choice) => {
      const button = document.createElement("button");
      button.textContent = choice.label;
      button.onclick = () => {
        session.choose(choice.id);
        notice.textContent = "";
        render();
        get("nav button, #reset")?.focus();
      };
      return button;
    }),
  );
  if (!line.choices.length)
    get("nav").textContent =
      line.locale === "es" ? "Fin de la conversación" : "End of dialogue";
  if (mix && line.audio) speak(line, key);
}
language.onchange = () => {
  session.language(language.value);
  render();
};
get("#listen").onclick = async () => {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      mix = soundstage(ctx, 4);
      mix.volume("music", 0.33);
    }
    await mix.resume();
    render();
    const track = Object.keys(script.tracks).find(
      (id) => script.tracks[id].loop,
    );
    if (track && !music) {
      const buffer = await decode(track);
      if (!music) {
        music = ctx.createBufferSource();
        music.buffer = buffer;
        music.loop = true;
        music.connect(mix.buses.music);
        music.start();
      }
    }
  } catch {
    notice.textContent = "Audio unavailable. Captions remain active.";
  }
};
get("#skip").onclick = () => {
  session.skip();
  render();
};
get("#reset").onclick = () => {
  session = conversation(script);
  notice.textContent = "";
  render();
};
get("#save").onclick = () => {
  try {
    localStorage.setItem(storage, JSON.stringify(session.save()));
    notice.textContent = "Saved";
  } catch {
    notice.textContent = "Storage unavailable";
  }
};
get("#restore").onclick = () => {
  try {
    const raw = localStorage.getItem(storage);
    if (!raw || raw.length > 16384) throw Error();
    session = conversation(script, JSON.parse(raw));
    render();
    notice.textContent = "Restored";
  } catch {
    notice.textContent = "No valid save";
  }
};
addEventListener("pagehide", (e) => {
  if (!e.persisted) {
    serial++;
    music?.stop();
    mix?.dispose();
    ctx?.close();
  }
});
render();
