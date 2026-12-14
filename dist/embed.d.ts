/** One trusted same-origin export at a time. The parent owns the surrounding UI. */
export declare function gameSlot(container: HTMLElement): {
    open: (folder: string, title: string) => HTMLIFrameElement;
    close: () => void;
    readonly frame: HTMLIFrameElement | undefined;
    destroy(): void;
};
