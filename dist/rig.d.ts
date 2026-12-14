export type Vec = [number, number, number];
export type Quat = [number, number, number, number];
export interface Skeleton {
    height: number;
    joints: {
        name: string;
        rest: Quat;
    }[];
}
export interface Capture {
    fps: number;
    root: Vec[];
    tracks: {
        joint: string;
        rotations: Quat[];
    }[];
}
export interface Binding {
    from: string;
    to: string;
    basis?: Quat;
}
export declare function reach(origin: Vec, target: Vec, pole: Vec, a: number, b: number): {
    middle: Vec;
    end: Vec;
    error: number;
};
export declare function retarget(source: Skeleton, target: Skeleton, clip: Capture, bindings: Binding[]): {
    duration: number;
    ratio: number;
    missing: string[];
    pose: (t: number, loop?: boolean) => Map<string, Quat>;
    translation: (t: number, loop?: boolean) => Vec;
    delta: (start: number, end: number) => Vec;
};
