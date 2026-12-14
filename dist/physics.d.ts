type Point = readonly number[];
export type BodySpec = {
    id: string;
    kind: "fixed" | "dynamic" | "kinematic";
    position: Point;
    shape: {
        box: Point;
    } | {
        ball: number;
    } | {
        capsule: [halfHeight: number, radius: number];
    };
    velocity?: Point;
    rotation?: number | Point;
    friction?: number;
    bounce?: number;
    density?: number;
    sensor?: boolean;
    groups?: number;
    continuous?: boolean;
};
type Filter = {
    groups?: number;
    ignore?: string;
    sensors?: boolean;
};
export type Contact = {
    a: string;
    b: string;
    started: boolean;
    sensor: boolean;
};
export declare function physics(provider: unknown, options: {
    gravity: Point;
    hz?: number;
    limit?: number;
}): {
    add: (spec: BodySpec) => void;
    character: (id: string, { offset, stepHeight, minWidth, slope, snap, }?: {
        offset?: number | undefined;
        stepHeight?: number | undefined;
        minWidth?: number | undefined;
        slope?: number | undefined;
        snap?: number | undefined;
    }) => {
        walk: (delta: Point) => {
            movement: number[];
            grounded: boolean;
            floor: string | undefined;
        };
        destroy: () => void;
    };
    vehicle: (id: string, { track, wheelbase, radius, suspension, power, braking, }?: {
        track?: number | undefined;
        wheelbase?: number | undefined;
        radius?: number | undefined;
        suspension?: number | undefined;
        power?: number | undefined;
        braking?: number | undefined;
    }) => {
        drive: (input: {
            throttle?: number;
            steer?: number;
            brake?: number;
        }) => void;
        wheels: () => {
            contact: boolean;
            angle: number;
            ground: string | undefined;
        }[];
        destroy: () => void;
    };
    remove: (id: string) => void;
    joint: (name: string, a: string, b: string, anchorA: Point, anchorB: Point, length?: number) => void;
    disconnect: (name: string) => void;
    state: (id: string) => {
        kind: "fixed" | "dynamic" | "kinematic";
        position: number[];
        velocity: number[];
        rotation: number | number[];
    };
    step: () => Contact[];
    move: (id: string, to: Point) => void;
    velocity: (id: string, v: Point) => void;
    impulse: (id: string, v: Point) => void;
    reset: (id: string, position: Point, r?: number | Point) => void;
    ray: (origin: Point, direction: Point, distance: number, f?: Filter) => {
        id: string;
        distance: number;
        normal: number[];
    } | null;
    sweep: (origin: Point, delta: Point, radius: number, f?: Filter) => {
        id: string;
        fraction: number;
        normal: number[];
    } | null;
    destroy: () => void;
    dt: number;
    readonly tick: number;
    readonly size: number;
};
export declare function breakable(sim: ReturnType<typeof physics>, anchor: string, source: readonly BodySpec[], { debrisLimit, threshold, }?: {
    debrisLimit?: number;
    threshold?: number;
}): {
    fracture: (impact: number) => boolean;
    rebuild: () => void;
    readonly broken: boolean;
    readonly debris: number;
    destroy(): void;
};
export {};
