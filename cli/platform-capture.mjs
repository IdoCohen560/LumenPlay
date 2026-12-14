import { frozenFrame } from "./review.mjs";
import { renderLevel, checkPlayback } from "./platform-audio.mjs";
import fs from "node:fs";
import path from "node:path";
import { platformer } from "../dist/platform.js";
import {
  read,
  readBytes,
  parse,
  requireValue,
  safe,
  fail,
  hash,
  encode,
  version,
} from "./common.mjs";
import { publish } from "./project.mjs";
import { check, record, array, integer, string } from "./recipe.mjs";

export const shotsSchema = record({
  schemaVersion: { const: 1 },
  shots: array(
    record({
      level: integer(1, 12),
      at: string(
        10,
        "^(0|[1-9][0-9]{0,4}|jump|land|fall|bell|checkpoint|finish)$",
      ),
    }),
    12,
    1,
  ),
});

export function capturePlan(root, v, recipe, inputs, levels) {
  const output = v.out;
  requireValue(
    typeof output === "string" &&
      /^[a-zA-Z0-9_-]{1,64}$/.test(output) &&
      output !== v.build,
    "INVALID_CAPTURE_OUTPUT",
  );
  const dest = safe(path.join(root, output));
  if (fs.existsSync(dest)) fail(3, "DESTINATION_EXISTS");
  const spec =
    v.capture === undefined
      ? { shots: [] }
      : parse(read(v.capture, "shots"), "shots");
  if (v.capture !== undefined) check(shotsSchema, spec, "");
  const points = levels.map(() => new Map());
  for (const [index, { level, at }] of spec.shots.entries()) {
    const pointer = "/shots/" + index;
    const stage = levels[level - 1];
    requireValue(stage, "SHOT_LEVEL", { pointer });
    const tick = /^\d+$/.test(at)
      ? Number(at)
      : stage.frames
          .flatMap((f) => f.events)
          .find((e) => e.signals.includes(at))?.tick;
    requireValue(
      tick !== undefined && tick <= stage.ticks,
      "SHOT_UNREACHABLE",
      { pointer, level, at, lastTick: stage.ticks },
    );
    const map = points[level - 1];
    requireValue(!map.has(tick), "DUPLICATE_SHOT", { pointer, level, tick });
    map.set(tick, { level, tick, at });
  }
  for (const [i, map] of points.entries()) {
    if (!map.size) continue;
    const game = platformer(recipe.levels[i]);
    let tick = 0;
    if (map.has(0)) map.get(0).state = game.state();
    for (const action of inputs.routes[i])
      for (let n = 0; n < action.ticks; n++) {
        game.step(action);
        if (map.has(++tick)) map.get(tick).state = game.state();
      }
  }
  const routes = hash(encode(inputs));
  const baseline =
    v.baseline === undefined
      ? null
      : parse(read(v.baseline, "baseline", 131072), "baseline");
  const references = [];
  if (v.baseline !== undefined) {
    requireValue(
      baseline?.schemaVersion === 1 &&
        baseline.routes === routes &&
        Array.isArray(baseline.frames) &&
        baseline.frames.length === spec.shots.length * 2,
      "INCOMPATIBLE_BASELINE",
    );
    const digest = (h) =>
      typeof h === "string" && /^sha256:[0-9a-f]{64}$/.test(h);
    if (v.soundtrack) {
      const tracks = baseline.audio?.tracks;
      requireValue(
        Array.isArray(tracks) &&
          tracks.length === levels.length &&
          tracks.every(
            (t, i) => t?.level === i + 1 && digest(t.hash) && digest(t.cueHash),
          ),
        "INCOMPATIBLE_BASELINE",
      );
    }
    if (v.soundtrack)
      for (const [i, level] of levels.entries()) {
        const size = 44 + 800 * (level.ticks + 60);
        const bytes = readBytes(
          path.join(path.dirname(v.baseline), "level-" + (i + 1) + ".wav"),
          size,
          "baseline audio",
        );
        requireValue(
          bytes.length === size &&
            hash(bytes) === baseline.audio.tracks[i].hash,
          "INCOMPATIBLE_BASELINE",
          { level: i + 1 },
        );
        references.push(bytes);
      }
    let index = 0;
    for (const mode of ["keyboard", "touch"])
      for (const map of points)
        for (const tick of [...map.keys()].sort((a, b) => a - b)) {
          const frame = baseline.frames[index++];

          requireValue(
            frame?.mode === mode &&
              frame.tick === tick &&
              frame.level === map.get(tick).level &&
              digest(frame.png) &&
              digest(frame.canvas),
            "INCOMPATIBLE_BASELINE",
            { index: index - 1 },
          );
        }
  }
  const frames = [],
    files = {};
  let bytes = 0;
  let chromium;
  const audio = v.soundtrack
    ? { rate: 24000, playback: [], tracks: [] }
    : undefined;
  return {
    reviewAudio: !audio
      ? undefined
      : async (page, mode, activate) => {
          chromium ??= page.context().browser().version();
          audio.playback.push(await checkPlayback(page, mode, activate));
          if (mode === "keyboard")
            for (const [i, route] of inputs.routes.entries())
              audio.tracks.push(
                await renderLevel(
                  page,
                  i,
                  route,
                  levels[i],
                  files,
                  recipe.score,
                ),
              );
        },
    points: points.map((map) =>
      [...map.values()].sort((a, b) => a.tick - b.tick),
    ),
    async take(page, mode, point, actual, held = []) {
      const { level, tick, state } = point;
      chromium ??= page.context().browser().version();
      if (JSON.stringify(actual) !== JSON.stringify(state))
        fail(6, "PLATFORM_DIVERGENCE", {
          mode,
          level,
          tick,
          actual,
          expected: state,
        });
      const info = await page.evaluate(async (held) => {
        for (const button of document.querySelectorAll("button"))
          button.toggleAttribute("data-held", held.includes(button.id));
        const canvas = document.querySelector("canvas");
        const pixels = canvas
          .getContext("2d")
          .getImageData(0, 0, canvas.width, canvas.height).data;
        const digest = await crypto.subtle.digest("SHA-256", pixels);
        return {
          canvas:
            "sha256:" +
            Array.from(new Uint8Array(digest), (b) =>
              b.toString(16).padStart(2, "0"),
            ).join(""),
          ...(window.readPose() ? { pose: window.readPose() } : {}),
          score: document.getElementById("score").textContent,
          title: document.getElementById("level").textContent,
        };
      }, held);
      const file = mode + "-" + level + "-" + tick + ".png";
      const data = await frozenFrame(
        page,
        { timeout: 5000 },
        { mode, level, tick },
      );
      bytes += data.length;
      if (bytes > 24 * 1024 * 1024) fail(6, "CAPTURE_LIMIT");
      files[file] = data;
      frames.push({
        ...point,
        mode,
        held,
        viewport: page.viewportSize(),
        ...info,
        file,
        png: hash(data),
      });
    },
    save(site, response) {
      const manifest = {
        schemaVersion: 1,
        engineVersion: version,
        chromium,
        site: hash(
          encode([...site].map(([name, data]) => [name, hash(data)]).sort()),
        ),
        routes,
        ...(audio ? { audio } : {}),
        frames,
      };
      files["manifest.json"] = encode(manifest);
      publish(dest, files);
      for (const [file, data] of Object.entries(files))
        response.artifacts.push({
          path: output + "/" + file,
          hash: hash(data),
        });
      if (baseline) {
        const changes = frames.flatMap(
          ({ level, tick, mode, png, canvas }, i) => {
            const old = baseline.frames[i];
            return old.png === png && old.canvas === canvas
              ? []
              : [
                  {
                    level,
                    tick,
                    mode,
                    viewportChanged: old.png !== png,
                    canvasChanged: old.canvas !== canvas,
                  },
                ];
          },
        );
        const tracks = audio?.tracks.flatMap(({ level, file, cueHash }, i) => {
          const previous = references[i],
            current = files[file];
          // Browser mixing order can vary by one integer step after quantization.
          let maxDelta = 0;
          for (let j = 44; j < current.length; j += 2)
            maxDelta = Math.max(
              maxDelta,
              Math.abs(current.readInt16LE(j) - previous.readInt16LE(j)),
            );
          const wavChanged =
            maxDelta > 1 ||
            !current.subarray(0, 44).equals(previous.subarray(0, 44));
          const cuesChanged = cueHash !== baseline.audio.tracks[i].cueHash;
          return wavChanged || cuesChanged
            ? [{ level, wavChanged, cuesChanged, maxDelta }]
            : [];
        });
        if (tracks?.length)
          fail(6, "PLATFORM_AUDIO_MISMATCH", { output, tracks, changes });
        if (changes.length)
          fail(6, "PLATFORM_VISUAL_MISMATCH", { output, changes });
      }
      return { output, ...manifest, compared: !!baseline };
    },
  };
}
