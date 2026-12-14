export type Binding = { keys?: readonly string[]; buttons?: readonly number[] };
export function actions<A extends string>(
  target: HTMLElement,
  initial: Record<A, Binding>,
  onChange: (action: A, held: boolean) => void,
) {
  const stop = new AbortController();
  const options = { signal: stop.signal };
  const bindings = new Map(Object.entries(initial) as [A, Binding][]);
  const keys = new Set<string>();
  const held = new Set<A>();
  const touches = new Map<number, A>();
  let pad = new Set<number>();
  function refresh() {
    for (const [id, binding] of bindings) {
      const down = !!(
        binding.keys?.some((k) => keys.has(k)) ||
        binding.buttons?.some((b) => pad.has(b)) ||
        Array.from(touches.values()).includes(id)
      );
      if (held.has(id) === down) continue;
      if (down) held.add(id);
      else held.delete(id);
      onChange(id, down);
    }
  }
  function clear() {
    keys.clear();
    touches.clear();
    pad.clear();
    refresh();
  }
  target.addEventListener(
    "keydown",
    (e) => {
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        !Array.from(bindings.values()).some((b) => b.keys?.includes(e.code))
      )
        return;
      e.preventDefault();
      keys.add(e.code);
      refresh();
    },
    options,
  );
  target.addEventListener(
    "keyup",
    (e) => {
      keys.delete(e.code);
      refresh();
    },
    options,
  );
  target.addEventListener("blur", clear, options);
  window.addEventListener("blur", clear, options);
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) clear();
    },
    options,
  );
  return {
    down: (id: A) => held.has(id),
    clear,
    rebind(id: A, binding: Binding) {
      if (!bindings.has(id)) throw RangeError("Unknown action");
      bindings.set(id, binding);
      refresh();
    },
    bindTouch(el: HTMLElement, id: A) {
      if (!bindings.has(id)) throw RangeError("Unknown action");
      el.addEventListener(
        "pointerdown",
        (e) => {
          e.preventDefault();
          el.setPointerCapture(e.pointerId);
          touches.set(e.pointerId, id);
          refresh();
        },
        options,
      );
      function release(e: PointerEvent) {
        touches.delete(e.pointerId);
        refresh();
      }
      for (const event of [
        "pointerup",
        "pointercancel",
        "lostpointercapture",
      ] as const)
        el.addEventListener(event, release, options);
    },
    poll(gamepad: Gamepad | null | undefined) {
      if (stop.signal.aborted) return;
      pad = new Set();
      if (document.activeElement === target && !document.hidden)
        gamepad?.buttons.forEach((b, i) => {
          if (b.pressed) pad.add(i);
        });
      refresh();
    },
    destroy() {
      stop.abort();
      clear();
    },
  };
}

type Store = Pick<Storage, "getItem" | "setItem">;
// Save to alternating slots. The last valid slot survives a failed write.
export function checkpoints<T>(
  storage: Store,
  key: string,
  version: number,
  valid: (value: unknown) => value is T,
  migrate?: (value: unknown, from: number) => T,
) {
  if (!Number.isSafeInteger(version) || version < 1 || !key)
    throw RangeError("Invalid checkpoint");
  function latest() {
    let result: { slot: number; sequence: number; data: T } | undefined;
    for (let slot = 0; slot < 2; slot++) {
      const raw = storage.getItem(key + ":" + slot);
      if (!raw || raw.length > 524288) continue;
      try {
        const item = JSON.parse(raw);
        if (
          !Number.isSafeInteger(item.sequence) ||
          item.sequence < 1 ||
          !Number.isSafeInteger(item.version) ||
          item.version < 1
        )
          continue;
        if (item.version > version)
          throw new RangeError("Save requires a newer version");
        const data =
          item.version === version
            ? item.data
            : migrate?.(item.data, item.version);
        if (valid(data) && (!result || result.sequence < item.sequence))
          result = { slot, sequence: item.sequence, data };
      } catch (e) {
        if (
          e instanceof RangeError &&
          e.message === "Save requires a newer version"
        )
          throw e;
      }
    }
    return result;
  }
  return {
    load: () => latest()?.data,
    save(data: T) {
      if (!valid(data)) throw new TypeError("Invalid checkpoint data");
      const prev = latest();
      const sequence = (prev?.sequence ?? 0) + 1;
      const raw = JSON.stringify({ version, sequence, data });
      if (!Number.isSafeInteger(sequence) || raw.length > 524288)
        throw RangeError("Checkpoint limit");
      if (!valid(JSON.parse(raw).data))
        throw new TypeError("Non-serializable data");
      storage.setItem(key + ":" + (prev?.slot === 0 ? 1 : 0), raw);
      return sequence;
    },
  };
}

export function messages<K extends string>(
  fallback: Record<K, string>,
  locales: Record<string, Partial<Record<K, string>>>,
) {
  return (locale: string, key: K) => {
    for (const name of [locale, locale.split("-")[0]]) {
      const table = Object.hasOwn(locales, name) ? locales[name] : undefined;
      if (table && Object.hasOwn(table, key) && typeof table[key] === "string")
        return table[key]!;
    }
    return fallback[key];
  };
}
