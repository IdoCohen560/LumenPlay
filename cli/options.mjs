import { parseArgs } from "node:util";

// Keep command receipts and the executable in sync for flags in any position.
export const options = {};
for (const key of [
  "json",
  "stdin",
  "zip",
  "play",
  "help",
  "dry-run",
  "speech",
  "player",
  "cover",
  "solve",
  "timing",
  "soundtrack",
  "viewer",
  "bc1",
])
  options[key] = { type: "boolean" };
for (const key of [
  "probe",
  "protocol",
  "review",
  "digest",
  "target",
  "browser",
  "run",
  "pairs",
  "bvh",
  "ticks",
  "rules",
  "routes",
  "sites",
  "covers",
  "skin",
  "score",
  "changes",
  "units",
  "baseline",
  "environment",
  "seconds",
  "timeout-ms",
  "project",
  "seed",
  "template",
  "file",
  "request-id",
  "revision",
  "case",
  "capture",
  "base",
  "out",
  "build",
])
  options[key] = { type: "string" };

export function parseInvocation(args) {
  const parsed = parseArgs({
    args,
    options,
    allowPositionals: true,
    tokens: true,
  });
  const [command = "help", arg, ...rest] = parsed.positionals;
  return {
    values: parsed.values,
    tokens: parsed.tokens,
    cmd: parsed.values.help ? "help" : command,
    arg: parsed.values.help ? command : arg,
    rest,
  };
}
