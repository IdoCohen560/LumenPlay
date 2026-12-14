import { type Cell } from "./navigation.js";
export interface Decision {
    id: string;
    op: "select" | "sequence" | "when" | "action";
    key: string;
    children: string[];
}
export interface Tree {
    root: string;
    nodes: Decision[];
}
export interface Senses {
    target: Cell;
    sounds: Cell[];
    obstacles: Cell[];
}
export interface Scenario {
    rows: string[];
    start: Cell;
    sight: number;
    hearing: number;
    memory: number;
    tree: Tree;
    searchBudget: number;
    nodeBudget: number;
    frames: Senses[];
}
export declare function behavior(tree: Tree, conditions: readonly string[], actions: readonly string[]): {
    decide: (facts: ReadonlySet<string>, budget?: number) => {
        action: string | null;
        interrupted: string | null;
        trace: string[];
        limited: boolean;
    };
};
export declare const senses: string[];
export declare const actions: string[];
export declare function observer(config: Omit<Scenario, "frames">): {
    mesh: {
        faces: readonly Readonly<import("./navigation.js").Region>[];
        face: ([x, y]: Cell) => number;
        walkable: (p: Cell) => boolean;
        visible: (a: Cell, b: Cell) => boolean;
        obstacles: (cells: readonly Cell[]) => void;
        search: (start: Cell, goal: Cell, signal?: AbortSignal) => {
            step: (budget: number) => {
                status: import("./navigation.js").RouteState;
                work: number;
            };
            cancel: () => void;
            waypoint: (index: number) => Cell | undefined;
            readonly state: import("./navigation.js").RouteState;
            path(): Cell[];
        };
        readonly revision: number;
    };
    step: (input: Senses) => {
        facts: string[];
        before: number[];
        position: number[];
        goal: number[] | null;
        route: string;
        cancelled: boolean;
        work: number;
        action: string | null;
        interrupted: string | null;
        trace: string[];
        limited: boolean;
    };
};
