import {
  reach,
  retarget,
  type Vec,
  type Skeleton,
  type Binding,
  type Capture,
} from "./rig.js";
import { timeline, type Sequence } from "./cinema.js";
export interface Stage {
  source: Skeleton;
  target: Skeleton;
  capture: Capture;
  bindings: Binding[];
  slope: number;
  sequence: Sequence;
}
// Feet alternate between fixed world contacts and a smooth airborne transfer.
export function walker(data: Stage) {
  const motion = retarget(
    data.source,
    data.target,
    data.capture,
    data.bindings,
  );
  const movie = timeline(data.sequence);
  const scale = data.target.height / 1.7;
  const ground = (x: number) => x * data.slope;
  function sample(time: number) {
    const frame = movie.sample(time);
    const rotations = motion.pose(time);
    const [x, y, z] = motion.translation(time);
    const height = ground(x) + 0.82 * scale + y;
    const hips: Vec = [x, height, z];
    const legs = [-1, 1].map((side) => {
      const progress = x / scale + (side === 1 ? 0.5 : 0),
        cycle = Math.floor(progress),
        phase = progress - cycle;
      const lift = Math.max(0, 2 * phase - 1);
      const footX =
        (cycle + 0.25 - (side === 1 ? 0.5 : 0) + lift * lift * (3 - 2 * lift)) *
        scale;
      const footZ = z + side * 0.14 * scale;
      const target: Vec = [
        footX,
        ground(footX) + (0.085 + 0.13 * Math.sin(Math.PI * lift)) * scale,
        footZ,
      ];
      const start: Vec = [x, height, footZ];
      const leg = reach(
        start,
        target,
        [x + scale, height, footZ],
        0.435 * scale,
        0.435 * scale,
      );
      return { start, ...leg, planted: phase <= 0.5, target };
    });
    return { ...frame, hips, legs, rotations };
  }
  return { motion, movie, ground, sample };
}
