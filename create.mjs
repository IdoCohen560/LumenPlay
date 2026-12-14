import { mkdir, copyFile } from "node:fs/promises";
import { join } from "node:path";
const dest = process.argv[2];
if (!dest) throw Error("Supply a new directory name");
await mkdir(dest);
await mkdir(join(dest, "engine"));
for (const [from, to] of [
  ["starter/index.html", "index.html"],
  ["starter/game.js", "game.js"],
  ["demo/style.css", "style.css"],
  ["LICENSE", "engine/LICENSE"],
  ["dist/index.js", "engine/index.js"],
  ["dist/world.js", "engine/world.js"],
]) {
  await copyFile(new URL(from, import.meta.url), join(dest, to));
}
console.log(
  "Serve the new directory over HTTP. Edit game.js to change the rules.",
);
