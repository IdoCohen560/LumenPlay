export type Cell = readonly [number, number];
export interface Region {
    x: number;
    y: number;
    width: number;
    height: number;
    dynamic: boolean;
}
export type RouteState = "pending" | "found" | "unreachable" | "cancelled";
export declare function same(a: Cell, b: Cell): boolean;
export declare function navigation(rows: readonly string[]): {
    faces: readonly Readonly<Region>[];
    face: ([x, y]: Cell) => number;
    walkable: (p: Cell) => boolean;
    visible: (a: Cell, b: Cell) => boolean;
    obstacles: (cells: readonly Cell[]) => void;
    search: (start: Cell, goal: Cell, signal?: AbortSignal) => {
        step: (budget: number) => {
            status: RouteState;
            work: number;
        };
        cancel: () => void;
        waypoint: (index: number) => Cell | undefined;
        readonly state: RouteState;
        path(): Cell[];
    };
    readonly revision: number;
};
