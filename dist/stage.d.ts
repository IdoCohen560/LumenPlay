import { type Vec, type Skeleton, type Binding, type Capture } from "./rig.js";
import { type Sequence } from "./cinema.js";
export interface Stage {
    source: Skeleton;
    target: Skeleton;
    capture: Capture;
    bindings: Binding[];
    slope: number;
    sequence: Sequence;
}
export declare function walker(data: Stage): {
    motion: {
        duration: number;
        ratio: number;
        missing: string[];
        pose: (t: number, loop?: boolean) => Map<string, import("./rig.js").Quat>;
        translation: (t: number, loop?: boolean) => Vec;
        delta: (start: number, end: number) => Vec;
    };
    movie: {
        sample: (time: number) => {
            time: number;
            camera: Vec;
            light: number;
            pose: number;
            face: Vec;
            subtitle: string;
            audio: string | null;
            offset: number;
        };
        duration: number;
    };
    ground: (x: number) => number;
    sample: (time: number) => {
        hips: Vec;
        legs: {
            planted: boolean;
            target: Vec;
            middle: Vec;
            end: Vec;
            error: number;
            start: Vec;
        }[];
        rotations: Map<string, import("./rig.js").Quat>;
        time: number;
        camera: Vec;
        light: number;
        pose: number;
        face: Vec;
        subtitle: string;
        audio: string | null;
        offset: number;
    };
};
