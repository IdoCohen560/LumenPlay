import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  hash,
  requireValue,
  readBytes,
  decode,
  parse,
} from "../cli/common.mjs";
import { embed } from "./embed.mjs";

export function blankRemount() {
  return {
    method: "",
    calibration: "",
    limitBytes: null,
    samples: checkpoints.map((cycle) => ({
      cycle,
      bytes: null,
      documents: null,
      nodes: null,
      listeners: null,
    })),
  };
}
export async function manualFixture() {
  return fixtureDigest(await embed(undefined, { manual: true }));
}

// These are operator observations. Recompute the ceiling even before the
// candidate is recorded, so it can be fixed before that run starts.
export async function manualBaseline(manual, record) {
  const refs = manual?.references;
  if (!Array.isArray(refs) || refs.length !== 3)
    return { reasons: ["MEMORY_REFERENCES"] };
  const reasons = new Set();
  if (manual.fixture !== (await manualFixture()))
    reasons.add("MEMORY_FIXTURE_MISMATCH");
  let last = -Infinity,
    limitBytes = 0;
  function next(value) {
    if (
      typeof value !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)
    )
      return false;
    const time = Date.parse(value);
    if (
      !(time > last) ||
      new Date(time).toISOString() !==
        value.replace(/(\d\d:\d\d:\d\d)Z$/, "$1.000Z")
    )
      return false;
    last = time;
    return true;
  }
  for (const ref of refs) {
    const warnings = memoryChecks({
      method: "manual",
      calibration: "reference",
      limitBytes: Number.MAX_SAFE_INTEGER,
      samples: ref?.samples,
    });
    if (!next(ref?.started) || warnings.includes("MEMORY_RECORD"))
      return { reasons: [...reasons, "MEMORY_REFERENCES"] };
    for (const warning of warnings) reasons.add(warning);
    limitBytes = Math.max(limitBytes, ...ref.samples.map((s) => s.bytes));
  }
  if (!next(manual.candidateStarted)) reasons.add("MEMORY_REFERENCES");
  if (record?.limitBytes !== limitBytes) reasons.add("MEMORY_LIMIT_MISMATCH");
  return { reasons: [...reasons], manualLimitBytes: limitBytes };
}

export function desktopProfile(value) {
  const limits = { device: 100, power: 50, gpu: 90 };
  requireValue(
    value &&
      typeof value === "object" &&
      Object.keys(value).length === 4 &&
      Object.entries(limits).every(([key, max]) => {
        const v = value[key];
        return (
          typeof v === "string" &&
          v.trim().length &&
          v.length <= max &&
          !/[\x00-\x1f\x7f]/.test(v)
        );
      }) &&
      Number.isInteger(value.refreshHz) &&
      value.refreshHz >= 1 &&
      value.refreshHz <= 600,
    "INVALID_DESKTOP_PROFILE",
  );
  return value;
}
export const checkpoints = [0, 5, 10, 15, 20];

export function memoryChecks(record) {
  const count = (n) => Number.isSafeInteger(n) && n >= 0;
  const positive = (n) => count(n) && n > 0;
  const rows = record?.samples;
  if (
    !positive(record?.limitBytes) ||
    ![record.method, record.calibration].every(
      (v) => typeof v === "string" && v.trim() && v.length <= 512,
    ) ||
    !Array.isArray(rows) ||
    rows.length !== checkpoints.length ||
    !checkpoints.every((cycle, i) => {
      const row = rows[i];
      return (
        row?.cycle === cycle &&
        positive(row.bytes) &&
        positive(row.documents) &&
        positive(row.nodes) &&
        count(row.listeners)
      );
    })
  )
    return ["MEMORY_RECORD"];
  const reasons = [];
  if (rows.some((r) => r.bytes > record.limitBytes))
    reasons.push("MEMORY_LIMIT");
  return [...reasons, ...memoryTrends(rows)];
}

export function memoryTrends(rows) {
  const reasons = [];
  if (
    rows.some(
      (r) =>
        r.documents !== 1 ||
        r.nodes > rows[0].nodes ||
        r.listeners > rows[0].listeners,
    )
  )
    reasons.push("MEMORY_RETENTION");
  // A sustained increase needs investigation even below the calibrated cap.
  if (rows.every((r, i) => i === 0 || r.bytes > rows[i - 1].bytes))
    reasons.push("MEMORY_GROWTH");
  return reasons;
}

export function fixtureDigest(files) {
  return hash(
    JSON.stringify(
      Object.keys(files)
        .sort()
        .map((k) => [k, hash(files[k])]),
    ),
  );
}
export const legacyMethod =
  "Playwright routed host, CDP garbage collection and Runtime.getHeapUsage usedSize in bytes after removal.";
export const calibrationMethod =
  "Direct CDP batch on a Playwright routed host, CDP garbage collection and Runtime.getHeapUsage usedSize in bytes after removal.";
