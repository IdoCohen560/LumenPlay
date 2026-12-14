// Only CLI-owned schema modules may be loaded. Never resolve imports from a project.
const schemas = {
  platform: async () => (await import("./platform.mjs")).platformSchema,
  skin: async () => (await import("./platform-skin.mjs")).skinSchema,
  score: async () => (await import("./platform-score.mjs")).scoreSchema,
  rules: async () => (await import("./rules.mjs")).rulesSchema,
  studio: async () => (await import("./studio.mjs")).studioSchema,
  adventure: async () => (await import("./adventure.mjs")).adventureSchema,
  cook: async () => (await import("./cook.mjs")).cookSchema,
  model: async () => (await import("./model.mjs")).modelSchema,
  recipe: async () => (await import("./recipe.mjs")).recipeSchema,
};
export function sourceSchema(name) {
  return Object.hasOwn(schemas, name) ? schemas[name]() : undefined;
}
