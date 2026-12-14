// Run on a quiet machine. Timing thresholds stay separate from shared CI.
import { collisions } from "../../dist/index.js";
const n = 5000;
const results = {};
for (const layout of ["column", "row", "diagonal"]) {
  const items = Array.from({ length: n }, (_, i) => ({
    x: layout === "column" ? 0 : i * 2,
    y: layout === "row" ? 0 : i * 2,
    w: 1,
    h: 1,
  }));
  const sweep = collisions();
  const unexpected = () => {
    throw Error("Unexpected collision");
  };
  for (let i = 0; i < 25; i++) sweep(items, unexpected);
  const samples = Array.from({ length: 15 }, () => {
    const start = performance.now();
    sweep(items, unexpected);
    return performance.now() - start;
  });
  const medianMs = samples.slice().sort((a, b) => a - b)[7];
  const budgetMs = layout === "diagonal" ? 0.1475 : 4;
  results[layout] = { medianMs, budgetMs, samples };
  if (medianMs > budgetMs) process.exitCode = 1;
}
console.log(
  JSON.stringify({
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    n,
    results,
  }),
);
