import fs from "node:fs";
import path from "node:path";
import { safe, fail, encode, hash, version } from "./common.mjs";
import { publish } from "./project.mjs";

// The browser verifiers supply all checkpoint names. Never turn a scene
// label, dialogue line or user-provided route name into a filename.
export function review(root, name) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) fail(4, "INVALID_OUTPUT");
  const dest = safe(path.join(root, name));
  if (fs.existsSync(dest)) fail(3, "DESTINATION_EXISTS");
  const files = {},
    frames = [];
  async function observe(
    page,
    checkpoint,
    state = {},
    { frozen = false } = {},
  ) {
    const { width, height } = page.viewportSize();
    const layout = width < 600 ? "mobile" : "desktop";
    const file = layout + "-" + checkpoint + ".png";
    if (
      !/^[a-z0-9-]+\.png$/.test(file) ||
      Object.hasOwn(files, file) ||
      frames.length >= 12
    )
      fail(6, "INVALID_CHECKPOINT");
    const layoutInfo = await page.evaluate(() => ({
      overflowX: Math.max(0, document.documentElement.scrollWidth - innerWidth),
      overflowY: Math.max(
        0,
        document.documentElement.scrollHeight - innerHeight,
      ),
      scrollY: window.scrollY,
    }));
    const options = { timeout: 6000, scale: "css" };
    const png = frozen
      ? await frozenFrame(page, options, { checkpoint, layout })
      : await page.screenshot(options);
    files[file] = png;
    frames.push({
      file,
      layout,
      checkpoint,
      width,
      height,
      ...layoutInfo,
      state,
      hash: hash(png),
    });
  }
  function save(template, cmd, revision, manifestHash, response) {
    for (const layout of ["desktop", "mobile"])
      if (frames.filter((f) => f.layout === layout).length < 2)
        fail(6, "INCOMPLETE_REVIEW", { layout });
    const report = {
      schemaVersion: 1,
      engineVersion: version,
      template,
      command: cmd,
      revision,
      manifestHash: manifestHash ?? null,
      frames,
    };
    files["review.json"] = encode(report);
    publish(dest, files);
    for (const [file, body] of Object.entries(files))
      response.artifacts.push({ path: name + "/" + file, hash: hash(body) });
    return { path: name + "/review.json", frames };
  }
  return { observe, save };
}

// Only use with a frozen game clock. Chromium may still be compositing the
// previous tick. Compare whole PNGs and fail if the viewport never settles.
export async function frozenFrame(page, options, details = {}) {
  let prior = await page.screenshot(options);
  for (let attempt = 0; attempt < 4; attempt++) {
    const next = await page.screenshot(options);
    if (prior.equals(next)) return next;
    prior = next;
  }
  fail(6, "UNSTABLE_VIEWPORT", details);
}
