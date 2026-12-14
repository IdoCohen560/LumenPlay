export type Matrix2D = [number, number, number, number, number, number];
export type Field = string | boolean | number | null;
export type Components = Record<string, Record<string, Field>>;
export interface Prefab {
    extends?: string;
    components: Components;
}
export interface Entity {
    id: string;
    parent?: string | null;
    transform?: Matrix2D;
    prefab?: string;
    components?: Components;
    overrides?: Components;
}
export interface SceneData {
    schemaVersion: 1;
    entities: Entity[];
    prefabs?: Record<string, Prefab>;
}
export declare class SceneError extends Error {
    pointer: string;
    code: string;
    constructor(pointer: string, code: string);
}
export declare function serializeScene(doc: SceneData): string;
export declare function world2D(input: SceneData): {
    get: (id: string) => {
        id: string;
        components: Components;
        state: Map<string, unknown>;
    };
    query: (...components: string[]) => Generator<{
        id: string;
        components: Components;
        state: Map<string, unknown>;
    }, void, unknown>;
    matrix: (id: string) => Matrix2D;
    reload: (data: SceneData) => void;
    reparent: (id: string, parent: string | null) => void;
    remove: (id: string) => boolean;
    save: () => SceneData;
};
