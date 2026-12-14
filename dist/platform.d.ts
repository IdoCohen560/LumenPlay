/** Compact, deterministic 60 Hz platform physics. Positions use tile units,
 * with positive Y down. The player's origin is at the middle of its feet. */
export interface PlatformLevel {
    rows: readonly string[];
    speed: number;
    jump: number;
}
export interface PlatformInput {
    direction: -1 | 0 | 1;
    jump: boolean;
}
/** Level-relative cell indices. Persist with a level identifier or digest. */
export interface PlatformCheckpoint {
    version: 1;
    checkpoint: number;
    collected: number[];
    falls: number;
}
export type PlatformEvent = "jump" | "land" | "bell" | "checkpoint" | "fall" | "finish";
export declare function platformer(level: PlatformLevel): {
    width: number;
    height: number;
    total: number;
    state: () => {
        x: number;
        y: number;
        dy: number;
        grounded: boolean;
        facing: number;
        falls: number;
        checkpoint: number;
        collected: number;
        won: boolean;
    };
    step: (input: PlatformInput) => PlatformEvent[];
    saveCheckpoint: () => PlatformCheckpoint;
    restoreCheckpoint: (value: unknown) => void;
    hasBell: (col: number, row: number) => boolean;
};
