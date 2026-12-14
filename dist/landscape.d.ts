export type Point = readonly [number, number, number];
export interface Bounds {
    min: Point;
    max: Point;
}
export declare function frustum(m: ArrayLike<number>): ({ min, max }: Bounds) => boolean;
export declare function hidden(eye: Point, box: Bounds, solid: Bounds): boolean;
export declare function detail(distance: number, threshold: number, previous?: 0 | 1, band?: number): 0 | 1;
export declare function cellWindow<T>(radius: number, load: (x: number, z: number) => T, release: (value: T) => void): {
    move: (x: number, z: number) => void;
    readonly size: number;
    entries: () => MapIterator<{
        x: number;
        z: number;
        value: T;
    }>;
    clear(): void;
};
export declare function noise(seed: number, x: number, z: number): number;
export declare function terrain(seed: number, cx: number, cz: number, size?: number): {
    positions: Float32Array<ArrayBuffer>;
    normals: Float32Array<ArrayBuffer>;
    indices: Uint16Array<ArrayBuffer>;
    height: (x: number, z: number) => number;
};
