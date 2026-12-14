import { terrain } from "./landscape.js";
export declare function forest<T = undefined>(config: {
    seed: number;
    radius: number;
    trees: number;
    removed: {
        x: number;
        z: number;
        tree: number;
    }[];
}, attach?: (mesh: ReturnType<typeof terrain>) => T, detach?: (value: T) => void): {
    cells: {
        move: (x: number, z: number) => void;
        readonly size: number;
        entries: () => MapIterator<{
            x: number;
            z: number;
            value: {
                trees: {
                    x: number;
                    y: number;
                    z: number;
                    h: number;
                    min: [number, number, number];
                    max: [number, number, number];
                    level?: 0 | 1;
                }[];
                handle: T | undefined;
                size: number;
            };
        }>;
        clear(): void;
    };
    move({ x, z }: {
        x: number;
        z: number;
    }): {
        resident: number;
        loaded: number;
        released: number;
        terrainBytes: number;
        trees: number;
    };
};
