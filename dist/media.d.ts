import { type Manifest } from "./assets.js";
type Line = {
    id: string;
    locale: string;
    speaker: string;
    text: string;
    duration: number;
    audio: string | null;
};
type Atlas = {
    width: number;
    height: number;
    frames: number;
    fps: number;
    pivot: [number, number];
};
type Cues = {
    sprites: Record<string, Atlas>;
    materials: Record<string, {
        albedo: string;
        normal: string;
        roughness: string;
        albedo_bc1?: string;
    }>;
    tracks: Record<string, {
        loop: boolean;
        duration: number;
        peak: number;
        starts: number[];
    }>;
    dialogue: Line[];
};
export declare function loadMedia(manifest: Manifest, base: URL, audio: BaseAudioContext, budget?: number, signal?: AbortSignal): Promise<{
    cues: Cues;
    image: (id: string) => ImageBitmap;
    draw: (ctx: CanvasRenderingContext2D, id: string, seconds: number, x: number, y: number, scale?: number) => void;
    play: (id: string, destination?: AudioNode) => AudioBufferSourceNode;
    line: (id: string, locale: string) => Line | undefined;
    destroy: () => void;
}>;
export {};
