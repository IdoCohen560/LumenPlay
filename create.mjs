import { create } from "./cli/project.mjs";
import { safe } from "./cli/common.mjs";
create(safe(process.argv[2]), 42);
console.log(
  "Serve the new directory over HTTP. Edit rules.json to change the game.",
);
