import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { pathToFileURL } from "node:url";
const mime = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".wav": "audio/wav",
  ".json": "application/json",
  ".png": "image/png",
};
export function serve(port) {
  return createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.url === "/" || req.url === "/demo")
      return res.writeHead(302, { Location: "/demo/" }).end();
    const path = ["/demo/", "/orbit/"].includes(req.url)
      ? req.url + "index.html"
      : req.url;
    if (
      /^\/(node_modules\/three\/build\/three\.(core|module)\.min\.js|orbit\/(index\.html|game\.js)|dist\/(world|index)\.js|demo\/(game\.js|style\.css|index\.html|media\/[\w-]+\.(png|wav|json)))$/.test(
        path,
      )
    ) {
      try {
        const body = await readFile(new URL("." + path, import.meta.url));
        return res
          .writeHead(200, { "Content-Type": mime[extname(path)] })
          .end(body);
      } catch {}
    }
    res.writeHead(404).end();
  }).listen(port, "127.0.0.1");
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  serve(4173).on("listening", () => console.log("http://127.0.0.1:4173/demo/"));
}
