type Marker = {
    phase: number;
    name: string;
};
type State = {
    duration: number;
    markers?: readonly Marker[];
    sync?: string;
};
export type MotionSample = {
    id: string;
    seconds: number;
    weight: number;
};
export declare function motion(states: Record<string, State>, initial: string): {
    change: (id: string, fade?: number) => void;
    advance: (dt: number) => {
        samples: MotionSample[];
        events: {
            name: string;
            offset: number;
            clip: string;
        }[];
    };
    readonly current: string;
};
export {};
