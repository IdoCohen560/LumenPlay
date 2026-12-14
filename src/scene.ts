// Authoring data is plain JSON. Runtime state (timers, GPU handles, etc.) lives
// outside the document and survives reloads only for unchanged entities.
export type Matrix2D = [number, number, number, number, number, number];
export type Field = string | boolean | number | null;
export type Components = Record<string, Record<string, Field>>;
export interface Prefab {
  extends?: string;
  components: Components;
}
export interface Entity {
  id: string;
  parent?: string | null;
  transform?: Matrix2D;
  prefab?: string;
  components?: Components;
  overrides?: Components;
}
export interface SceneData {
  schemaVersion: 1;
  entities: Entity[];
  prefabs?: Record<string, Prefab>;
}
const identity: Matrix2D = [1, 0, 0, 1, 0, 0];
export class SceneError extends Error {
  constructor(
    public pointer: string,
    public code: string,
  ) {
    super(code + " at " + pointer);
  }
}
function check(
  value: unknown,
  pointer: string,
  code = "INVALID_SCENE",
): asserts value {
  if (!value) throw new SceneError(pointer, code);
}
function object(value: unknown, pointer: string, allowed?: string[]) {
  check(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.getPrototypeOf(value) === Object.prototype,
    pointer,
  );
  for (const key of Object.keys(value as object)) {
    check(
      /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(key) &&
        !Object.hasOwn(Object.prototype, key),
      pointer,
      "INVALID_KEY",
    );
    if (allowed)
      check(allowed.includes(key), pointer + "/" + key, "UNKNOWN_FIELD");
  }
}
function validId(value: string, pointer: string) {
  check(
    typeof value === "string" &&
      /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(value) &&
      !Object.hasOwn(Object.prototype, value),
    pointer,
    "INVALID_ID",
  );
}
function merge(
  base: Components,
  fields: Components,
  pointer: string,
  strict = false,
): Components {
  object(fields, pointer);
  const result = { ...base };
  for (const [name, values] of Object.entries(fields)) {
    const at = pointer + "/" + name;
    object(values, at);
    if (strict) check(Object.hasOwn(base, name), at, "OVERRIDE_CONFLICT");
    for (const [key, value] of Object.entries(values)) {
      if (strict)
        check(
          Object.hasOwn(base[name], key) &&
            typeof value === typeof base[name][key],
          at + "/" + key,
          "OVERRIDE_CONFLICT",
        );
      check(
        value === null ||
          typeof value === "boolean" ||
          (typeof value === "string" && value.length <= 4096) ||
          Number.isFinite(value),
        at + "/" + key,
      );
    }
    result[name] = { ...base[name], ...values };
  }
  return result;
}
function multiply(
  [a, b, c, d, x, y]: Matrix2D,
  [e, f, g, h, u, v]: Matrix2D,
): Matrix2D {
  const result: Matrix2D = [
    a * e + c * f,
    b * e + d * f,
    a * g + c * h,
    b * g + d * h,
    a * u + c * v + x,
    b * u + d * v + y,
  ];
  check(result.every(Number.isFinite), "/transform", "TRANSFORM_OVERFLOW");
  return result;
}
function inverse([a, b, c, d, x, y]: Matrix2D): Matrix2D {
  const det = a * d - b * c;
  check(
    Number.isFinite(det) && Math.abs(det) > 1e-12,
    "/transform",
    "SINGULAR_PARENT",
  );
  return [
    d / det,
    -b / det,
    -c / det,
    a / det,
    (c * y - d * x) / det,
    (b * x - a * y) / det,
  ];
}
function canonical(value: unknown) {
  return JSON.stringify(value, (_, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((k) => [k, item[k]]),
        )
      : item,
  );
}
function compile(input: SceneData) {
  object(input, "", ["schemaVersion", "entities", "prefabs"]);
  check(input.schemaVersion === 1, "/schemaVersion", "UNSUPPORTED_VERSION");
  check(
    Array.isArray(input.entities) && input.entities.length <= 10000,
    "/entities",
  );
  const doc = structuredClone(input);
  const prefabs = doc.prefabs === undefined ? {} : doc.prefabs;
  object(prefabs, "/prefabs");
  const resolved = new Map<string, Components>(),
    visiting = new Set<string>();
  function resolve(name: string, where: string): Components {
    validId(name, where);
    check(Object.hasOwn(prefabs, name), where, "UNKNOWN_PREFAB");
    const cached = resolved.get(name);
    if (cached) return cached;
    check(
      !visiting.has(name) && visiting.size < 64,
      where,
      "PREFAB_CYCLE_OR_DEPTH",
    );
    visiting.add(name);
    const p = prefabs[name],
      at = "/prefabs/" + name;
    object(p, at, ["extends", "components"]);
    const inherited =
      p.extends === undefined ? {} : resolve(p.extends, at + "/extends");
    const components = merge(inherited, p.components, at + "/components");
    visiting.delete(name);
    resolved.set(name, components);
    return components;
  }
  for (const name of Object.keys(prefabs)) resolve(name, "/prefabs/" + name);
  const entries = new Map<
    string,
    { source: Entity; components: Components; pointer: string }
  >();
  for (const [i, e] of doc.entities.entries()) {
    const at = "/entities/" + i;
    object(e, at, [
      "id",
      "parent",
      "transform",
      "prefab",
      "components",
      "overrides",
    ]);
    validId(e.id, at + "/id");
    check(!entries.has(e.id), at + "/id", "DUPLICATE_ID");
    if (e.parent !== undefined && e.parent !== null)
      validId(e.parent, at + "/parent");
    if (e.transform !== undefined)
      check(
        Array.isArray(e.transform) &&
          e.transform.length === 6 &&
          e.transform.every(Number.isFinite),
        at + "/transform",
      );
    let fields =
      e.prefab === undefined ? {} : resolve(e.prefab, at + "/prefab");
    if (e.overrides !== undefined)
      fields = merge(fields, e.overrides, at + "/overrides", true);
    if (e.components !== undefined) {
      object(e.components, at + "/components");
      for (const key of Object.keys(e.components))
        check(
          !Object.hasOwn(fields, key),
          at + "/components/" + key,
          "USE_OVERRIDE",
        );
      fields = merge(fields, e.components, at + "/components");
    }
    entries.set(e.id, {
      source: e,
      components: structuredClone(fields),
      pointer: at,
    });
  }
  const matrices = new Map<string, Matrix2D>();
  for (const { source, pointer } of entries.values()) {
    let matrix = source.transform ?? identity;
    let parent = source.parent;
    for (let depth = 0; parent; depth++) {
      check(
        depth < 64 && parent !== source.id,
        pointer + "/parent",
        "CYCLE_OR_DEPTH",
      );
      const ancestor = entries.get(parent)?.source;
      check(ancestor, pointer + "/parent", "UNKNOWN_PARENT");
      matrix = multiply(ancestor.transform ?? identity, matrix);
      parent = ancestor.parent;
    }
    matrices.set(source.id, matrix);
  }
  return { doc, entries, matrices };
}
export function serializeScene(doc: SceneData) {
  return canonical(compile(doc).doc);
}
export function world2D(input: SceneData) {
  let model = compile(input);
  const state = new Map<string, Map<string, unknown>>();
  function get(id: string) {
    const entry = model.entries.get(id);
    check(entry, "/entities", "UNKNOWN_ENTITY");
    if (!state.has(id)) state.set(id, new Map());
    return { id, components: entry.components, state: state.get(id)! };
  }
  function matrix(id: string): Matrix2D {
    const result = model.matrices.get(id);
    check(result, "/entities", "UNKNOWN_ENTITY");
    return [...result];
  }
  function reload(data: SceneData) {
    const candidate = compile(data);
    for (const [id, old] of model.entries) {
      const next = candidate.entries.get(id);
      if (
        next &&
        canonical([old.source, old.components]) ===
          canonical([next.source, next.components])
      )
        next.components = old.components;
      else state.delete(id);
    }
    model = candidate;
  }
  function reparent(id: string, parent: string | null) {
    const pose = matrix(id);
    const local =
      parent === null ? pose : multiply(inverse(matrix(parent)), pose);
    const next = structuredClone(model.doc);
    const entity = next.entities.find((e) => e.id === id)!;
    entity.parent = parent;
    entity.transform = local;
    reload(next);
  }
  function remove(id: string) {
    const removed = new Set([id]);
    if (!model.entries.has(id)) return false;
    const next = structuredClone(model.doc);
    // Remove all descendants, independent of their declaration order.
    const children = new Map<string, string[]>();
    for (const e of next.entities)
      if (e.parent) {
        if (!children.has(e.parent)) children.set(e.parent, []);
        children.get(e.parent)!.push(e.id);
      }
    for (const key of removed)
      for (const child of children.get(key) ?? []) removed.add(child);
    next.entities = next.entities.filter((e) => !removed.has(e.id));
    reload(next);
    return true;
  }
  function* query(...components: string[]) {
    for (const id of [...model.entries.keys()]) {
      const current = model.entries.get(id);
      if (
        current &&
        components.every((key) => Object.hasOwn(current.components, key))
      )
        yield get(id);
    }
  }
  return {
    get,
    query,
    matrix,
    reload,
    reparent,
    remove,
    save: () => structuredClone(model.doc),
  };
}
