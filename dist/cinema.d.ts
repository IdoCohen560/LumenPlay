import type { Vec } from "./rig.js";
export interface Shot {
    at: number;
    camera: Vec;
    light: number;
    pose: number;
    cut: boolean;
}
export interface Line {
    at: number;
    duration: number;
    audio: string;
    text: string;
    phones: {
        at: number;
        phone: string;
    }[];
}
export interface Sequence {
    duration: number;
    shots: Shot[];
    lines: Line[];
    markers: {
        at: number;
        name: string;
    }[];
}
export declare const phonemes: string[];
export declare function timeline(data: Sequence): {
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
export declare function transport(ctx: BaseAudioContext, data: Sequence, buffers: ReadonlyMap<string, AudioBuffer>, destination?: AudioNode): {
    play: () => void;
    pause: () => void;
    seek: (time: number) => void;
    read: () => {
        events: string[];
        time: number;
        camera: Vec;
        light: number;
        pose: number;
        face: Vec;
        subtitle: string;
        audio: string | null;
        offset: number;
    };
    readonly playing: boolean;
    skip(): void;
    restart(): void;
    dispose(): void;
};
