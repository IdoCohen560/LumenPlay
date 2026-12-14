import { replay } from "./document.js";
function requireField(condition, reason) {
  if (!condition) throw Error(reason);
}
function fields(obj, names) {
  return (
    obj &&
    typeof obj === "object" &&
    !Array.isArray(obj) &&
    Object.keys(obj).length === names.length &&
    names.every((k) => Object.hasOwn(obj, k))
  );
}
const label = (s, max) =>
  typeof s === "string" &&
  s.trim() &&
  s.length <= max &&
  !/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(s);
export function review(project, revision, changes) {
  requireField(
    fields(changes, ["base", "ops"]) ||
      fields(changes, ["base", "ops", "sources"]),
    "INVALID_FIELDS",
  );
  requireField(changes.base === revision, "STALE_PROJECT");
  const { ops, sources = [] } = changes;
  requireField(Array.isArray(ops) && ops.length <= 128, "EDIT_LIMIT");
  requireField(
    Array.isArray(sources) && sources.length <= ops.length,
    "INVALID_SOURCE",
  );
  let end = 0,
    covered = 0,
    micros = 0;
  for (const item of sources) {
    requireField(
      fields(item, ["start", "count", "author", "summary", "costUsdMicros"]),
      "INVALID_SOURCE",
    );
    const { start, count, author, summary, costUsdMicros: cost } = item;
    requireField(
      Number.isInteger(start) &&
        start >= end &&
        Number.isInteger(count) &&
        count > 0 &&
        start + count <= ops.length &&
        label(author, 80) &&
        label(summary, 240),
      "INVALID_SOURCE",
    );
    requireField(
      cost === null ||
        (Number.isSafeInteger(cost) && cost >= 0 && cost <= 1e12),
      "INVALID_COST",
    );
    end = start + count;
    if (cost !== null) {
      covered += count;
      micros += cost;
    }
  }
  const doc = replay(project, ops);
  const diff = [];
  for (const [section, a, b, key] of [
    ["entity", project.scene.entities, doc.scene.entities, (e) => e.id],
    ["key", project.sequence.shots, doc.sequence.shots, (e) => e.at],
    ["line", project.sequence.lines, doc.sequence.lines, (e) => e.audio],
    [
      "choice",
      project.branches,
      doc.branches,
      (e) => JSON.stringify([e.from, e.label]),
    ],
  ]) {
    const before = new Map(a.map((e) => [key(e), e]));
    const after = new Map(b.map((e) => [key(e), e]));
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const old = before.get(id) ?? null,
        next = after.get(id) ?? null;
      if (JSON.stringify(old) !== JSON.stringify(next))
        diff.push({ section, id, before: old, after: next });
    }
  }
  const order = (d) => d.scene.entities.map((e) => e.id);
  if (JSON.stringify(order(project)) !== JSON.stringify(order(doc)))
    diff.push({
      section: "drawOrder",
      before: order(project),
      after: order(doc),
    });
  const size = (d) => new TextEncoder().encode(JSON.stringify(d)).length;
  return {
    doc,
    report: {
      sources,
      localCostUsdMicros: 0,
      reportedCostUsdMicros: covered === ops.length ? micros : null,
      bytesBefore: size(project),
      bytesAfter: size(doc),
      diff,
    },
  };
}
export function combine(base, groups) {
  const ops = [],
    sources = [];
  for (const group of groups) {
    for (const s of group.sources ?? [])
      sources.push({ ...s, start: s.start + ops.length });
    ops.push(...group.ops);
  }
  const result = sources.length ? { base, ops, sources } : { base, ops };
  requireField(
    ops.length <= 128 &&
      new TextEncoder().encode(JSON.stringify(result)).length <= 65536,
    "HISTORY_LIMIT",
  );
  return result;
}
