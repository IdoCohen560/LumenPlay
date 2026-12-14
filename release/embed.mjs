import fs from "node:fs";
import path from "node:path";
import { starterFiles, publish } from "../cli/project.mjs";
import { distribution } from "../cli/runner.mjs";
import { safe, hash, version } from "../cli/common.mjs";
import { pathToFileURL } from "node:url";

// Build the same nested static paths for the automated loopback and device trials.
export async function embed(output, { manual = false } = {}) {
  const files = {
    "index.html": fs.readFileSync(new URL("host.html", import.meta.url)),
    "away.html":
      "<!doctype html><title>Away</title><p>Use Back to return to the host.</p>",
  };
  for (const name of [
    "host.js",
    "host.css",
    "device.html",
    "device.js",
    "trace.js",
  ])
    files[name] = fs.readFileSync(new URL(name, import.meta.url));
  // Automated desktop sessions scroll the frame into view themselves.
  // Bind the manual layout and visibility check to their own probe digests.
  if (manual) {
    files["host.css"] = Buffer.concat([
      files["host.css"],
      fs.readFileSync(new URL("manual.css", import.meta.url)),
    ]);
    files["device.js"] = Buffer.concat([
      files["device.js"],
      fs.readFileSync(new URL("manual.js", import.meta.url)),
    ]);
  }
  // Reuse the CLI starter and manifest builders without any temporary writes.
  for (const [name, template] of [
    ["Orchard", "collect"],
    ["Prism", "prism"],
  ]) {
    const { files: source } = starterFiles(name, 42, template);
    if (template === "collect")
      source["rules.json"] = JSON.stringify({ speed: 300, winCount: 3 });
    const site = distribution(source, "/games/" + name + "/");
    for (const [file, data] of Object.entries(site))
      files[name + "/" + file] = Buffer.from(data);
  }
  for (const [name, data] of Object.entries(files)) {
    if (!name.startsWith("Orchard/") || name.endsWith("lumen-build.json"))
      continue;
    const key = name.replace("Orchard/", "metered/");
    files[key] =
      name === "Orchard/game.js"
        ? data
            .toString()
            .replace(
              "function draw(alpha) {",
              "let drawnX; function draw(alpha) {",
            )
            .replace("c.translate(x, y);", "drawnX = x; c.translate(x, y);")
            .replace(
              "loop(update, draw)",
              "loop(update, draw, undefined, 60, sample => window.recordSample?.(sample, drawnX))",
            )
        : data;
  }
  files["fixture.json"] = JSON.stringify({
    version,
    seed: 42,
    motion: 1,
    ...(manual ? { layout: "manual" } : {}),
    game: "Orchard",
    revision: hash(files["Orchard/lumen-build.json"]),
    probe: Object.fromEntries(
      ["device.js", "device.html", "host.css", "trace.js"].map((key) => [
        key,
        hash(files[key]),
      ]),
    ),
    meter: hash(files["metered/game.js"]),
  });
  if (output)
    publish(
      safe(output),
      Object.fromEntries(
        Object.entries(files).map(([key, value]) => ["games/" + key, value]),
      ),
    );
  return files;
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const output = process.argv[2] ?? "embed-site";
  const files = await embed(output, { manual: true });
  console.log(
    JSON.stringify({
      output,
      base: "/games/",
      files: Object.keys(files).length,
    }),
  );
}
