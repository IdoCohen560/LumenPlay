#!/usr/bin/env node
// Optional evaluator shim. Preserve CLI stdout. Send only allowlisted evidence to stderr.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { hash } from "../cli/common.mjs";
import { parseInvocation } from "../cli/options.mjs";
const args = process.argv.slice(2);
let invocation;
try {
  invocation = parseInvocation(args);
} catch {
  // Leave the CLI responsible for reporting malformed arguments.
}
const { cmd, arg } = invocation ?? {};
const known = [
  "help",
  "capabilities",
  "version",
  "doctor",
  "templates",
  "init",
  "inspect",
  "schema",
  "edit",
  "undo",
  "validate",
  "build",
  "verify",
  "play",
  "profile",
];
const started = new Date();
const child = spawnSync(
  process.execPath,
  [fileURLToPath(new URL("../cli/lumen.mjs", import.meta.url)), ...args],
  {
    stdio: [invocation?.values.stdin ? "inherit" : "ignore", "pipe", "pipe"],
    maxBuffer: 16 * 1024 * 1024,
  },
);
const out = child.stdout ?? Buffer.alloc(0);
const record = {
  started: started.toISOString(),
  elapsedMs: Date.now() - started.getTime(),
  node: process.version,
  command: known.includes(cmd) ? cmd : "other",
  exit: child.status ?? 7,
  stdoutHash: hash(out),
};
const revision = (v) =>
  typeof v === "string" && /^sha256:[a-f0-9]{64}$/.test(v) ? v : null;
let envelope;
try {
  envelope = JSON.parse(out.toString("utf8"));
} catch {}
if (envelope?.protocolVersion === 1) {
  record.engineVersion = envelope.engineVersion;
  record.revision = revision(envelope.revision);
  const diagnostic = envelope.diagnostics?.[0];
  if (diagnostic) {
    record.diagnostic = /^[A-Z0-9_]{1,60}$/.test(diagnostic.code)
      ? diagnostic.code
      : "other";
    if (diagnostic.pointer === "/winCount") record.pointer = diagnostic.pointer;
  }
  const result = envelope.result;
  if (record.command === "schema" && arg === "patch") record.scope = "patch";
  if (record.command === "inspect" && arg === "rules") record.scope = "rules";
  if (record.command === "edit" && result?.diff?.file === "rules.json") {
    const { before, after } = result.diff;
    record.dryRun = result.dryRun;
    record.targetThree = after.winCount === 3;
    record.speedPreserved = before.speed === after.speed;
    record.repairedZero = before.winCount === 0 && after.winCount === 3;
  }
  if ((record.command === "build" || record.command === "verify") && result) {
    record.manifest = revision(result.manifestHash);
    if (record.command === "build") record.dryRun = result.dryRun === true;
  }
  if (record.command === "play" && envelope.artifacts.length)
    record.capture = revision(envelope.artifacts[0].hash);
  if (record.command === "verify" && result)
    record.nested =
      result.base === "/play/" &&
      result.restart === true &&
      ["collect-three", "collect-3"].includes(result.case) &&
      result.winCount === 3;
}
process.stderr.write(JSON.stringify(record) + "\n");
process.stdout.write(out);
process.exitCode = record.exit;
