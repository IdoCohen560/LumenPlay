import { createServer } from "node:http";
import { once } from "node:events";

// The route set contains only the in-memory release fixture. No filesystem fallback.
export async function serveFixture(site, cache = false) {
  const requests = [];
  const server = createServer((req, res) => {
    const file = req.url.slice("/games/".length);
    if (
      req.headers.host !== "127.0.0.1:" + server.address().port ||
      req.method !== "GET" ||
      !req.url.startsWith("/games/") ||
      !Object.hasOwn(site, file)
    ) {
      res.writeHead(404);
      res.end();
      return;
    }
    requests.push(file);
    const mime = {
      html: "text/html",
      css: "text/css",
      js: "text/javascript",
      json: "application/json",
      png: "image/png",
      glb: "model/gltf-binary",
      wav: "audio/wav",
      ktx: "image/ktx",
    }[file.split(".").at(-1)];
    res.writeHead(200, {
      "Content-Type": mime ?? "text/plain",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": cache ? "private, max-age=3600" : "no-store",
    });
    res.end(site[file]);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    origin: "http://127.0.0.1:" + server.address().port,
    requests,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
