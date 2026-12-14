import path from "node:path";
import { pathToFileURL } from "node:url";
import { read, parse, requireValue, hash, version } from "../cli/common.mjs";
function compare(group, record, raw) {
  const rows = raw.trim().split(/\r?\n/);
  requireValue(rows.length > 0 && rows.length <= 1024, "TRANSCRIPT_LENGTH");
  const events = rows.map((line) => parse(line, "event"));
  const issues = [];
  let initialized = false,
    discovery = false,
    diagnosed = false,
    patched = false,
    built = false,
    verified = false,
    captured = false;
  for (const item of events) {
    requireValue(
      item &&
        typeof item === "object" &&
        typeof item.command === "string" &&
        typeof item.stdoutHash === "string" &&
        /^sha256:[a-f0-9]{64}$/.test(item.stdoutHash) &&
        typeof item.node === "string" &&
        /^v[0-9]+\.[0-9]+\.[0-9]+$/.test(item.node) &&
        Number.isInteger(item.exit) &&
        item.exit >= 0 &&
        item.exit <= 255 &&
        Number.isSafeInteger(item.elapsedMs) &&
        item.elapsedMs >= 0 &&
        item.elapsedMs <= Number.MAX_SAFE_INTEGER / 1024 &&
        typeof item.started === "string" &&
        Number.isFinite(Date.parse(item.started)),
      "INVALID_EVENT",
    );
    if (item.engineVersion !== version) issues.push("ENGINE_MISMATCH");
    if (item.command === "validate" || item.command === "inspect") {
      if (
        item.exit === 2 &&
        item.diagnostic === "RULE_RANGE" &&
        item.pointer === "/winCount"
      )
        diagnosed = true;
    }
    if (item.exit !== 0) continue;
    if (item.command === "init") initialized = true;
    if (item.command === "schema" && item.scope === "patch") discovery = true;
    if (
      item.command === "edit" &&
      item.dryRun === false &&
      item.targetThree === true &&
      item.revision === record.revision
    ) {
      if (
        group === "B" &&
        (item.repairedZero !== true ||
          item.speedPreserved !== true ||
          !diagnosed ||
          !discovery)
      )
        issues.push("REPAIR_SEQUENCE");
      if (group === "A" && !initialized) issues.push("MISSING_INIT");
      patched = true;
    }
    if (
      item.command === "build" &&
      (!record.buildReceipt || item.stdoutHash === record.buildReceipt) &&
      item.dryRun === false &&
      item.manifest === record.manifestHash &&
      item.revision === record.revision &&
      patched
    )
      built = true;
    if (
      item.command === "verify" &&
      item.manifest === record.manifestHash &&
      item.nested === true &&
      item.revision === record.revision &&
      built
    ) {
      verified = true;
      if (
        group === "A" &&
        item.stdoutHash === record.verified.reviewEvidence?.stdoutHash
      )
        captured = true;
    }
    if (
      item.command === "play" &&
      patched &&
      item.capture &&
      item.capture === record.verified.captureDigest &&
      item.revision === record.revision
    )
      captured = true;
  }
  if (!patched) issues.push("MISSING_TARGET_EDIT");
  if (!built) issues.push("MISSING_BUILD");
  if (!verified) issues.push("MISSING_VERIFY");
  if (group === "A" && !captured) issues.push("MISSING_CAPTURE");
  return {
    group,
    calls: events.length,
    nonzero: events.filter((e) => e.exit !== 0).length,
    elapsedToolMs: events.reduce((sum, e) => sum + e.elapsedMs, 0),
    sha256: hash(raw),
    startedMs: Math.min(...events.map((e) => Date.parse(e.started))),
    endedMs: Math.max(
      ...events.map((e) => Date.parse(e.started) + e.elapsedMs),
    ),
    receiptHash: hash(
      JSON.stringify(events.map((e) => [e.started, e.stdoutHash])),
    ),
    issues: [...new Set(issues)],
  };
}
export function transcript(root) {
  const groups = ["A", "B"].map((group) => {
    const record = parse(
      read(
        path.join(root, group === "A" ? "handoff" : "result", "record.json"),
        "record",
      ),
      "record",
    );
    requireValue(
      record?.version === version && record.group === group,
      "RECORD_MISMATCH",
    );
    return compare(
      group,
      record,
      read(path.join(root, group + ".jsonl"), "events", 1024 * 1024),
    );
  });
  if (groups[0].endedMs > groups[1].startedMs)
    groups[1].issues.push("OVERLAPPING_SESSIONS");
  return {
    groups,
    sequenceMatched: groups.every((g) => g.issues.length === 0),
    agentVerified: false,
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    requireValue(process.argv.length === 3, "EXPECTED_TRIAL_ROOT");
    const result = transcript(process.argv[2]);
    console.log(JSON.stringify({ ok: result.sequenceMatched, result }));
    if (!result.sequenceMatched) process.exitCode = 6;
  } catch (error) {
    console.log(
      JSON.stringify({
        ok: false,
        diagnostic: error.diagnostic ?? { code: "TRANSCRIPT_READ_FAILED" },
      }),
    );
    process.exitCode = error.exit ?? 1;
  }
}
