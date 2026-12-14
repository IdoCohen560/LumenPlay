export type Bus = "music" | "speech" | "effects";
export declare function soundstage(ctx: BaseAudioContext, capacity?: number, output?: AudioNode): {
    buses: {
        speech: GainNode;
        music: GainNode;
        effects: GainNode;
    };
    play: (buffer: AudioBuffer, bus?: Bus, priority?: number) => {
        bus: Bus;
        priority: number;
        stop(): void;
    } | null;
    streamMusic: (path: string) => Promise<HTMLAudioElement>;
    stopStream: () => void;
    interrupt: () => void;
    readonly active: number;
    readonly duckLevel: number;
    volume(bus: Bus | "master", value: number): void;
    resume(): Promise<void>;
    dispose(): void;
};
export type Point3 = readonly [number, number, number];
export declare function room(ctx: BaseAudioContext, output: AudioNode, impulse: AudioBuffer): {
    input: GainNode;
    move: (source: Point3, listener: Point3, obstruction?: number, send?: number, time?: number) => void;
    dispose(): void;
};
export declare function noiseBurst(ctx: BaseAudioContext, seed: number, duration?: number): AudioBuffer;
export declare function score(ctx: BaseAudioContext, output: AudioNode, bpm: number, start?: number): {
    switchTo: (buffer: AudioBuffer, request?: number) => number;
    dispose(): void;
};
