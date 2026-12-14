import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { read, parse, safe, requireValue, encode, hash } from "./common.mjs";
import {
  record,
  array,
  id,
  string,
  check,
  recipeSchema,
  planRecipe,
  voiceId,
} from "./recipe.mjs";
import { publish } from "./project.mjs";
import { generate } from "./generate.mjs";
import { conversation } from "../dist/dialogue.js";
const locale = recipeSchema.properties.dialogue.items.properties.locale;
export const dialogueSchema = record({
  schemaVersion: { const: 1 },
  start: id,
  locale,
  media: recipeSchema,
  nodes: array(
    record({
      id,
      choices: array(
        record({
          id,
          to: id,
          requires: array(id, 8),
          sets: array(id, 8),
          labels: {
            type: "object",
            minProperties: 1,
            propertyNames: locale,
            additionalProperties: string(96),
          },
        }),
        8,
      ),
    }),
    16,
    1,
  ),
});
function inspect(config, revision) {
  const { nodes, start, locale, media } = config;
  const ids = new Set(nodes.map((n) => n.id));
  requireValue(ids.size === nodes.length && ids.has(start), "INVALID_GRAPH");
  const lines = media.dialogue;
  requireValue(
    lines.every((l) => ids.has(l.id)),
    "ORPHAN_LINE",
  );
  for (const node of nodes) {
    requireValue(
      lines.some((l) => l.id === node.id && l.locale === locale),
      "MISSING_TRANSLATION",
      { node: node.id },
    );
    requireValue(
      new Set(node.choices.map((c) => c.id)).size === node.choices.length,
      "DUPLICATE_CHOICE",
      { node: node.id },
    );
    for (const c of node.choices)
      requireValue(
        ids.has(c.to) && Object.hasOwn(c.labels, locale),
        "INVALID_CHOICE",
        { node: node.id, choice: c.id },
      );
  }
  const graph = { nodes, start, locale, revision, lines };
  const queue = [undefined],
    states = new Set(),
    reachable = new Set(),
    used = new Set();
  const parents = new Map(),
    complete = new Set();
  for (const bookmark of queue) {
    const session = conversation(graph, bookmark);
    const { id, flags, choices } = session.view();
    const key = JSON.stringify([id, flags]);
    if (states.has(key)) continue;
    states.add(key);
    requireValue(
      states.size <= 512 && (!bookmark || bookmark.history.length < 256),
      "GRAPH_LIMIT",
    );
    reachable.add(id);
    if (!choices.length) {
      requireValue(
        !nodes.find((n) => n.id === id).choices.length,
        "LOCKED_BRANCH",
        { node: id },
      );
      complete.add(key);
    }
    for (const c of choices) {
      used.add(id + "/" + c.id);
      const next = conversation(graph, bookmark);
      next.choose(c.id);
      const child = next.view();
      const target = JSON.stringify([child.id, child.flags]);
      if (!parents.has(target)) parents.set(target, new Set());
      parents.get(target).add(key);
      queue.push(next.save());
    }
  }
  const endings = complete.size;
  requireValue(endings > 0, "NO_ENDING");
  for (const key of complete)
    for (const parent of parents.get(key) ?? []) complete.add(parent);
  requireValue(complete.size === states.size, "TRAPPED_BRANCH");
  requireValue(
    reachable.size === nodes.length &&
      used.size === nodes.reduce((s, n) => s + n.choices.length, 0),
    "UNREACHABLE_BRANCH",
  );
  return { states: states.size, endings, choices: used.size };
}
export function dialogue(root, v) {
  const config = parse(
    read(v.file ?? path.join(root, "dialogue.json"), "dialogue"),
    "dialogue",
  );
  check(dialogueSchema, config, "");
  const { media, start, locale, nodes } = config;
  requireValue(
    media.sprites.length === 0 && media.materials.length === 0,
    "AUDIO_ONLY",
  );
  const paths = planRecipe(media, v.speech);
  const output = v.out ?? "dialogue-site";
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(output), "INVALID_OUTPUT");
  const revision = hash(encode(config));
  const plan = {
    ...inspect(config, revision),
    revision,
    output,
    dryRun: !!v["dry-run"],
    voices: media.dialogue.filter((l) => v.speech && paths.has(voiceId(l)))
      .length,
  };
  if (plan.dryRun) return plan;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "lumen-lines-"));
  try {
    const file = path.join(temp, "recipe.json");
    fs.writeFileSync(file, encode(media));
    const result = generate(temp, { file, speech: v.speech, out: "audio" });
    const audio = path.join(temp, result.output);
    const cues = JSON.parse(
      fs.readFileSync(path.join(audio, "cues.json"), "utf8"),
    );
    const files = {
      "script.json": encode({
        start,
        locale,
        nodes,
        revision,
        lines: cues.dialogue,
        tracks: cues.tracks,
      }),
    };
    for (const name of [
      "index.html",
      "preview.js",
      "style.css",
      "../dist/dialogue.js",
      "../dist/audio.js",
      "../LICENSE",
    ])
      files[path.basename(name)] = fs.readFileSync(
        new URL("../dialogue-preview/" + name, import.meta.url),
      );
    for (const name of ["assets.json", "recipe.lock.json", ...result.outputs])
      files["audio/" + name] = fs.readFileSync(path.join(audio, name));
    publish(safe(path.join(root, output)), files);
    return plan;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
