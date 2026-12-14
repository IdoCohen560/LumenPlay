import { chromium } from "playwright";
import fs from "node:fs";
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import os from "node:os";
import { initialize, authorProject } from "../cli/author-project.mjs";

test("R01 cached scenery matches direct rendering during play, lighting changes, camera changes and context restoration", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lp-scenery-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = path.join(dir, "Island");
  initialize(project, "adventure", {});
  const file = path.join(project, "adventure.json");
  const game = JSON.parse(fs.readFileSync(file));
  game.quality = {
    resolution: "full",
    targetHz: 60,
    shadows: "off",
    antialias: false,
  };
  fs.writeFileSync(file, JSON.stringify(game));
  await authorProject(project, "build", undefined, {}, { artifacts: [] });
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  t.after(() => browser.close());
  await checkScene(path.join(project, "build"), browser);
});

// Compare pixels immediately within a single frame, before animation advances.
async function checkScene(root, browser) {
  const files = JSON.parse(
      fs.readFileSync(path.join(root, "lumen-build.json")),
    ).hashes,
    origin = "https://scenery.test/";
  const page = await browser.newPage({
    hasTouch: true,
    viewport: { width: 720, height: 510 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  const marker = "if (backdrop.render(camera)) return;";
  const script = fs.readFileSync(
    path.join(
      root,
      Object.keys(files).find((k) => k.endsWith("/game.js")),
    ),
    "utf8",
  );
  assert.equal(script.split(marker).length, 2);
  const body = script
    .replace(
      marker,
      `{
  if (backdrop.render(camera)) {
  if(window.checkFrame && !backdrop.refreshed){
    const gl=context;
    const read=()=>{
      const pixels=new Uint8Array(canvas.width*canvas.height*4);
      gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      return pixels;
    };
    const cached=read(),dynamic=renderer.info.render.triangles;
    renderer.render(scene,camera);
    const direct=read();
    let total=0,max=0,over=0,opaque=0;
    for(let i=0;i<cached.length;i++){
      const delta=Math.abs(cached[i]-direct[i]);
      total+=delta;
      if(delta>3)over++;
      if(i%4===3 && cached[i]===255)opaque++;
      max=Math.max(max,delta);
    }
    window.lastFrame={max,over,mean:total/direct.length,opaque,dynamic,triangles:renderer.info.render.triangles,width:canvas.width,error:gl.getError()};
    window.checkFrame=false;
  }
  return;
  }
}`,
    )
    .replace(
      "renderer.render(scene, camera);",
      "renderer.render(scene, camera);window.direct=renderer.info.render.triangles;",
    );
  await page.route("**/*", (route) => {
    const url = route.request().url(),
      key = url.slice(origin.length) || "index.html";
    if (!url.startsWith(origin) || !Object.hasOwn(files, key))
      return route.abort();
    return route.fulfill(
      key.endsWith("/game.js")
        ? { body, contentType: "text/javascript" }
        : { path: path.join(root, key) },
    );
  });
  async function compare() {
    await page.evaluate(() => (window.checkFrame = true));
    await page.waitForFunction(() => !window.checkFrame, null, {
      timeout: 15000,
    });
    const frame = await page.evaluate(() => window.lastFrame);
    assert.equal(frame.error, 0);
    assert.ok(frame.opaque > 50000);
    assert.ok(frame.dynamic + 7000 < frame.triangles);
    assert.ok(frame.mean < 0.02 && frame.over < 12, JSON.stringify(frame));
  }
  try {
    await page.goto(origin);
    await page.tap("#begin");
    await page.tap("#forward");
    await compare();
    await page.tap("#points .next");
    await compare();
    await page.waitForFunction(
      () => document.querySelector("#count").textContent === "1",
    );
    await compare();
    await page.tap("#view");
    await compare();
    await page.setViewportSize({ width: 390, height: 844 });
    await compare();
    await page.evaluate(() => {
      const gl = document.querySelector("canvas").getContext("webgl2");
      const ext = gl.getExtension("WEBGL_lose_context");
      gl.canvas.addEventListener(
        "webglcontextlost",
        () => setTimeout(() => ext.restoreContext(), 100),
        { once: true },
      );
      ext.loseContext();
    });
    await page.waitForFunction(
      () =>
        !document.querySelector("canvas").getContext("webgl2").isContextLost(),
    );
    await compare();
    // Simulate a driver refusing the next allocation and force a refresh.
    await page.evaluate(() => {
      const gl = document.querySelector("canvas").getContext("webgl2");
      const check = gl.checkFramebufferStatus.bind(gl);
      gl.checkFramebufferStatus = (target) => {
        window.failedTarget = true;
        gl.checkFramebufferStatus = check;
        return gl.FRAMEBUFFER_UNSUPPORTED;
      };
      document.querySelector("#view").click();
    });
    await page.waitForFunction(
      () => window.failedTarget && window.direct > 12000,
    );
    await page.tap("#points .next");
    await page.waitForFunction(
      () => document.querySelector("#count").textContent === "2",
    );
  } finally {
    await page.close();
    assert.deepEqual(errors, []);
  }
}
