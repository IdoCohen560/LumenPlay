export type Pattern = {
  bpm: number;
  subdivisions: number;
  steps: readonly (readonly number[])[];
};

/** Equal temperament, with MIDI note 69 tuned to A440. */
export function noteHz(note: number) {
  if (!Number.isInteger(note) || note < 0 || note > 127)
    throw RangeError("MIDI note");
  return 440 * 2 ** ((note - 69) / 12);
}

/** Compile once. Tick zero is the first downbeat. Empty steps are rests. */
export function sequencer(pattern: Pattern, ticksPerSecond = 60) {
  const { bpm, subdivisions, steps } = pattern;
  if (
    !Number.isInteger(ticksPerSecond) ||
    ticksPerSecond < 16 ||
    ticksPerSecond > 1000 ||
    !Number.isInteger(bpm) ||
    bpm < 30 ||
    bpm > 240 ||
    !Number.isInteger(subdivisions) ||
    subdivisions < 1 ||
    subdivisions > 4 ||
    !Array.isArray(steps) ||
    steps.length < 1 ||
    steps.length > 128
  )
    throw RangeError("pattern");
  const pulses = bpm * subdivisions;
  const minute = 60 * ticksPerSecond;
  const notes = Array.from(steps, (chord) => {
    if (!Array.isArray(chord) || chord.length > 4) throw RangeError("chord");
    return Object.freeze(Array.from(chord, noteHz));
  });
  const rest: readonly number[] = Object.freeze([]);
  return function notesAt(tick: number): readonly number[] {
    if (
      !Number.isSafeInteger(tick) ||
      tick < 0 ||
      !Number.isSafeInteger(tick * pulses)
    )
      throw RangeError("tick");
    const position = tick * pulses;
    if (position % minute >= pulses) return rest;
    return notes[Math.floor(position / minute) % notes.length];
  };
}
