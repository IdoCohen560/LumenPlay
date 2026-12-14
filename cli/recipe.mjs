import { requireValue, fail } from "./common.mjs";

const record = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const array = (items, maxItems, minItems = 0) => ({
  type: "array",
  items,
  minItems,
  maxItems,
});
const integer = (minimum, maximum) => ({ type: "integer", minimum, maximum });
const fraction = { type: "number", minimum: 0, maximum: 1 };
const string = (maxLength, pattern = "^[^\\x00-\\x1f]+$") => ({
  type: "string",
  minLength: 1,
  maxLength,
  pattern,
});
const id = string(32, "^(?!(constructor|prototype)$)[a-z][a-z0-9_-]*$");
const color = string(7, "^#[A-Fa-f0-9]{6}$");
export const recipeSchema = record({
  schemaVersion: { const: 1 },
  provider: { const: "local" },
  seed: integer(0, 4294967295),
  license: string(160),
  sprites: array(
    record({
      id,
      fps: integer(1, 60),
      pivot: array(fraction, 2, 2),
      palette: {
        type: "object",
        minProperties: 1,
        propertyNames: string(1, "^[a-zA-Z0-9]$"),
        additionalProperties: color,
      },
      frames: array(array(string(128, "^[.a-zA-Z0-9]+$"), 128, 1), 32, 1),
    }),
    24,
  ),
  materials: array(
    record({
      id,
      size: { enum: [16, 32, 64, 128, 256] },
      color,
      roughness: fraction,
    }),
    8,
  ),
  tracks: array(
    record({
      id,
      kind: { enum: ["music", "effect"] },
      bpm: integer(40, 480),
      notes: array(integer(0, 108), 128, 1),
    }),
    12,
  ),
  dialogue: array(
    record({
      id,
      locale: string(8, "^[a-z]{2}(-[A-Z]{2})?$"),
      speaker: string(48),
      text: string(240),
    }),
    16,
  ),
});
// Optional speech configuration. Existing English-only recipes retain their default.
recipeSchema.properties.voice = record({
  provider: { const: "espeak-ng" },
  source: string(100),
  license: string(100),
  permission: { const: "authorized" },
});
export function voiceLanguage(recipe, line) {
  const lang = line.locale.split("-")[0];
  if (!recipe.voice) return lang === "en" ? "slt" : null;
  return ["en", "es", "fr", "de", "it", "pt", "nl", "pl"].includes(lang)
    ? lang
    : null;
}
// Only traverse this module's fixed schema. Recipes never supply validation code.
export function check(s, v, pointer) {
  for (const { code, pointer: at } of issues(s, v, pointer))
    fail(2, code, { pointer: at });
}

// Yield structural issues lazily. Callers decide how much detail to retain.
// Expected constraints come only from trusted schemas. Do not echo source text.
function expected(s) {
  const {
    properties,
    items,
    additionalProperties,
    propertyNames,
    required,
    ...limits
  } = s;
  return limits;
}
export function* issues(s, v, pointer) {
  const problem = (reason) => ({
    code: "INVALID_RECIPE",
    pointer,
    reason,
    expected: expected(s),
  });
  if (s.enum) {
    if (!s.enum.includes(v)) yield problem("enum");
  } else if (Object.hasOwn(s, "const")) {
    if (s.const !== v) yield problem("constant");
  } else if (s.type === "object") {
    if (!v || typeof v !== "object" || Array.isArray(v)) {
      yield problem("type");
      return;
    }
    for (const key of s.required ?? [])
      if (!Object.hasOwn(v, key))
        yield {
          code: "MISSING_FIELD",
          pointer: pointer + "/" + key,
          expected: expected(s.properties[key]),
        };
    const entries = Object.entries(v);
    if (
      entries.length < (s.minProperties ?? 0) ||
      entries.length > s.maxProperties
    )
      yield problem("size");
    let unknown = false;
    for (const [key, value] of entries) {
      if (
        s.propertyNames &&
        !issues(s.propertyNames, key, pointer).next().done
      ) {
        yield problem("property-name");
        continue;
      }
      const sub =
        s.properties && Object.hasOwn(s.properties, key)
          ? s.properties[key]
          : s.additionalProperties;
      if (!sub) {
        if (!unknown) yield problem("unknown-property");
        unknown = true;
        continue;
      }
      yield* issues(sub, value, pointer + "/" + key);
    }
  } else if (s.type === "array") {
    if (!Array.isArray(v) || v.length < s.minItems || v.length > s.maxItems) {
      yield problem(Array.isArray(v) ? "size" : "type");
      return;
    }
    for (const [i, item] of v.entries())
      yield* issues(s.items, item, pointer + "/" + i);
  } else if (s.type === "string") {
    if (
      typeof v !== "string" ||
      !v.trim().length ||
      v.length > s.maxLength ||
      !new RegExp(s.pattern).test(v)
    )
      yield problem("string");
  } else if (
    !Number.isFinite(v) ||
    (s.type === "integer" && !Number.isSafeInteger(v)) ||
    !(v >= s.minimum && v <= s.maximum)
  )
    yield problem("number");
}
export function validateSprite(sprite, base = "") {
  const height = sprite.frames[0].length,
    width = sprite.frames[0][0].length;
  for (const [index, frame] of sprite.frames.entries()) {
    const pointer = base + "/frames/" + index;
    requireValue(
      frame.length === height && frame.every((row) => row.length === width),
      "FRAME_DIMENSIONS",
      { id: sprite.id, pointer },
    );
    requireValue(
      frame.some((row) => /[^.]/.test(row)) &&
        frame.every((row) =>
          [...row].every((k) => k === "." || Object.hasOwn(sprite.palette, k)),
        ),
      "INVALID_PIXEL",
      { id: sprite.id, pointer },
    );
  }
}
export function planRecipe(recipe, speech) {
  check(recipeSchema, recipe, "");
  const paths = new Map();
  function add(id, extension) {
    requireValue(!paths.has(id), "DUPLICATE_OUTPUT", { id });
    paths.set(id, id + "." + extension);
  }
  add("cues", "json");
  for (const [i, sprite] of recipe.sprites.entries()) {
    validateSprite(sprite, "/sprites/" + i);
    add(sprite.id, "png");
  }
  requireValue(
    new Set(recipe.materials.map((m) => m.id)).size === recipe.materials.length,
    "DUPLICATE_MATERIAL",
  );
  for (const m of recipe.materials)
    for (const type of ["albedo", "normal", "roughness"])
      add(m.id + "_" + type, "png");
  let duration = 0;
  for (const track of recipe.tracks) {
    requireValue(
      track.notes.some((n) => n !== 0),
      "SILENT_TRACK",
      { id: track.id },
    );
    duration += (track.notes.length * 60) / track.bpm;
    add(track.id, "wav");
  }
  requireValue(duration <= 180, "TRACK_BUDGET");
  const lines = new Set();
  for (const line of recipe.dialogue) {
    const name = voiceId(line);
    requireValue(!lines.has(name), "DUPLICATE_LINE", { id: name });
    lines.add(name);
    if (speech && voiceLanguage(recipe, line)) {
      requireValue(
        !line.text.includes("[[") && !line.text.includes("]]"),
        "VOICE_MARKUP",
      );
      add(name, "wav");
    }
  }
  requireValue(paths.size > 1 || lines.size > 0, "EMPTY_RECIPE");
  return paths;
}
export function voiceId(line) {
  return "voice_" + line.id + "_" + line.locale.toLowerCase();
}
export { record, array, integer, fraction, string, id, color };
