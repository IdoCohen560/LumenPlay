export type Pattern = {
    bpm: number;
    subdivisions: number;
    steps: readonly (readonly number[])[];
};
/** Equal temperament, with MIDI note 69 tuned to A440. */
export declare function noteHz(note: number): number;
/** Compile once. Tick zero is the first downbeat. Empty steps are rests. */
export declare function sequencer(pattern: Pattern, ticksPerSecond?: number): (tick: number) => readonly number[];
