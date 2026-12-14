import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { fail } from "./common.mjs";
export async function shaders() {
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    const module = readFileSync(new URL("../dist/shaders.js", import.meta.url));
    await page.route("**/*", (route) => {
      switch (route.request().url()) {
        case "https://fixture.test/":
          return route.fulfill({
            contentType: "text/html",
            body: "<canvas width=3 height=3></canvas>",
          });
        case "https://fixture.test/shaders.js":
          return route.fulfill({
            contentType: "text/javascript",
            body: module,
          });
        default:
          return route.abort();
      }
    });
    await page.goto("https://fixture.test/");
    const report = await page.evaluate(async () => {
      const { compositor, warmup, ShaderError } = await import("./shaders.js");
      const gl = document.querySelector("canvas").getContext("webgl2");
      if (!gl) return null;
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      for (const flag of [gl.TEXTURE_MAG_FILTER, gl.TEXTURE_MIN_FILTER])
        gl.texParameteri(gl.TEXTURE_2D, flag, gl.NEAREST);
      for (const flag of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, flag, gl.CLAMP_TO_EDGE);
      const input = new Uint8Array(36);
      input.fill(255, 16, 20);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        3,
        3,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        input,
      );
      let compiled = 0;
      const compile = gl.compileShader.bind(gl);
      gl.compileShader = (s) => {
        compiled++;
        compile(s);
      };
      const tiers = ["low", "high"].map((tier) => {
        const before = compiled;
        const pass = compositor(gl, tier);
        const warmed = compiled - before;
        const effect = pass.present(texture);
        const pixel = new Uint8Array(4);
        gl.readPixels(1, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        const bypass = pass.present(texture, false);
        pass.dispose();
        return {
          tier,
          warmed,
          effect,
          bypass,
          red: pixel[0],
          lateCompiles: compiled - before - warmed,
        };
      });
      gl.deleteTexture(texture);
      let fault;
      try {
        warmup(
          gl,
          {
            fixture: {
              vertex: "#version 300 es\nvoid main(){gl_Position=vec4(0.);}",
              fragment:
                "#version 300 es\nprecision highp float;\nvoid main(){invalidToken;}",
            },
          },
          "high",
        );
      } catch (e) {
        if (!(e instanceof ShaderError)) throw e;
        fault = {
          stage: e.stage,
          line: e.line,
          variant: e.variant,
          excerpt: e.source.split("\n")[e.line - 1],
        };
      }
      return { tiers, fault, error: gl.getError() };
    });
    if (!report) fail(5, "WEBGL2_UNAVAILABLE");
    const [low, high] = report.tiers;
    if (
      report.error ||
      low.red !== 255 ||
      Math.abs(high.red - 128) > 1 ||
      low.effect !== "copy" ||
      high.effect !== "soften" ||
      low.warmed !== 2 ||
      high.warmed !== 4 ||
      report.tiers.some((t) => t.lateCompiles || t.bypass !== "copy") ||
      report.fault?.line !== 3 ||
      report.fault.stage !== "fragment"
    )
      fail(3, "SHADER_PROBE_FAILED", { report });
    return report;
  } finally {
    await browser.close();
  }
}
