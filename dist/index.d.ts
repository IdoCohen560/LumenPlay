export declare function clock(update: (dt: number) => void, hz?: number): (elapsed: number) => number;
export declare function loop(update: (dt: number) => void, draw: (alpha: number, elapsed: number) => void, onActive?: (active: boolean) => void, hz?: number, measure?: (sample: {
    updateMs: number;
    drawMs: number;
    droppedMs: number;
    elapsedMs: number;
}) => void): {
    start(): void;
    pause(): void;
    destroy(): void;
};
export declare function surface(canvas: HTMLCanvasElement, width: number, height: number): {
    ctx: CanvasRenderingContext2D;
    point(e: PointerEvent): {
        x: number;
        y: number;
    };
    destroy(): void;
};
export declare function clip(count: number, fps: number, repeat?: boolean): (seconds: number) => number;
export declare function sprite(ctx: CanvasRenderingContext2D, image: HTMLImageElement, count: number, index: number, x: number, y: number, w: number, h: number): void;
type Bank = Record<string, string>;
type Bus = "voice" | "music" | "effects";
export declare function bytes(path: string, signal?: AbortSignal): Promise<ArrayBuffer>;
export declare function images(paths: Bank, signal?: AbortSignal): Promise<Record<string, HTMLImageElement>>;
export declare function mixer(): {
    load(paths: Bank, signal?: AbortSignal): Promise<void>;
    play: (id: string, bus?: Bus, loop?: boolean) => AudioBufferSourceNode | undefined;
    stop: (bus?: Bus) => void;
    volume(bus: Bus | "master", value: number): void;
    resume: () => Promise<void>;
    pause: () => Promise<void>;
    readonly state: AudioContextState;
    destroy(): Promise<void>;
};
export declare function dialogue(lines: readonly {
    speaker: string;
    text: string;
    sound?: string;
}[], caption: HTMLElement, audio?: ReturnType<typeof mixer>): {
    next(): boolean;
    reset(): void;
    clear: () => void;
};
export declare function controls(canvas: HTMLCanvasElement, codes: readonly string[], pointer: (event: PointerEvent) => void): {
    down: (code: string) => boolean;
    destroy(): void;
};
export * from "./world.js";
