import { importBVH } from "./bvh.mjs";
import fs from "node:fs";
import path from "node:path";
import {
  read,
  parse,
  safe,
  requireValue,
  encode,
  hash,
  fail,
} from "./common.mjs";
import { record, array, id, string, check } from "./recipe.mjs";
import { publish } from "./project.mjs";
import { threeFiles } from "./model.mjs";
import { speechTool, narrate } from "./sound.mjs";
import { walker } from "../dist/stage.js";
import { phonemes } from "../dist/cinema.js";
const range = (minimum, maximum) => ({ type: "number", minimum, maximum });
const xyz = array(range(-100, 100), 3, 3),
  quat = array(range(-1, 1), 4, 4);
const skeleton = record({
  height: range(0.1, 10),
  joints: array(record({ name: id, rest: quat }), 64, 1),
});
const time = range(0, 120);
export const stageSchema = record({
  schemaVersion: { const: 1 },
  license: string(160),
  source: skeleton,
  target: skeleton,
  bindings: array(record({ from: id, to: id, basis: quat }), 64, 1),
  capture: record({
    fps: range(1, 240),
    root: array(xyz, 2048, 2),
    tracks: array(
      record({ joint: id, rotations: array(quat, 2048, 2) }),
      64,
      1,
    ),
  }),
  slope: range(-0.3, 0.3),
  sequence: record({
    duration: range(0.1, 120),
    shots: array(
      record({
        at: time,
        camera: xyz,
        light: range(0, 10),
        pose: range(-1, 1),
        cut: { enum: [true, false] },
      }),
      128,
      1,
    ),
    lines: array(
      record({
        at: time,
        duration: range(0.05, 60),
        audio: id,
        text: string(180),
        phones: array(record({ at: time, phone: { enum: phonemes } }), 128),
      }),
      16,
    ),
    markers: array(record({ at: time, name: id }), 128),
  }),
  probes: array(time, 64, 1),
});
export function stage(root, v) {
  const data = parse(
    read(v.file ?? path.join(root, "stage.json"), "stage"),
    "stage",
  );
  requireValue((v.bvh === undefined) === (v.units === undefined), "BVH_UNITS");
  if (v.bvh !== undefined) {
    requireValue(
      data && typeof data === "object" && !Array.isArray(data),
      "INVALID_RECIPE",
    );
    data.capture = importBVH(v.bvh, v.units);
  }
  check(stageSchema, data, "");
  const output = v.out ?? "stage-site";
  requireValue(/^[a-zA-Z0-9_-]{1,64}$/.test(output), "INVALID_OUTPUT");
  const { sequence, capture } = data;
  requireValue(
    capture.root.length * data.target.joints.length <= 16384,
    "CLIP_LIMIT",
  );
  requireValue(
    sequence.shots.every((s) => Math.hypot(...s.camera) > 0.1),
    "CAMERA_DISTANCE",
  );
  requireValue(
    new Set(sequence.lines.map((l) => l.audio)).size ===
      sequence.lines.length &&
      sequence.lines.every(
        (l) => !l.text.includes("[[") && !l.text.includes("]]"),
      ),
    "INVALID_LINES",
  );
  requireValue(
    data.probes.every((t) => t <= sequence.duration),
    "INVALID_PROBE",
  );
  let scene;
  try {
    scene = walker(data);
  } catch (e) {
    fail(2, "INVALID_ANIMATION", { detail: e.message });
  }
  const { motion } = scene;
  requireValue(
    motion.translation(sequence.duration).every((v) => Math.abs(v) < 500000),
    "STAGE_RANGE",
  );
  const trace = data.probes.map((t) => {
    const { hips, legs, camera, light, pose, face, subtitle, audio, offset } =
      scene.sample(t);
    return {
      time: t,
      hips,
      camera,
      light,
      pose,
      face,
      subtitle,
      audio,
      offset,
      feet: legs.map((l) => l.end),
    };
  });
  let contactError = 0,
    contacts = 0;
  for (let i = 0; i <= Math.ceil(sequence.duration * 60); i++) {
    const { legs } = scene.sample(Math.min(i / 60, sequence.duration));
    for (const leg of legs)
      if (leg.planted) {
        contacts++;
        contactError = Math.max(contactError, leg.error);
      }
  }
  const report = {
    output,
    dryRun: !!v["dry-run"],
    ratio: motion.ratio,
    missing: motion.missing,
    trace,
    contactError,
    contacts,
  };
  if (!report.dryRun) {
    const frames = capture.root.map((_, i) => i / capture.fps);
    const poses = frames.map((t) => motion.pose(t, false));
    const clip = {
      license: data.license,
      fps: capture.fps,
      root: frames.map((t) => motion.translation(t, false)),
      tracks: data.target.joints.map(({ name }) => ({
        joint: name,
        rotations: poses.map((p) => p.get(name)),
      })),
    };
    const files = { "clip.json": encode(clip) };
    const voices = {};
    if (v.speech) {
      const tool = speechTool();
      for (const line of sequence.lines) {
        const { wav, peak, duration } = narrate(tool, line.text);
        files["speech/" + line.audio + ".wav"] = wav;
        voices[line.audio] = { duration, peak, hash: hash(wav) };
      }
    }
    files["stage.json"] = encode({ ...data, voices });
    threeFiles(files, false);
    for (const file of [
      "index.html",
      "preview.js",
      "style.css",
      "../dist/rig.js",
      "../dist/cinema.js",
      "../dist/stage.js",
      "../dist/constraints.js",
    ])
      files[path.basename(file)] = fs.readFileSync(
        new URL("../stage-preview/" + file, import.meta.url),
      );
    publish(safe(path.join(root, output)), files);
  }
  return report;
}
