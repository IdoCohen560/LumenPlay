// Only the host environment can select local tools. Never use a game's PATH.
import fs from "node:fs";
import path from "node:path";
import { fail, requireValue, hash } from "./common.mjs";

export const bwrap = "/usr/bin/bwrap",
  limits = "/usr/bin/prlimit";
export function executable(file) {
  try {
    if (!path.isAbsolute(file) || !fs.statSync(file).isFile()) return false;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
export const speechFile = (espeak) =>
  espeak
    ? (process.env.LUMEN_ESPEAK ?? "/usr/bin/espeak-ng")
    : (process.env.LUMEN_FFMPEG ?? "/usr/bin/ffmpeg");
export function browserOptions(name) {
  const file = process.env.LUMEN_WEBKIT;
  if (name === "webkit" && file && file !== "1") {
    if (!path.isAbsolute(file))
      fail(5, "BROWSER_UNAVAILABLE", {
        browser: name,
        remedy: "Use an absolute trusted LUMEN_WEBKIT launcher or unset it.",
      });
    return { executablePath: file };
  }
  return {};
}
const browsers = ["chromium", "firefox", "webkit"];
const remedies = {
  ...Object.fromEntries(
    browsers.map((name) => [
      name,
      "Provision the matching playwright " +
        name +
        " browser and system libraries on the host.",
    ]),
  ),
  webgl2:
    "Check Chromium and WebGL2 support. Use a 2D template for hosts without WebGL2.",
  flite:
    "Set LUMEN_FFMPEG to an absolute trusted FFmpeg executable with Flite SLT or omit --speech for captions.",
  "espeak-ng":
    "Set LUMEN_ESPEAK to an absolute trusted eSpeak NG executable or omit --speech for captions.",
  isolate:
    "Use Linux x64 with Bubblewrap, user namespaces, prlimit and the pinned QuickJS packages.",
};
export async function inventory() {
  const tools = {};
  function record(name, present, files) {
    tools[name] = {
      status: present ? "present" : "missing",
      checked: false,
      files,
      probe: "doctor --probe " + name,
      remedy: remedies[name],
    };
  }
  const pw = await import("playwright").catch(() => null);
  for (const name of browsers) {
    let present = false;
    try {
      present =
        !!pw &&
        executable(
          browserOptions(name).executablePath ?? pw[name].executablePath(),
        );
    } catch {}
    record(name, present, "browser executable");
  }
  record(
    "webgl2",
    tools.chromium.status === "present",
    "Chromium executable only",
  );
  record("flite", executable(speechFile(false)), "FFmpeg executable");
  record("espeak-ng", executable(speechFile(true)), "eSpeak NG executable");
  record(
    "isolate",
    process.platform === "linux" &&
      process.arch === "x64" &&
      executable(bwrap) &&
      executable(limits),
    "Linux x64, Bubblewrap and prlimit",
  );
  return tools;
}
// No project code, network, oscillator or speaker output. Only a real click
// advances the context. A missing audio API must not fail the canvas probe.
export async function audioProbe(page) {
  const available = await page.evaluate(() => {
    if (typeof AudioContext !== "function") return false;
    const button = document.createElement("button");
    button.textContent = "Check audio";
    button.onclick = async () => {
      try {
        const context = new AudioContext();
        try {
          await context.resume();
          button.dataset.started = context.state;
        } finally {
          await context.close();
        }
        button.dataset.result =
          button.dataset.started === "running" && context.state === "closed"
            ? "running-then-closed"
            : "failed";
      } catch {
        button.dataset.result = "failed";
      }
    };
    document.body.append(button);
    return true;
  });
  if (!available) return "unavailable";
  try {
    await page.click("button", { timeout: 3000 });
    const result = page.locator("button[data-result]");
    return await result.getAttribute("data-result", { timeout: 3000 });
  } catch (error) {
    if (error.name === "TimeoutError") return "timeout";
    throw error;
  }
}
async function canvasProbe(tool) {
  const webgl = tool === "webgl2";
  const name = webgl ? "chromium" : tool;
  const engine = (await import("playwright"))[name];
  const browser = await engine.launch({
    ...browserOptions(name),
    timeout: 10000,
    ...(webgl ? { args: ["--enable-unsafe-swiftshader"] } : {}),
  });
  try {
    const page = await browser.newPage({
      serviceWorkers: "block",
      offline: true,
    });
    const pixels = await page.evaluate((glMode) => {
      const c = document.createElement("canvas");
      c.width = c.height = 1;
      if (glMode) {
        const gl = c.getContext("webgl2");
        if (!gl) return false;
        gl.clearColor(0, 1, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        const pixel = new Uint8Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return gl.getError() === gl.NO_ERROR && pixel.join() === "0,255,0,255";
      }
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#00ff00";
      ctx.fillRect(0, 0, 1, 1);
      return ctx.getImageData(0, 0, 1, 1).data.join() === "0,255,0,255";
    }, webgl);
    if (!pixels) throw Error("Canvas check failed");
    return {
      browser: browser.version(),
      engine: name,
      context: webgl ? "webgl2" : "2d",
      pixels,
      webAudio: await audioProbe(page),
    };
  } finally {
    await browser.close();
  }
}
export async function probe(tool) {
  requireValue(Object.hasOwn(remedies, tool), "UNKNOWN_PROBE", {
    choices: Object.keys(remedies),
  });
  const result = { tool, checked: true };
  try {
    if (tool === "isolate") {
      const { evaluate } = await import("./isolate.mjs");
      const frames = evaluate(
        'function frame(tick){return [{kind:"disc",x:tick,y:0,size:2,color:"#ffffff"}]}',
        2,
      );
      if (frames[0][0].x !== 0 || frames[1][0].x !== 1)
        throw Error("Frame mismatch");
      return { ...result, frames: frames.length };
    }
    if (tool === "flite" || tool === "espeak-ng") {
      const { speechTool, narrate } = await import("./sound.mjs");
      const espeak = tool === "espeak-ng";
      const { wav, duration, peak } = narrate(
        speechTool(espeak),
        "Ready.",
        espeak ? "en" : "slt",
      );
      return { ...result, language: "en", duration, peak, hash: hash(wav) };
    }
    return { ...result, ...(await canvasProbe(tool)) };
  } catch {
    fail(5, "PROBE_FAILED", { tool, remedy: remedies[tool] });
  }
}
