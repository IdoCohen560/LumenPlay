/** One trusted same-origin export at a time. The parent owns the surrounding UI. */
export function gameSlot(container) {
    const doc = container.ownerDocument;
    let current;
    let previous;
    let disposed = false;
    function close() {
        if (!current)
            return;
        const restore = doc.activeElement === current;
        current.remove();
        current = undefined;
        const target = previous;
        previous = undefined;
        if (restore && target?.isConnected)
            target.focus({ preventScroll: true });
    }
    function open(folder, title) {
        if (disposed)
            throw Error("SLOT_DISPOSED");
        if (typeof folder !== "string" ||
            folder.length > 256 ||
            !/^\/?[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(folder) ||
            typeof title !== "string" ||
            !title.trim() ||
            title.length > 100)
            throw RangeError("INVALID_GAME");
        const url = new URL(folder + "/index.html", doc.location.href);
        if (!["https:", "http:"].includes(url.protocol) ||
            url.origin !== doc.location.origin)
            throw RangeError("INVALID_GAME_ORIGIN");
        const frame = doc.createElement("iframe");
        frame.title = title;
        frame.referrerPolicy = "no-referrer";
        frame.src = url.href;
        close();
        const target = doc.activeElement;
        if (target &&
            doc.defaultView &&
            target instanceof doc.defaultView.HTMLElement)
            previous = target;
        container.append(frame);
        current = frame;
        return frame;
    }
    return {
        open,
        close,
        get frame() {
            return current;
        },
        destroy() {
            close();
            disposed = true;
        },
    };
}
