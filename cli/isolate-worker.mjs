// This trusted bootstrap only runs inside the private mount, PID and network namespaces.
import { readFileSync } from "node:fs";
import variant from "@jitl/quickjs-wasmfile-release-sync";
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";
if (process.execPath !== "/node" || import.meta.url !== "file:///worker.mjs")
  process.exit(22);
const module = await newQuickJSWASMModuleFromVariant(variant);
const vm = module.newContext();
vm.runtime.setMemoryLimit(8 * 1024 * 1024);
vm.runtime.setMaxStackSize(256 * 1024);
const deadline = performance.now() + 200;
vm.runtime.setInterruptHandler(() => performance.now() > deadline);
const { source, ticks } = JSON.parse(readFileSync(0, "utf8"));
// The script and all serialization code execute as guest code. Never dump guest objects to JS.
const result = vm.evalCode(
  '"use strict";\n' +
    source +
    "\n;JSON.stringify(Array.from({length:" +
    ticks +
    "},(_,i)=>frame(i)))",
  "extension.js",
  { type: "global" },
);
if (result.error) {
  result.error.dispose();
  process.exitCode = 20;
} else {
  if (vm.typeof(result.value) !== "string") process.exitCode = 20;
  else {
    const value = vm.getString(result.value);
    if (Buffer.byteLength(value) > 65536) process.exitCode = 21;
    else process.stdout.write(value);
  }
  result.value.dispose();
}
vm.dispose();
