export type Binding = {
    keys?: readonly string[];
    buttons?: readonly number[];
};
export declare function actions<A extends string>(target: HTMLElement, initial: Record<A, Binding>, onChange: (action: A, held: boolean) => void): {
    down: (id: A) => boolean;
    clear: () => void;
    rebind(id: A, binding: Binding): void;
    bindTouch(el: HTMLElement, id: A): void;
    poll(gamepad: Gamepad | null | undefined): void;
    destroy(): void;
};
type Store = Pick<Storage, "getItem" | "setItem">;
export declare function checkpoints<T>(storage: Store, key: string, version: number, valid: (value: unknown) => value is T, migrate?: (value: unknown, from: number) => T): {
    load: () => T | undefined;
    save(data: T): number;
};
export declare function messages<K extends string>(fallback: Record<K, string>, locales: Record<string, Partial<Record<K, string>>>): (locale: string, key: K) => string;
export {};
