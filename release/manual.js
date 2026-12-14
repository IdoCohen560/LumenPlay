// Appended to the static measurement module. Only manual downloads use this
// overlay. The desktop collector controls scrolling through Playwright.
form.addEventListener("submit", () => {
  const session = running;
  if (!session) return;
  if (typeof IntersectionObserver !== "function") {
    stop("visibility check unavailable");
    return;
  }
  const { frame, events } = session;
  document.body.classList.add("recording");
  const visible = new IntersectionObserver(
    (entries) => {
      if (session !== running) return;
      if (
        entries.some(
          (entry) => !entry.isIntersecting || entry.intersectionRatio < 0.99,
        )
      )
        stop("game outside viewport");
    },
    { threshold: 0.99 },
  );
  events.signal.addEventListener(
    "abort",
    () => {
      visible.disconnect();
      document.body.classList.remove("recording");
    },
    { once: true },
  );
  visible.observe(frame);
});
