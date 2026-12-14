import { bwrap, limits } from "./tools.mjs";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  read,
  parse,
  encode,
  hash,
  fail,
  requireValue,
  safe,
} from "./common.mjs";
import { array, record, integer, check, color } from "./recipe.mjs";
import { publish } from "./project.mjs";
const position = integer(-2048, 2048);
export const frameSchema = array(
  record({
    kind: { enum: ["disc", "box"] },
    x: position,
    y: position,
    size: integer(1, 512),
    color,
  }),
  64,
);
const runtime = fileURLToPath(new URL("../", import.meta.url));
function unavailable() {
  fail(5, "ISOLATION_UNAVAILABLE", {
    remedy:
      "Use the Linux x64 runner with working Bubblewrap namespaces, prlimit, Node 22 and the pinned development dependencies.",
  });
}
export function evaluate(source, ticks) {
  if (
    process.platform !== "linux" ||
    process.arch !== "x64" ||
    !fs.existsSync(bwrap) ||
    !fs.existsSync(limits)
  )
    unavailable();
  const args = [
    "--as=1073741824",
    "--cpu=2",
    "--core=0",
    "--nofile=48",
    "--fsize=0",
    "--",
    bwrap,
    "--unshare-all",
    "--unshare-user",
    "--unshare-net",
    "--disable-userns",
    "--new-session",
    "--die-with-parent",
    "--cap-drop",
    "ALL",
    "--clearenv",
    "--ro-bind",
    process.execPath,
    "/node",
    "--ro-bind",
    path.join(runtime, "cli/isolate-worker.mjs"),
    "/worker.mjs",
  ];
  for (const lib of [
    "libdl.so.2",
    "libstdc++.so.6",
    "libm.so.6",
    "libgcc_s.so.1",
    "libpthread.so.0",
    "libc.so.6",
    "/lib64/ld-linux-x86-64.so.2",
  ]) {
    const file = lib.startsWith("/") ? lib : "/lib/x86_64-linux-gnu/" + lib;
    args.push("--ro-bind", file, file);
  }
  for (const pkg of [
    "quickjs-emscripten-core",
    "@jitl/quickjs-ffi-types",
    "@jitl/quickjs-wasmfile-release-sync",
  ]) {
    const dir = "node_modules/" + pkg;
    args.push("--ro-bind", path.join(runtime, dir), "/" + dir);
  }
  args.push(
    "--remount-ro",
    "/",
    "--chdir",
    "/",
    "--",
    "/node",
    "--disable-wasm-trap-handler",
    "--max-old-space-size=48",
    "--permission",
    "--allow-fs-read=/node_modules",
    "--allow-fs-read=/worker.mjs",
    "/worker.mjs",
  );
  const r = spawnSync(limits, args, {
    input: JSON.stringify({ source, ticks }),
    cwd: "/",
    env: {},
    timeout: 4000,
    killSignal: "SIGKILL",
    maxBuffer: 65536,
  });
  if (
    r.status === 20 ||
    r.status === 21 ||
    r.error?.code === "ETIMEDOUT" ||
    r.error?.code === "ENOBUFS"
  )
    fail(6, r.status === 21 ? "EXTENSION_OUTPUT_LIMIT" : "EXTENSION_REJECTED");
  if (r.status !== 0) unavailable();
  const frames = parse(r.stdout.toString("utf8"), "extension output");
  check(array(frameSchema, ticks, ticks), frames, "");
  return frames;
}
export function isolate(root, v) {
  const ticks = Number(v.ticks ?? 60);
  requireValue(
    Number.isInteger(ticks) && ticks >= 1 && ticks <= 240,
    "INVALID_TICKS",
  );
  const output = v.out ?? "isolated-site";
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(output), "INVALID_OUTPUT");
  const source = read(
    v.file ?? path.join(root, "extension.js"),
    "extension",
    32768,
  );
  const frames = evaluate(source, ticks);
  if (!v["dry-run"]) {
    const files = { "frames.json": JSON.stringify(frames) };
    for (const file of ["index.html", "preview.js", "style.css", "../LICENSE"])
      files[path.basename(file)] = fs.readFileSync(
        new URL("../isolate-preview/" + file, import.meta.url),
      );
    publish(safe(path.join(root, output)), files);
  }
  return {
    output,
    dryRun: !!v["dry-run"],
    ticks,
    sourceHash: hash(source),
    digest: hash(encode(frames)),
    shapes: frames.reduce((count, f) => count + f.length, 0),
    first: frames[0],
    last: frames.at(-1),
  };
}
