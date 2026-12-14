export interface Scene {
    update(dt: number): void;
    draw(alpha: number, elapsed: number): void;
    destroy?(): void;
}
export declare function scenes(initial: Scene): {
    change(factory: () => Scene): void;
    update(dt: number): void;
    draw(alpha: number, elapsed: number): void;
    destroy(): void;
};
export declare function random(seed: number): () => number;
export declare function lerp(a: number, b: number, t: number): number;
export declare function track(keys: readonly (readonly [seconds: number, value: number])[], repeat?: boolean): (t: number) => number;
export type Box = {
    x: number;
    y: number;
    w: number;
    h: number;
};
export declare function overlaps(a: Box, b: Box): boolean;
export declare function collisions<T extends Box>(): (items: readonly T[], hit: (a: T, b: T) => void) => void;
export declare function performanceBudget(target?: number): {
    readonly fps: number;
    readonly scale: number;
    sample(elapsed: number): number;
};
export declare function cache<T>(load: (id: string, signal: AbortSignal) => Promise<T>, dispose?: (item: T) => void): {
    get(id: string): Promise<T>;
    clear(): void;
};
