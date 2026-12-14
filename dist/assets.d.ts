export type Asset = {
    id: string;
    path: string;
    origin: string;
    license: string;
    sha256: string;
    bytes: number;
    decodedBytes: number;
    dependencies: string[];
};
export interface Manifest {
    schemaVersion: 1;
    assets: Asset[];
}
export declare function assetRegistry(input: Manifest, maxDecoded?: number): {
    get: (id: string) => Asset;
    plan: (ids: readonly string[]) => {
        assets: Asset[];
        bytes: number;
        decodedBytes: number;
    };
    all: {
        assets: Asset[];
        bytes: number;
        decodedBytes: number;
    };
};
export declare function assetStore<T>(registry: ReturnType<typeof assetRegistry>, budget: number, load: (asset: Asset, signal: AbortSignal, dependencies: ReadonlyMap<string, T>) => Promise<T>, dispose: (value: T) => void, { concurrency }?: {
    concurrency?: number;
}): {
    acquire: (ids: readonly string[], signal?: AbortSignal) => Promise<{
        values: Map<string, Awaited<T>>;
        release: () => void;
    }>;
    prefetch: (ids: readonly string[], signal?: AbortSignal) => Promise<boolean>;
    readonly bytes: number;
    readonly size: number;
    destroy(): void;
};
export interface DownloadPolicy {
    timeoutMs?: number;
    retries?: number;
}
export declare function fetchAsset(item: Asset | Pick<Asset, "path" | "bytes" | "sha256">, base: URL, signal?: AbortSignal, policy?: DownloadPolicy): Promise<Uint8Array<ArrayBuffer>>;
export declare function fetchRegistry(revision: string, base: URL, signal?: AbortSignal, policy?: DownloadPolicy): Promise<ReturnType<typeof assetRegistry>>;
