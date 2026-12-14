// Mechanical evidence checks only. A UA string cannot attest physical hardware.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parse, read, safe, requireValue, hash } from "../cli/common.mjs";
import {
  blankRemount,
  automaticMethods,
  memoryChecks,
  manualBaseline,
  recheckCalibration,
} from "./memory.mjs";
export { checkpoints, memoryChecks, memoryTrends } from "./memory.mjs";
import { isDeepStrictEqual } from "node:util";
import { readEvidence } from "./device-report.mjs";
export const profiles = [
  "desktop-chrome",
  "desktop-firefox",
  "desktop-edge",
  "desktop-safari",
  "ios-constrained",
  "ios-modern",
  "android-constrained",
  "android-modern",
  "mid-tier-startup",
];
export const exercises = [
  "background",
  "focus",
  "contextLoss",
  "storageFull",
  "missingAssets",
  "highDpi",
  "reducedMotion",
  "audioUnlock",
  "navigation",
  "remount",
  "memory",
];
function family(ua) {
  if (/headless/i.test(ua)) return "headless";
  if (/Edg\//.test(ua)) return "edge";
  if (/Firefox\//.test(ua)) return "firefox";
  if (/Chrome\//.test(ua)) return "chrome";
  if (/Version\/.+Safari\//.test(ua) && !/(CriOS|EdgiOS|FxiOS)\//.test(ua))
    return "safari";
  return "other";
}
export function checkProfile(slot, summary, notes) {
  const { profile: p } = summary;
  const reasons = [...summary.blockers];
  const client = family(p.ua);
  const [platform, target] = slot.split("-");
  const ios = /iPhone|iPad|iPod/.test(p.ua) && client === "safari";
  const android = /Android/.test(p.ua) && client === "chrome";
  if (slot === "mid-tier-startup") {
    if (
      p.kind !== "phone" ||
      !(ios || android) ||
      p.tier !== "mid-tier" ||
      p.network !== "shaped" ||
      p.hz < 60
    )
      reasons.push("STARTUP_PROFILE");
  } else if (platform === "desktop") {
    if (
      p.kind !== "desktop" ||
      /Android|iPhone|iPad|iPod/.test(p.ua) ||
      client !== target ||
      p.hz < 60
    )
      reasons.push("DESKTOP_PROFILE");
  } else {
    if (
      p.kind !== "phone" ||
      !(platform === "ios" ? ios : android) ||
      p.tier !== target ||
      p.hz < (target === "modern" ? 60 : 30)
    )
      reasons.push("PHONE_PROFILE");
  }
  if (
    !notes ||
    ![
      "operator",
      "browserBuild",
      "osVersion",
      "deviceModel",
      "memoryEvidence",
    ].every(
      (k) =>
        typeof notes[k] === "string" &&
        notes[k].trim() &&
        notes[k].length <= 512,
    )
  )
    reasons.push("MISSING_OPERATOR_RECORD");
  reasons.push(...memoryChecks(notes?.remount));
  for (const name of exercises)
    if (notes?.checks?.[name] !== true) reasons.push("REVIEW_" + name);
  return reasons;
}
export function traceFiles(root) {
  const dir = safe(root);
  requireValue(
    fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory(),
    "INVALID_DIRECTORY",
  );
  const entries = fs.opendirSync(dir);
  const files = [];
  try {
    let item;
    while ((item = entries.readSync())) {
      const f = item.name;
      if (!f.endsWith(".json") || f === "review.json" || f === "summary.json")
        continue;
      requireValue(files.length < 24, "TRACE_COUNT");
      files.push(path.join(dir, f));
    }
  } finally {
    entries.closeSync();
  }
  return files.sort();
}
// Never resolve a path from the review. Only this fixed sibling directory
// can supply automatic calibration evidence. Manual reviews stay independent.
async function linkedMemory(dir, slot, profile, browser, notes) {
  const folder = safe(path.join(dir, "calibration"));
  const attached = fs.existsSync(folder);
  const selected = notes?.memoryEvidence === "calibration";
  if (!attached) {
    const required =
      selected || automaticMethods.includes(notes?.remount?.method);
    if (required) return { notes, reasons: ["MISSING_CALIBRATION"] };
    return {
      notes,
      ...(await manualBaseline(notes?.manualMemory, notes?.remount)),
    };
  }
  const reasons = [];
  if (!selected) reasons.push("CALIBRATION_NOT_SELECTED");
  const report = await recheckCalibration(folder);
  const expected =
    slot === "desktop-chrome"
      ? "chrome"
      : slot === "desktop-edge"
        ? "msedge"
        : null;
  if (report.headless) reasons.push("HEADLESS_CALIBRATION");
  if (
    !expected ||
    report.channel !== expected ||
    browser?.channel !== expected ||
    browser.version !== report.version ||
    profile.kind !== "desktop" ||
    !isDeepStrictEqual(report.display, [...profile.viewport, profile.dpr]) ||
    !report.profile ||
    Object.entries(report.profile).some(
      ([key, value]) => profile[key] !== value,
    )
  )
    reasons.push("CALIBRATION_PROFILE_MISMATCH");
  if (selected && notes.browserBuild !== report.version)
    reasons.push("CALIBRATION_BUILD_MISMATCH");
  if (
    selected &&
    notes.remount !== undefined &&
    !isDeepStrictEqual(notes.remount, blankRemount()) &&
    !isDeepStrictEqual(notes.remount, report.remount)
  )
    reasons.push("CALIBRATION_RECORD_MISMATCH");
  return {
    notes: selected ? { ...notes, remount: report.remount } : notes,
    reasons: [...reasons, ...report.blockers],
    hashes: { baseline: report.baselineHash, candidate: report.candidateHash },
  };
}

async function inspect(root, slot) {
  const dir = safe(path.join(root, slot));
  if (!fs.existsSync(dir)) return { slot, reasons: ["MISSING_PROFILE"] };
  const files = traceFiles(dir);
  if (!files.length) return { slot, reasons: ["MISSING_TRACES"] };
  const { summary, browser } = await readEvidence(files, dir);
  const review = safe(path.join(dir, "review.json"));
  const raw = fs.existsSync(review) ? read(review, "review") : null;
  const notes = raw ? parse(raw, "review") : null;
  let memory;
  try {
    memory = await linkedMemory(dir, slot, summary.profile, browser, notes);
  } catch (error) {
    memory = {
      notes,
      reasons: [error.diagnostic?.code ?? "CALIBRATION_READ_FAILED"],
    };
  }
  const reasons = checkProfile(slot, summary, memory.notes);
  for (const reason of memory.reasons)
    if (!reasons.includes(reason)) reasons.push(reason);
  return {
    slot,
    reasons,
    ...(memory.manualLimitBytes
      ? { manualLimitBytes: memory.manualLimitBytes }
      : {}),
    ...(memory.hashes ? { memoryHashes: memory.hashes } : {}),
    reviewHash: raw ? hash(raw) : null,
    matchedObservations: summary.matchedObservations ?? 0,
    ...(summary.checkedRequestLogs
      ? { checkedRequestLogs: summary.checkedRequestLogs }
      : {}),
    paired: summary.paired,
    samples: summary.runs.map((r) => r.sampleHash),
  };
}
export async function matrix(root) {
  requireValue(
    typeof root === "string" && root.length,
    "EXPECTED_MATRIX_DIRECTORY",
  );
  const results = [],
    seen = new Set();
  for (const slot of profiles) {
    try {
      const result = await inspect(root, slot);
      for (const digest of result.samples ?? []) {
        if (seen.has(digest)) result.reasons.push("REUSED_TRACE");
        seen.add(digest);
      }
      results.push(result);
    } catch (e) {
      results.push({
        slot,
        reasons: [e.diagnostic?.code ?? "PROFILE_READ_FAILED"],
      });
    }
  }
  return {
    readyForReview: results.every((r) => !r.reasons.length),
    results,
    deviceVerified: false,
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const result = await matrix(process.argv[2]);
    console.log(JSON.stringify({ ok: result.readyForReview, result }));
    if (!result.readyForReview) process.exitCode = 6;
  } catch (e) {
    console.log(
      JSON.stringify({
        ok: false,
        diagnostic: e.diagnostic ?? { code: "MATRIX_FAILED" },
      }),
    );
    process.exitCode = e.exit ?? 1;
  }
}
