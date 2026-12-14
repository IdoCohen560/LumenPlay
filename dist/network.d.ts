export interface Command<I> {
    owner: number;
    seq: number;
    input: I;
}
export interface Snapshot<S> {
    tick: number;
    players: {
        ack: number;
        state: S;
    }[];
}
export interface Rules<S, I> {
    initial: readonly S[];
    validInput: (value: unknown) => value is I;
    validState: (value: unknown) => value is S;
    apply: (state: S, input: I, owner: number) => S;
}
export declare function fields(v: unknown, keys: string[]): v is Record<string, unknown>;
export declare function authority<S, I>(rules: Rules<S, I>): {
    submit: (slot: number, packet: unknown) => "window" | "invalid" | "ownership" | "stale" | "accepted";
    advance: () => {
        snapshot: Snapshot<S>;
        accepted: Command<I>[];
    };
    snapshot: () => Snapshot<S>;
    disconnect(slot: number): void;
};
export declare function replica<S, I>(rules: Rules<S, I>, owner: number, initial: Snapshot<S>): {
    send: (input: I) => {
        owner: number;
        seq: number;
        input: I;
    };
    receive: (snapshot: Snapshot<S>) => boolean;
    sample: (slot: number, tick: number, blend: (from: S, to: S, f: number) => S) => S;
    readonly pending: number;
    readonly predicted: S;
    readonly tick: number;
};
export interface Point {
    x: number;
    y: number;
}
export declare function interpolate(a: Point, b: Point, t: number): {
    x: number;
    y: number;
};
export declare function approach(a: Point, b: Point, limit: number): {
    x: number;
    y: number;
};
export declare const arena: Rules<Point, Point>;
export declare function connect<S, I>(url: string, code: string, rules: Rules<S, I>, onStatus?: (status: string) => void): Promise<{
    owner: number;
    resume: string;
    local: ReturnType<typeof replica<S, I>>;
    send: (input: I) => void;
    close: () => void;
    closed: Promise<number>;
}>;
