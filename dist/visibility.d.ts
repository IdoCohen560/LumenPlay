/**
 * Drive frames only while the element intersects the viewport, its page is
 * visible and the caller wants to play. Elapsed seconds reset on every wake.
 */
export declare function visibleLoop(target: Element, frame: (elapsedSeconds: number) => void, onActive?: (active: boolean) => void): {
    readonly active: boolean;
    start(): void;
    pause(): void;
    destroy(): void;
};
