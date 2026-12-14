import path from "node:path";
import fs from "node:fs";
import {
  record,
  check,
  recipeSchema,
  planRecipe,
  array,
  string,
  id,
} from "./recipe.mjs";
import { stageSchema } from "./stage.mjs";
import { read, parse, requireValue, safe, hash, fail } from "./common.mjs";
import { publish } from "./project.mjs";
import { speechTool, narrate } from "./sound.mjs";
import { atlas } from "./artwork.mjs";
import { review } from "../studio/proposal.js";
import { catalog } from "./templates.mjs";
import { loadRules } from "./rules.mjs";
import { inspect } from "../studio/document.js";
const seconds = { type: "number", minimum: 0, maximum: 120 };
const entity = record({
  id,
  transform: array({ type: "number", minimum: -16384, maximum: 16384 }, 6, 6),
  components: record({ sprite: record({ asset: id }) }),
});
entity.properties.parent = id;
export const studioSchema = record({
  schemaVersion: { const: 1 },
  title: string(80),
  license: string(160),
  sprites: recipeSchema.properties.sprites,
  scene: record({ schemaVersion: { const: 1 }, entities: array(entity, 128) }),
  sequence: stageSchema.properties.sequence,
  branches: array(record({ from: id, to: id, label: string(64) }), 32),
  probes: array(seconds, 32, 1),
});
function validate(doc) {
  check(studioSchema, doc, "");
  requireValue(
    doc.sprites.length > 0 &&
      doc.probes.every((t) => t <= doc.sequence.duration),
    "INVALID_STUDIO",
  );
  planRecipe(
    {
      schemaVersion: 1,
      provider: "local",
      license: doc.license,
      seed: 0,
      sprites: doc.sprites,
      tracks: [],
      materials: [],
      dialogue: [],
    },
    false,
  );
}
export function studio(root, v) {
  const base = parse(
    read(v.file ?? path.join(root, "studio.json"), "project"),
    "project",
  );
  validate(base);
  const revision = hash(JSON.stringify(base));
  const changes = v.changes
    ? parse(read(v.changes, "changes"), "changes")
    : { base: revision, ops: [] };

  requireValue(
    v.player || !(v.speech || v.build !== undefined || v.rules !== undefined),
    "PLAYER_REQUIRED",
    {
      remedy:
        "Use --player for game rules, speech generation and player verification.",
    },
  );
  requireValue(
    v.build === undefined || (v.out === undefined && !v["dry-run"]),
    "INVALID_BUILD_OPTIONS",
  );
  const output = v.build ?? v.out ?? (v.player ? "scene-site" : "studio-site");
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(output), "INVALID_OUTPUT");
  let doc, model, report;
  try {
    ({ doc, report } = review(base, revision, changes));
    model = inspect(doc);
  } catch (e) {
    if (e.message === "STALE_PROJECT") fail(3, "STALE_PROJECT", { revision });
    fail(2, "INVALID_STUDIO_EDIT", { reason: e.message.slice(0, 100) });
  }
  validate(doc);
  const contents = JSON.stringify(doc),
    digest = hash(contents);
  requireValue(
    !(v.cover && v.routes !== undefined) &&
      (v.rules !== undefined || (!v.cover && v.routes === undefined)),
    "INVALID_ROUTE_OPTIONS",
    { remedy: "Use --cover or --routes with --player --rules." },
  );
  const game = v.rules !== undefined ? loadRules(v.rules, doc, v) : null;
  const lines = game
    ? game.data.states.map((s) => ({ text: s.text, audio: s.id, duration: 60 }))
    : doc.sequence.lines;
  if (v.speech)
    requireValue(lines.length > 0 && lines.length <= 16, "SPEECH_LINE_LIMIT", {
      minimum: 1,
      maximum: 16,
    });
  const tool = v.speech ? speechTool() : null;
  const result = {
    ...(game ? { game: game.report } : {}),
    mode: game ? "game" : v.player ? "player" : "editor",
    speech: tool
      ? {
          provider: "flite-slt",
          executableHash: tool.digest,
          costUSD: 0,
          lines: lines.length,
        }
      : null,
    output,
    dryRun: !!v["dry-run"],
    revision,
    digest,
    edits: changes.ops.length,
    review: report,
    entities: doc.scene.entities.map((e) => ({
      id: e.id,
      parent: e.parent ?? null,
      world: model.world.matrix(e.id),
    })),
    samples: doc.probes.map(model.sample),
  };
  if (!result.dryRun) {
    const files = { "project.json": contents };
    const common = [
      ...(game ? [] : ["style.css"]),
      "studio/document.js",
      "studio/render.js",
      ...(game
        ? ["studio/game.js", "studio/rules.js", "studio/game.css"]
        : ["studio/player.js"]),
      ...(game?.progress ? ["studio/progress.js", "dist/player.js"] : []),
      "dist/scene.js",
      "dist/cinema.js",
      "LICENSE",
    ];
    for (const file of [
      ...common,
      ...(v.player
        ? ["index.html"]
        : [
            "index.html",
            "play.html",
            "studio/proposal.js",
            "studio/json.js",
            "studio/editor.js",
          ]),
    ]) {
      const source =
        v.player && file === "index.html"
          ? game
            ? "studio/game.html"
            : "studio/play.html"
          : file.includes("/") || file === "LICENSE"
            ? file
            : "studio/" + file;
      files[file] = fs.readFileSync(new URL("../" + source, import.meta.url));
    }
    if (game) files["rules.json"] = JSON.stringify(game.data);
    if (game?.report.hotspots)
      files["studio/game.css"] += hotspotCSS(game.data.actions);
    if (!v.player) {
      files["templates.json"] = JSON.stringify(catalog);
      files["revision.json"] = JSON.stringify(digest);
      files["studio/zip.js"] = fs.readFileSync(
        new URL("../node_modules/fflate/esm/browser.js", import.meta.url),
      );
      files["fflate-LICENSE.txt"] = fs.readFileSync(
        new URL("../node_modules/fflate/LICENSE", import.meta.url),
      );
    }
    if (tool) {
      files["index.html"] = files["index.html"]
        .toString()
        .replace('<body class="player">', '<body class="player" data-voice>');
      if (!game)
        files["studio/voice.js"] = fs.readFileSync(
          new URL("../studio/voice.js", import.meta.url),
        );
      result.speech.cues = lines.map((line, i) => {
        const { duration, peak, wav } = narrate(tool, line.text);
        requireValue(duration <= line.duration, "SPEECH_TOO_LONG", {
          pointer: "/sequence/lines/" + i + "/duration",
          duration,
          available: line.duration,
          remedy:
            "Shorten the text or extend the cue without overlapping the next line.",
        });
        files["voice/" + line.audio + ".wav"] = wav;
        return { id: line.audio, duration, peak, hash: hash(wav) };
      });
    }
    if (game?.progress) {
      files["progress.json"] = JSON.stringify(game.progress);
      files["index.html"] = files["index.html"]
        .toString()
        .replace(
          '<body class="player"',
          '<body class="player" data-progress="' + game.progress.digest + '"',
        );
    }
    for (const sprite of doc.sprites)
      files["art/" + sprite.id + ".png"] = atlas(sprite).image;
    const dest = safe(path.join(root, output));
    result.files = Object.keys(files).length;
    result.bytes = Object.values(files).reduce(
      (sum, data) => sum + Buffer.byteLength(data),
      0,
    );
    result.siteHash = hash(
      JSON.stringify(
        Object.keys(files)
          .sort()
          .map((name) => [name, hash(files[name])]),
      ),
    );
    if (v.build !== undefined)
      return import("./studio-check.mjs").then(async ({ checkPlayer }) => ({
        ...result,
        verification: await checkPlayer(dest, files, doc, result, v.observe),
      }));
    publish(dest, files);
  }
  return result;
}
const number = (minimum, maximum) => ({ type: "number", minimum, maximum });
const integer = (minimum, maximum) => ({ type: "integer", minimum, maximum });
const edit = (op, properties) => record({ op: { const: op }, ...properties });
export const proposalSchema = record({
  base: string(71, "^sha256:[0-9a-f]{64}$"),
  ops: array(
    {
      oneOf: [
        edit("place", {
          id,
          asset: id,
          x: number(-2048, 2048),
          y: number(-2048, 2048),
        }),
        edit("transform", { id, matrix: entity.properties.transform }),
        edit("remove", { id }),
        edit("parent", { id, parent: { oneOf: [id, { type: "null" }] } }),
        edit("key", {
          at: seconds,
          camera: array(number(-100, 100), 3, 3),
          light: number(0, 10),
          pose: number(-1, 1),
          cut: { type: "boolean" },
        }),
        edit("line", {
          id,
          text: string(180),
          at: seconds,
          duration: number(0.05, 60),
        }),
        edit("branch", { from: id, to: id, label: string(64) }),
      ],
    },
    128,
  ),
});
proposalSchema.properties.sources = array(
  record({
    start: integer(0, 127),
    count: integer(1, 128),
    author: string(80),
    summary: string(240),
    costUsdMicros: { oneOf: [integer(0, 1e12), { type: "null" }] },
  }),
  128,
);

// Generate only selectors from validated IDs and numeric coordinates. A pseudo-
// element gives the existing button a second hit area without a second tab stop.
function hotspotCSS(actions) {
  const css = fs.readFileSync(
    new URL("../studio/hotspots.css", import.meta.url),
    "utf8",
  );
  const positions = actions
    .filter((a) => a.hotspot)
    .map(({ id, hotspot }) => {
      const left = ((100 * hotspot.x) / 960).toFixed(5);
      const top = ((100 * (hotspot.y - 540)) / 960).toFixed(5);
      return `nav button[data-action="${id}"]::after {
  content: attr(aria-keyshortcuts);
  content: attr(aria-keyshortcuts) / "";
  left: ${left}%;
  top: ${top}cqw;
}`;
    });
  return `\n${css}@container (min-width: 300px) {\n${positions.join("\n")}\n}\n`;
}