export const displayMethod =
  "Direct CDP batch and display checks on a Playwright routed host, CDP garbage collection and Runtime.getHeapUsage usedSize in bytes after removal.";
export const automaticMethods = [
  legacyMethod,
  calibrationMethod,
  displayMethod,
];
// Use the same five checkpoints and growth rules as the release matrix.
// A warning on any reference survives even when the candidate is clean.
export function memoryBaseline(references, method = legacyMethod) {
  requireValue(references.length === 3, "EXPECTED_MEMORY_REFERENCES");
  requireValue(automaticMethods.includes(method), "INVALID_MEMORY_METHOD");
  const calibration =
    "Maximum of all 15 reference readings from three fresh browser processes, fixed before the fourth process.";
  const peaks = [],
    warnings = [];
  for (const samples of references) {
    const reasons = memoryChecks({
      method,
      calibration,
      limitBytes: Number.MAX_SAFE_INTEGER,
      samples,
    });
    requireValue(!reasons.includes("MEMORY_RECORD"), "MEMORY_RECORD");
    warnings.push(reasons);
    peaks.push(Math.max(...samples.map((s) => s.bytes)));
  }
  return {
    method,
    calibration,
    peaks,
    limitBytes: Math.max(...peaks),
    warnings,
  };
}
export function compareMemory(baseline, samples) {
  const { method, calibration, limitBytes } = baseline;
  const remount = { method, calibration, limitBytes, samples };
  const candidateWarnings = memoryChecks(remount);
  const blockers = [
    ...new Set([...baseline.warnings.flat(), ...candidateWarnings]),
  ];
  return { remount, candidateWarnings, blockers, deviceVerified: false };
}
// Only fixed filenames are read. An archive is an observation, never proof
// of a particular machine or of who performed the measurements.
export async function recheckCalibration(root) {
  function load(name) {
    const bytes = readBytes(path.join(root, name + ".json"), 65536, "memory");
    return {
      digest: hash(bytes),
      data: parse(decode(bytes, "memory"), "memory"),
    };
  }
  const { data: record, digest: baselineHash } = load("baseline");
  const { data: summary } = load("summary");
  const fixture = fixtureDigest(await embed());
  const references = [],
    referenceHashes = [];
  let identity,
    lastStart = -Infinity;
  for (let run = 1; run <= 4; run++) {
    const { data, digest } = load(run === 4 ? "candidate" : "reference-" + run);
    requireValue(
      data?.run === run &&
        typeof data.started === "string" &&
        Date.parse(data.started) > lastStart,
      "INVALID_MEMORY_RUN",
      { run },
    );
    lastStart = Date.parse(data.started);
    const { channel, version, headless, platform, profile, display } = data;
    const direct = Object.hasOwn(data, "driver");
    requireValue(
      !direct ||
        data.driver === "cdp-batch" ||
        (data.driver === "cdp-display" && headless === false),
      "INVALID_MEMORY_METHOD",
      { run },
    );
    const current = {
      ...(direct ? { driver: data.driver } : {}),
      channel,
      version,
      fixture,
      headless,
      platform,
      profile,
      display,
    };
    identity ??= current;
    requireValue(
      data.fixture === fixture &&
        isDeepStrictEqual(identity, current) &&
        ["chrome", "msedge", "chromium"].includes(channel) &&
        typeof version === "string" &&
        /^\d+(?:\.\d+){1,3}$/.test(version) &&
        typeof platform === "string" &&
        /^[a-z0-9]{1,32}$/.test(platform) &&
        Array.isArray(display) &&
        display.length === 3 &&
        display.every((n) => Number.isFinite(n) && n > 0) &&
        (headless === true
          ? profile === null && isDeepStrictEqual(display, [1366, 768, 1])
          : headless === false &&
            channel !== "chromium" &&
            desktopProfile(profile)),
      "PROFILE_MISMATCH",
      { run },
    );
    if (run < 4) {
      references.push(data.samples);
      referenceHashes.push(digest);
      continue;
    }
    const baseline = memoryBaseline(
      references,
      data.driver === "cdp-display"
        ? displayMethod
        : direct
          ? calibrationMethod
          : legacyMethod,
    );
    requireValue(
      isDeepStrictEqual(record, { ...identity, ...baseline, referenceHashes }),
      "MEMORY_BASELINE_MISMATCH",
    );
    const computed = compareMemory(baseline, data.samples);
    requireValue(
      !computed.candidateWarnings.includes("MEMORY_RECORD"),
      "MEMORY_RECORD",
    );
    requireValue(
      typeof summary?.output === "string" &&
        /^[a-z0-9_-]{1,64}$/i.test(summary.output),
      "INVALID_OUTPUT",
    );
    const report = {
      output: summary.output,
      ...identity,
      baseline,
      baselineHash,
      candidateHash: digest,
      ...computed,
    };
    requireValue(isDeepStrictEqual(summary, report), "MEMORY_SUMMARY_MISMATCH");
    return report;
  }
}
