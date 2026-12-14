import { record, integer, array } from "./recipe.mjs";
import { sequencer, noteHz } from "../dist/sequencer.js";
const voice = {
  wave: { enum: ["sine", "triangle", "square", "sawtooth"] },
  durationMs: integer(30, 900),
};
const effect = record({
  ...voice,
  note: integer(24, 96),
  gain: integer(1, 12),
});
export const scoreSchema = record({
  schemaVersion: { const: 1 },
  patterns: array(
    record({
      ...voice,
      gain: integer(1, 4),
      bpm: integer(30, 240),
      subdivisions: integer(1, 4),
      steps: array(array(integer(24, 96), 4), 128, 1),
    }),
    12,
    1,
  ),
  effects: record({
    jump: effect,
    land: effect,
    bell: effect,
    checkpoint: effect,
    fall: effect,
    finish: effect,
  }),
});

export function scoreCues(score, index, level) {
  const pattern = score.patterns[index] ?? score.patterns[0];
  const notes = sequencer(pattern);
  const events = new Map(
    (level.frames ?? [])
      .flatMap((f) => f.events)
      .map((e) => [e.tick, e.signals]),
  );
  const cues = [];
  function add(tick, hz, v, kind, signal) {
    cues.push({
      tick,
      hz: Math.fround(hz),
      kind,
      wave: v.wave,
      durationMs: v.durationMs,
      gain: v.gain,
      ...(signal ? { signal } : {}),
    });
  }
  for (let tick = 1; tick <= level.ticks; tick++) {
    for (const signal of events.get(tick) ?? []) {
      const effect = score.effects[signal];
      add(tick, noteHz(effect.note), effect, "effect", signal);
    }
    if (tick !== level.ticks || !level.state.won)
      for (const hz of notes(tick - 1)) add(tick, hz, pattern, "music");
  }
  return cues;
}
