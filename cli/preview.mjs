import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { extname } from "node:path";
import { snapshot } from "./project.mjs";
import { requireValue } from "./common.mjs";
import { puzzle } from "./scene.mjs";

// Only the isolated development response contains this polling client.
// Read validated scene data. Never fetch or evaluate code from a watched file.
function watch(onScene) {
  let previous;
  const status = document.createElement("small");
  document.querySelector("main").append(status);
  async function poll() {
    try {
      const reply = await fetch("./_scene", {
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
      });
      const data = await reply.json();
      if (data.error) status.textContent = "Keeping last scene · " + data.error;
      else if (previous !== data.revision || status.dataset.error) {
        onScene(data.scene);
        previous = data.revision;
        status.textContent = "Live · " + previous.slice(7, 15);
      }
      status.dataset.error = data.error || "";
    } catch {
      status.textContent = "Preview disconnected";
      return;
    }
    setTimeout(poll, 550);
  }
  poll();
}
export async function preview(root, files, seconds) {
  requireValue(
    Number.isInteger(seconds) && seconds >= 1 && seconds <= 3600,
    "INVALID_PREVIEW_LIFETIME",
  );
  const prefix = "/" + randomUUID() + "/";
  const mime = {
    ".js": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".html": "text/html",
    ".png": "image/png",
    ".wav": "audio/wav",
    ".glb": "model/gltf-binary",
    ".ktx": "image/ktx",
  };
  const prism = Object.hasOwn(files, "scene.json");
  const assets = { ...files };
  if (prism) {
    const marker = "const level = board(world2D(data));";
    requireValue(
      assets["game.js"].includes(marker),
      "UNSUPPORTED_PREVIEW_SOURCE",
    );
    assets["game.js"] = assets["game.js"]
      .replace(marker, "let level = board(world2D(data));")
      .replace(
        "  function move(dir) {",
        "(" +
          watch.toString() +
          ")(candidate=>{ const next=board(world2D(candidate)); const keep=JSON.stringify(next.initial)===JSON.stringify(level.initial)&&history.every(s=>![s.player,...s.stones].some(i=>next.walls.has(i)));level=next;if(!keep){history.splice(0,history.length,level.initial);moves.length=0}render() });\n  function move(dir) {",
      );
  }
  const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' blob:; connect-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    );
    const host = "127.0.0.1:" + server.address().port;
    if (
      req.headers.host !== host ||
      req.method !== "GET" ||
      !req.url.startsWith(prefix)
    )
      return res.writeHead(404).end();
    const name = req.url.slice(prefix.length) || "index.html";
    if (prism && name === "_scene") {
      res.setHeader("Content-Type", "application/json");
      try {
        const { scene, revision } = snapshot(root);
        puzzle(scene);
        return res.end(JSON.stringify({ scene, revision }));
      } catch (e) {
        return res.end(
          JSON.stringify({ error: e.diagnostic?.code || "RELOAD_FAILED" }),
        );
      }
    }
    if (!Object.hasOwn(assets, name)) return res.writeHead(404).end();
    res.setHeader(
      "Content-Type",
      mime[extname(name)] ?? "application/octet-stream",
    );
    res.end(assets[name]);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const timer = setTimeout(stop, seconds * 1000);
  function stop() {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections();
    process.off("SIGTERM", stop);
    process.off("SIGINT", stop);
  }
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  return {
    url: "http://127.0.0.1:" + server.address().port + prefix,
    pid: process.pid,
    seconds,
    stop: "SIGINT or SIGTERM",
    watch: prism ? ["scene.json"] : [],
  };
}
