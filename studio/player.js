import { viewport } from "./render.js";
const voice = document.body.hasAttribute("data-voice")
  ? (await import("./voice.js")).narration
  : undefined;
await viewport(voice);
