export declare function session<S extends string>(initial: S, graph: Record<S, readonly S[]>): {
    readonly state: S;
    signal: AbortSignal;
    listen: <T = unknown>(name: string, callback: (value: T) => void, until?: AbortSignal) => () => void;
    emit: (name: string, data: unknown) => void;
    enter(to: S): void;
    system(order: number, step: (dt: number) => void): () => void;
    tick(dt: number): void;
    destroy(): void;
};
export declare function pool<T>(create: () => T, capacity: number, reset?: (item: T) => void, dispose?: (item: T) => void): {
    readonly size: number;
    acquire(): symbol;
    get: (id: symbol) => T | undefined;
    signal(id: symbol): AbortSignal;
    release: (id: symbol) => boolean;
    destroy(): void;
};
export interface AdapterInfo {
    id: string;
    api: 1;
    capabilities: string[];
}
export declare function adapters(reviewed: Record<string, () => () => void>): {
    inspect: (input: unknown) => AdapterInfo;
    mount(input: unknown): () => void;
    destroy(): void;
};
export declare function replay<A>(inputs: readonly {
    tick: number;
    action: A;
}[]): {
    readonly hashes: readonly number[];
    step(simulate: (actions: readonly A[], tick: number) => unknown): void;
};
export declare function firstDivergence(a: readonly number[], b: readonly number[]): number | null;
export declare function jobs<I, O>(fallback: (input: I, signal: AbortSignal) => O | Promise<O>, options?: {
    worker?: () => Worker;
    parallel?: number;
    limit?: number;
}): {
    run: (input: I, signal?: AbortSignal) => Promise<O>;
    readonly size: number;
    destroy(): void;
};
