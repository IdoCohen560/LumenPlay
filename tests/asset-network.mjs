import { chromium, firefox, webkit } from "playwright";
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

for (const engine of [
  chromium,
  firefox,
  ...(process.env.LUMEN_WEBKIT ? [webkit] : []),
]) {
  test(
    "DATA03 bounded same-origin downloads and shared timeout recovery in " +
      engine.name(),
    { timeout: 45000 },
    async (t) => {
      const script = readFileSync("dist/assets.js");
      const unexpected = [];
      let stalled = 0,
        redirect = 0;
      const server = createServer((req, res) => {
        if (req.url === "/nested/game/") {
          res.setHeader("Content-Type", "text/html");
          res.setHeader("Set-Cookie", "private=fixture; Path=/");
          return res.end('<link rel="icon" href="data:,">');
        }
        if (req.url === "/nested/game/assets.js") {
          res.setHeader("Content-Type", "text/javascript");
          return res.end(script);
        }
        if (req.headers.cookie) unexpected.push("credential");
        if (req.url === "/nested/game/a.bin") {
          if (++stalled === 1) {
            res.writeHead(200, { "Content-Length": 4 });
            res.write("te");
            return;
          }
          return res.end("test");
        }
        if (req.url === "/nested/game/b.bin") {
          redirect++;
          res.writeHead(302, { Location: "/forbidden" });
          return res.end();
        }
        unexpected.push(req.url);
        res.writeHead(404);
        res.end();
      });
      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      t.after(() => {
        server.close();
        server.closeAllConnections();
      });
      const browser = await engine.launch(
        engine === webkit && process.env.LUMEN_WEBKIT !== "1"
          ? { executablePath: process.env.LUMEN_WEBKIT }
          : {},
      );
      t.after(() => browser.close());
      const page = await browser.newPage({ serviceWorkers: "block" });
      await page.goto(
        "http://127.0.0.1:" + server.address().port + "/nested/game/",
      );
      const result = await page.evaluate(async (sha256) => {
        const { assetRegistry, assetStore, fetchAsset } = await import(
          "./assets.js"
        );
        const base = new URL(location.href);
        const a = {
          id: "a",
          path: "a.bin",
          dependencies: [],
          bytes: 4,
          decodedBytes: 4,
          origin: "test",
          license: "MIT",
          sha256,
        };
        const store = assetStore(
          assetRegistry({ schemaVersion: 1, assets: [a] }),
          4,
          (item, signal) =>
            fetchAsset(item, base, signal, { timeoutMs: 1000, retries: 1 }),
          () => {},
        );
        const [first, second] = await Promise.all([
          store.acquire(["a"]),
          store.acquire(["a"]),
        ]);
        const value = first.values.get("a");
        const shared = value === second.values.get("a");
        first.release();
        second.release();
        store.destroy();
        const rejected = await fetchAsset(
          { ...a, path: "b.bin" },
          base,
          undefined,
          { retries: 1 },
        ).then(
          () => false,
          () => true,
        );
        return {
          cookie: document.cookie,
          text: new TextDecoder().decode(value),
          shared,
          rejected,
        };
      }, createHash("sha256").update("test").digest("hex"));
      assert.deepEqual(result, {
        cookie: "private=fixture",
        text: "test",
        shared: true,
        rejected: true,
      });
      assert.equal(stalled, 2);
      assert.equal(redirect, 1);
      assert.deepEqual(unexpected, []);
    },
  );
}
