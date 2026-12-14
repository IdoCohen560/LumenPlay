import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { fail, hash, read, safe } from "./common.mjs";
import { publish } from "./project.mjs";

// Reviewed authoring inputs only. Do not copy local drafts from the checkout.
const names = [
  "audio.json",
  "bellrise-routes.json",
  "bellrise-score.json",
  "bellrise-shots.json",
  "bellrise-skin.json",
  "bellrise.json",
  "collect-replay.json",
  "courier.json",
  "crossing-edits.json",
  "crossing-routes.json",
  "crossing.json",
  "firefly.json",
  "forest.json",
  "gallery.json",
  "graph.json",
  "grove.json",
  "level.json",
  "nav.json",
  "network.json",
  "orbits.js",
  "physics.json",
  "post.json",
  "prism-replay.json",
  "radio.json",
  "spray.json",
  "stage.json",
  "stride.bvh",
  "studio.json",
  "tiles.json",
  "voices.json",
  "volume.json",
  "water.json",
];
export function examples(root, options) {
  const output = options.out ?? "recipes";
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(output)) fail(4, "INVALID_OUTPUT");
  const dest = safe(path.join(root, output));
  if (fs.existsSync(dest))
    fail(3, "DESTINATION_EXISTS", {
      remedy: "Choose a fresh --out name to preserve existing edits.",
    });
  const files = {};
  const entries = names.map((name) => {
    const contents = read(
      fileURLToPath(new URL("../recipes/" + name, import.meta.url)),
      name,
    );
    files[name] = contents;
    return { name, bytes: Buffer.byteLength(contents), hash: hash(contents) };
  });
  const dryRun = !!options["dry-run"];
  if (!dryRun) publish(dest, files);
  return { output, dryRun, entries };
}
