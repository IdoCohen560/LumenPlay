# Isolated drawing extensions

Use a trusted Node 22 engine checkout with the locked development dependencies. The explicit `isolate` command runs a plain JS script through a separate Linux process. The browser receives validated drawing data and the built-in viewer. The extension never becomes a browser module.

```sh
npm run build
node cli/lumen.mjs schema frame --json
node cli/lumen.mjs isolate --file recipes/orbits.js --ticks 60 --dry-run --json
node cli/lumen.mjs isolate --file recipes/orbits.js --ticks 60 --out isolated-site --json
python3 -m http.server 8090 --bind 127.0.0.1 --directory isolated-site
```

Dry runs evaluate the extension and return hashes, counts and boundary frames. They leave no output directory. Use a fresh destination for each export. The [example](../recipes/orbits.js) returns six shapes per tick. Supply a synchronous `frame(tick)` function. Ticks start at zero and share one guest environment per invocation. Repeatable output requires deterministic guest logic.

- Source must be a single UTF-8 file up to 32 KiB. Request 1–240 frames, 60 by default. The viewer loops at a target 30 fps.
- Each frame contains up to 64 discs or boxes on a 640 × 360 canvas. Center coordinates are integers from −2048 to 2048. Size is a diameter or side length from 1 to 512 pixels. Colors use six hex digits after a hash. Serialized results must fit 64 KiB.
- The [launcher](../cli/isolate.mjs) requires Linux x64, the listed shared libraries, working Bubblewrap user and network namespaces and prlimit at fixed system paths. Unsupported configurations return `ISOLATION_UNAVAILABLE`. Do not bypass the check or disable system protections.
- Bubblewrap starts with a cleared environment, private namespaces, dropped capabilities and a read-only filesystem containing the runtime, bootstrap, libraries and selected dependencies. Input comes through stdin. Node runs with filesystem permissions limited to the bootstrap and installed guest libraries. The [worker](../cli/isolate-worker.mjs) provides no host callbacks to QuickJS in WebAssembly.
- QuickJS limits memory to 8 MiB, stack to 256 KiB and checks a 200 ms deadline at interrupts. Outer limits include two CPU seconds, 1 GiB of address space and a four-second subprocess timeout. Invalid drawings, resource failures and guest errors stop publication.

Use a trusted local workspace without concurrent writers. These checks cover the drawing protocol only. Do not run arbitrary game repositories, install guest dependencies or serve unknown HTML. Automated template verification retains its own source checks. The local tests cannot rule out flaws in the OS, runtime or third-party sandbox components.
