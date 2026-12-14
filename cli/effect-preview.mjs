import fs from "node:fs";
import path from "node:path";
import { safe, requireValue, encode } from "./common.mjs";
import { publish } from "./project.mjs";

const entries = {
  nav: ["navigation", "behavior"],
  graph: ["effects", "shaders"],
  water: ["water", "effects"],
  volume: ["volume", "shaders"],
};
export function preview(root, v, name, config) {
  const output = v.out ?? name + "-site";
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(output), "INVALID_OUTPUT");
  if (!v["dry-run"]) {
    const files = { [name + ".json"]: encode(config) };
    for (const file of [
      "index.html",
      "preview.js",
      ...(name === "graph" ? ["compile.js"] : []),
      "style.css",
      "../LICENSE",
      ...entries[name].map((entry) => "../dist/" + entry + ".js"),
    ])
      files[path.basename(file)] = fs.readFileSync(
        new URL("../" + name + "-preview/" + file, import.meta.url),
      );
    publish(safe(path.join(root, output)), files);
  }
  return { output, dryRun: !!v["dry-run"] };
}
