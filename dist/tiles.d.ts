type View = {
    x: number;
    y: number;
    width: number;
    height: number;
};
type Sprite = {
    x: number;
    y: number;
    layer: number;
    frame: number;
};
type Batch = {
    tile: number;
    frames: number;
    width: number;
    height: number;
    data: Float32Array;
};
export declare function tileMap({ tile, frames, chunk, layers, capacity, maxChunks, }: {
    tile: number;
    frames: number;
    chunk?: number;
    layers?: number;
    capacity?: number;
    maxChunks?: number;
}): {
    set: (layer: number, x: number, y: number, frame: number) => void;
    batch: ({ x, y, width, height }: View, moving?: readonly Sprite[]) => {
        width: number;
        height: number;
        tile: number;
        frames: number;
        probes: number;
        chunks: number;
        count: number;
        data: Float32Array<ArrayBuffer>;
    };
    readonly size: number;
    clear(): void;
};
type Sheet = HTMLCanvasElement | OffscreenCanvas | ImageBitmap;
export declare function atlasRenderer(gl: WebGL2RenderingContext, source: Sheet, frameSize: number): {
    draw: (frame: Batch) => void;
    destroy: () => void;
};
export {};
