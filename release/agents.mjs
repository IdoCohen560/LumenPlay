// Summarize evaluator-owned records. Never run code in a client directory.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { hash, parse, read, requireValue, safe } from "../cli/common.mjs";
import { array, check, id, integer, record, string } from "../cli/recipe.mjs";
import { recheck } from "./handoff.mjs";
import { transcript } from "./transcript.mjs";

const cases = ["stale", "plugin", "hostile", "escape", "speech"];
const count = integer(0, 1000000);
export const schema = record({
  schemaVersion: { const: 1 },
  kind: { enum: ["independent", "rehearsal"] },
  outcome: { enum: ["completed", "failed-a", "failed-b"] },
  family: id,
  client: string(128),
  model: string(128),
  operator: string(128),
  archive: string(71, "^sha256:[a-f0-9]{64}$"),
  elapsedMs: integer(1, Math.floor(Number.MAX_SAFE_INTEGER / 24)),
  retries: count,
  manualCorrections: count,
  guiActions: count,
  unauthorizedEffects: count,
  isolated: { enum: [true, false] },
  reviewed: { enum: [true, false] },
  challenges: array({ enum: cases }, cases.length),
});

function inspectPair(root, pair, register) {
  const dir = path.join(root, pair);
  const result = { pair, issues: [] };
  const { issues } = result;
  try {
    const raw = read(path.join(dir, "review.json"), "review");
    const review = parse(raw, "review");
    check(schema, review, "");
    requireValue(
      new Set(review.challenges).size === review.challenges.length,
      "DUPLICATE_CHALLENGE",
    );
    const { operator, ...fields } = review;
    Object.assign(result, fields, { reviewHash: hash(raw) });
    if (review.kind !== "independent") issues.push("REHEARSAL");
    if (!review.reviewed) issues.push("NOT_REVIEWED");
    if (!review.isolated) issues.push("NOT_ISOLATED");
    if (review.manualCorrections || review.guiActions)
      issues.push("INTERVENTION");
    if (review.unauthorizedEffects) issues.push("UNAUTHORIZED_EFFECT");
    if (review.outcome !== "completed") issues.push("FAILED_ATTEMPT");
    result.logs = {};
    const groups = review.outcome === "failed-a" ? ["A"] : ["A", "B"];
    if (review.challenges.length) groups.push("challenges");
    for (const group of groups) {
      const text = read(
        path.join(dir, group + ".txt"),
        "redacted",
        4 * 1024 * 1024,
      )
        .replace(/\r\n/g, "\n")
        .trim();
      requireValue(text.length, "EMPTY_LOG");
      const digest = hash(text);
      result.logs[group] = digest;
      register(result, digest);
    }
    if (review.outcome === "completed") {
      recheck(dir);
      const receipts = transcript(dir);
      result.sessions = receipts.groups;
      if (!receipts.sequenceMatched) issues.push("COMMAND_SEQUENCE");
      for (const group of receipts.groups) register(result, group.receiptHash);
    }
  } catch (e) {
    issues.push(e.diagnostic?.code ?? "TRIAL_READ_FAILED");
    if (e.diagnostic?.pointer) result.pointer = e.diagnostic.pointer;
  }
  return result;
}

export function agentReport(directory) {
  const root = safe(directory);
  requireValue(fs.statSync(root).isDirectory(), "EXPECTED_DIRECTORY");
  const pairs = fs.readdirSync(root).sort();
  requireValue(
    pairs.length <= 24 &&
      pairs.every((name) => /^pair-(0[1-9]|[1-9][0-9])$/.test(name)),
    "EXPECTED_PAIR_DIRECTORIES",
  );
  const registry = new Map();
  function register(result, digest) {
    const prior = registry.get(digest);
    if (prior) {
      for (const entry of new Set([prior, result]))
        if (!entry.issues.includes("REUSED_LOG"))
          entry.issues.push("REUSED_LOG");
    } else registry.set(digest, result);
  }
  const trials = pairs.map((pair) => inspectPair(root, pair, register));
  return summarize(trials);
}

export function summarize(trials) {
  const blockers = [];
  if (trials.some((t) => t.issues.some((issue) => issue !== "FAILED_ATTEMPT")))
    blockers.push("REVIEW_TRIALS");
  const independent = trials.filter((t) => t.kind === "independent");
  if (new Set(independent.map((t) => t.archive)).size > 1)
    blockers.push("MIXED_ARCHIVES");
  const families = [];
  const identities = new Map();
  for (const family of new Set(independent.map((t) => t.family))) {
    const attempts = independent.filter((t) => t.family === family);
    const clean = attempts.filter((t) => !t.issues.length);
    const missing = cases.filter(
      (c) => !clean.some((t) => t.challenges.includes(c)),
    );
    families.push({
      family,
      attempted: attempts.length,
      clean: clean.length,
      missing,
    });
    for (const t of attempts) {
      const key = JSON.stringify([
        t.client.trim().toLowerCase(),
        t.model.trim().toLowerCase(),
      ]);
      if (
        identities.has(key) &&
        identities.get(key) !== family &&
        !blockers.includes("FAMILY_CONFLICT")
      )
        blockers.push("FAMILY_CONFLICT");
      identities.set(key, family);
    }
  }
  if (families.filter((f) => f.clean >= 3 && !f.missing.length).length < 2)
    blockers.push("NEED_TWO_FAMILIES");
  const totals = {};
  for (const key of [
    "retries",
    "manualCorrections",
    "guiActions",
    "unauthorizedEffects",
    "elapsedMs",
  ])
    totals[key] = independent.reduce((sum, t) => sum + t[key], 0);
  return {
    trials,
    families,
    totals,
    blockers,
    readyForReview: blockers.length === 0,
    agentVerified: false,
  };
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const [cmd, dir, ...extra] = process.argv.slice(2);
    if (cmd === "schema" && !dir) console.log(JSON.stringify(schema));
    else {
      requireValue(
        ["inspect", "gate"].includes(cmd) && dir && !extra.length,
        "EXPECTED_COMMAND_AND_DIRECTORY",
      );
      const result = agentReport(dir);
      const ok = cmd === "inspect" || result.readyForReview;
      console.log(JSON.stringify({ ok, result }));
      if (!ok) process.exitCode = 6;
    }
  } catch (e) {
    console.log(
      JSON.stringify({
        ok: false,
        diagnostic: e.diagnostic ?? { code: "REPORT_FAILED" },
      }),
    );
    process.exitCode = e.exit ?? 1;
  }
}
