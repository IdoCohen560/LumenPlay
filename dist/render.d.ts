export type Backend = "webgl2" | "2d";
type Size = {
    width: number;
    height: number;
    aspect: number;
    ratio: number;
};
type Driver<C> = {
    resize: (size: Size, camera: C) => void;
    render: (camera: C) => void;
    lost?: () => void;
    restore?: () => void;
    dispose: () => void;
};
export declare function display<C>(canvas: HTMLCanvasElement, initial: C, drivers: {
    webgl2?: (context: WebGL2RenderingContext) => Driver<C>;
    "2d"?: (context: CanvasRenderingContext2D) => Driver<C>;
}, options?: {
    order?: Backend[];
    pixelLimit?: number;
    ratioLimit?: number;
    antialias?: boolean;
    alpha?: boolean;
}): {
    backend: Backend;
    readonly camera: C;
    readonly lost: boolean;
    switchCamera(next: C): void;
    readonly resolutionScale: number;
    setResolutionScale(scale: number): void;
    resize: () => void;
    draw(): boolean;
    destroy: () => void;
};
export {};
