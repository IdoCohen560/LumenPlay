/**
 * Drive frames only while the element intersects the viewport, its page is
 * visible and the caller wants to play. Elapsed seconds reset on every wake.
 */
export function visibleLoop(target, frame, onActive = () => { }) {
    const doc = target.ownerDocument;
    const win = doc.defaultView;
    if (!win)
        throw Error("Game needs a browser window");
    const view = win;
    let enabled = false, active = false, disposed = false, parked = false, intersects = !view.IntersectionObserver, sized = !view.ResizeObserver, previous, pending;
    function render(now) {
        pending = undefined;
        if (!active)
            return;
        const dt = previous === undefined ? 0 : Math.max(0, now - previous) / 1000;
        previous = now;
        try {
            frame(dt);
        }
        catch (error) {
            enabled = false;
            sync();
            throw error;
        }
        // A callback may have paused and restarted its own loop.
        if (active && pending === undefined)
            pending = view.requestAnimationFrame(render);
    }
    function sync() {
        const next = enabled && !disposed && !parked && !doc.hidden && intersects && sized;
        if (next === active)
            return;
        active = next;
        previous = undefined;
        if (pending !== undefined)
            view.cancelAnimationFrame(pending);
        pending = active ? view.requestAnimationFrame(render) : undefined;
        onActive(active);
    }
    const hide = () => {
        parked = true;
        sync();
    };
    const show = () => {
        parked = false;
        sync();
    };
    const observer = view.IntersectionObserver
        ? new view.IntersectionObserver((entries) => {
            const latest = entries.at(-1);
            if (!latest || disposed)
                return;
            intersects = latest.isIntersecting && latest.intersectionRatio > 0;
            sync();
        }, { threshold: [0, Number.EPSILON] })
        : undefined;
    // A zero-area box can have an intersection ratio of one.
    const sizes = view.ResizeObserver
        ? new view.ResizeObserver((entries) => {
            const box = entries.at(-1)?.contentRect;
            if (!box || disposed)
                return;
            sized = box.width > 0 && box.height > 0;
            sync();
        })
        : undefined;
    sizes?.observe(target);
    observer?.observe(target);
    doc.addEventListener("visibilitychange", sync);
    view.addEventListener("pagehide", hide);
    view.addEventListener("pageshow", show);
    return {
        get active() {
            return active;
        },
        start() {
            enabled = true;
            sync();
        },
        pause() {
            enabled = false;
            sync();
        },
        destroy() {
            if (disposed)
                return;
            disposed = true;
            observer?.disconnect();
            sizes?.disconnect();
            doc.removeEventListener("visibilitychange", sync);
            view.removeEventListener("pagehide", hide);
            view.removeEventListener("pageshow", show);
            sync();
        },
    };
}
