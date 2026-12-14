// Each game or scene owns one session. Abort signals detach per-entity listeners.
export function session<S extends string>(
  initial: S,
  graph: Record<S, readonly S[]>,
) {
  const lifetime = new AbortController();
  let state = initial;
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const systems: {
    order: number;
    step: (dt: number) => void;
    active: boolean;
  }[] = [];
  const pending: { name: string; data: unknown }[] = [];
  const external = new Set<() => void>();
  let dispatching = false;
  const live = () => {
    if (lifetime.signal.aborted) throw Error("Session destroyed");
  };
  if (!Object.hasOwn(graph, initial)) throw Error("Unknown initial state");
  function listen<T = unknown>(
    name: string,
    callback: (value: T) => void,
    until?: AbortSignal,
  ) {
    live();
    if (until?.aborted) return () => {};
    const set = listeners.get(name) ?? new Set();
    listeners.set(name, set);
    const handler = (data: unknown) => callback(data as T);
    set.add(handler);
    function off() {
      set.delete(handler);
      if (set.size === 0 && listeners.get(name) === set) listeners.delete(name);
      external.delete(off);
      until?.removeEventListener("abort", off);
    }
    if (until) external.add(off);
    until?.addEventListener("abort", off, { once: true });
    return off;
  }
  function emit(name: string, data: unknown) {
    live();
    pending.push({ name, data });
    if (dispatching) return;
    dispatching = true;
    try {
      for (let i = 0; i < pending.length; i++) {
        if (i >= 10000) throw Error("Event queue limit");
        const event = pending[i];
        const set = listeners.get(event.name);
        if (set)
          for (const callback of [...set])
            if (set.has(callback)) callback(event.data);
      }
    } finally {
      pending.length = 0;
      dispatching = false;
    }
  }
  return {
    get state() {
      return state;
    },
    signal: lifetime.signal,
    listen,
    emit,
    enter(to: S) {
      live();
      if (!Object.hasOwn(graph, to) || !graph[state].includes(to))
        throw Error("Invalid transition");
      const from = state;
      state = to;
      emit("transition", { from, to });
    },
    system(order: number, step: (dt: number) => void) {
      live();
      if (!Number.isFinite(order)) throw RangeError("Invalid order");
      const task = { order, step, active: true };
      systems.push(task);
      systems.sort((a, b) => a.order - b.order);
      return () => {
        if (task.active) {
          task.active = false;
          systems.splice(systems.indexOf(task), 1);
        }
      };
    },
    tick(dt: number) {
      live();
      if (!Number.isFinite(dt) || dt < 0) throw RangeError("Invalid delta");
      for (const task of systems.slice()) if (task.active) task.step(dt);
    },
    destroy() {
      if (lifetime.signal.aborted) return;
      for (const task of systems) task.active = false;
      systems.length = 0;
      for (const off of external) off();
      for (const set of listeners.values()) set.clear();
      listeners.clear();
      lifetime.abort();
    },
  };
}

// A handle belongs to one lease. Never use an object retained after release.
export function pool<T>(
  create: () => T,
  capacity: number,
  reset?: (item: T) => void,
  dispose?: (item: T) => void,
) {
  if (!Number.isSafeInteger(capacity) || capacity <= 0)
    throw RangeError("Invalid capacity");
  const idle: T[] = [],
    active = new Map<symbol, { item: T; life: AbortController }>();
  let closed = false;
  function release(id: symbol) {
    const lease = active.get(id);
    if (!lease) return false;
    active.delete(id);
    lease.life.abort();
    if (closed) dispose?.(lease.item);
    else {
      reset?.(lease.item);
      idle.push(lease.item);
    }
    return true;
  }
  return {
    get size() {
      return active.size;
    },
    acquire() {
      if (closed || active.size >= capacity) throw Error("Pool unavailable");
      const id = Symbol();
      active.set(id, {
        item: idle.length ? idle.pop()! : create(),
        life: new AbortController(),
      });
      return id;
    },
    get: (id: symbol) => active.get(id)?.item,
    signal(id: symbol) {
      const lease = active.get(id);
      if (!lease) throw Error("Stale lease");
      return lease.life.signal;
    },
    release,
    destroy() {
      closed = true;
      for (const key of active.keys()) release(key);
      for (const item of idle) dispose?.(item);
      idle.length = 0;
    },
  };
}

export interface AdapterInfo {
  id: string;
  api: 1;
  capabilities: string[];
}
export function adapters(reviewed: Record<string, () => () => void>) {
  const registry = new Map(Object.entries(reviewed));
  const mounted = new Map<string, () => void>();
  function inspect(input: unknown): AdapterInfo {
    if (
      !input ||
      typeof input !== "object" ||
      Object.getPrototypeOf(input) !== Object.prototype ||
      Object.keys(input).sort().join(",") !== "api,capabilities,id"
    )
      throw Error("Invalid adapter manifest");
    const { api, id, capabilities } = input as AdapterInfo;
    const valid = (name: unknown) =>
      typeof name === "string" && /^[A-Za-z][a-zA-Z0-9_-]{0,63}$/.test(name);
    if (
      api !== 1 ||
      !valid(id) ||
      !Array.isArray(capabilities) ||
      capabilities.length > 64 ||
      !capabilities.every(valid)
    )
      throw Error("Unsupported adapter");
    return { api, id, capabilities: [...capabilities] };
  }
  return {
    inspect,
    mount(input: unknown) {
      const { id } = inspect(input);
      const activate = registry.get(id);
      if (!activate || mounted.has(id)) throw Error("Adapter not available");
      const cleanup = activate();
      function unload() {
        if (mounted.get(id) !== unload) return;
        mounted.delete(id);
        cleanup();
      }
      mounted.set(id, unload);
      return unload;
    },
    destroy() {
      for (const unload of mounted.values()) unload();
    },
  };
}

// Lightweight replay diagnostic for JSON snapshots, never a security digest.
function checksum(value: unknown) {
  const text = JSON.stringify(value, (_, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((k) => [k, item[k]]),
        )
      : item,
  );
  if (text === undefined) throw TypeError("Expected JSON snapshot");
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++)
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}
export function replay<A>(inputs: readonly { tick: number; action: A }[]) {
  const events = structuredClone([...inputs]).sort((a, b) => a.tick - b.tick);
  if (events.some((e) => !Number.isSafeInteger(e.tick) || e.tick < 0))
    throw RangeError("Invalid event tick");
  const hashes: number[] = [];
  let cursor = 0;
  return {
    get hashes(): readonly number[] {
      return hashes;
    },
    step(simulate: (actions: readonly A[], tick: number) => unknown) {
      const actions: A[] = [],
        tick = hashes.length;
      while (events[cursor]?.tick === tick)
        actions.push(events[cursor++].action);
      hashes.push(checksum(simulate(actions, tick)));
    },
  };
}
export function firstDivergence(a: readonly number[], b: readonly number[]) {
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    if (a[i] !== b[i]) return i;
  return null;
}

// Dedicated workers make cancellation immediate even for CPU-bound jobs.
// The host provides reviewed code. No worker URL comes from game JSON.
export function jobs<I, O>(
  fallback: (input: I, signal: AbortSignal) => O | Promise<O>,
  options: { worker?: () => Worker; parallel?: number; limit?: number } = {},
) {
  const { worker, parallel = 2, limit = 64 } = options;
  if (
    !Number.isSafeInteger(parallel) ||
    parallel < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < parallel
  )
    throw RangeError("Invalid queue limits");
  type Job = { start: () => void; cancel: () => void };
  const pending: Job[] = [],
    active = new Set<Job>();
  let closed = false;
  function drain() {
    while (!closed && active.size < parallel && pending.length) {
      const job = pending.shift()!;
      active.add(job);
      job.start();
    }
  }
  function run(input: I, signal?: AbortSignal): Promise<O> {
    return new Promise<O>((resolve, reject) => {
      if (closed || signal?.aborted) {
        reject(new DOMException("Canceled", "AbortError"));
        return;
      }
      if (active.size + pending.length >= limit) {
        reject(new Error("Job queue full"));
        return;
      }
      const data = structuredClone(input);
      const controller = new AbortController();
      let thread: Worker | undefined,
        settled = false;
      function finish(accept: boolean, result: unknown) {
        if (settled) return;
        settled = true;
        signal?.removeEventListener("abort", job.cancel);
        if (thread) {
          thread.onmessage = null;
          thread.onerror = null;
          thread.onmessageerror = null;
          thread.terminate();
        }
        active.delete(job);
        const index = pending.indexOf(job);
        if (index >= 0) pending.splice(index, 1);
        if (accept) resolve(result as O);
        else reject(result);
        queueMicrotask(drain);
      }
      const job: Job = {
        cancel() {
          controller.abort();
          finish(false, new DOMException("Canceled", "AbortError"));
        },
        start() {
          try {
            if (!worker || typeof Worker === "undefined") {
              Promise.resolve()
                .then(() => {
                  controller.signal.throwIfAborted();
                  return fallback(data, controller.signal);
                })
                .then(
                  (result) => finish(true, result),
                  (e) => finish(false, e),
                );
              return;
            }
            thread = worker();
            thread.onmessage = (e) => finish(true, e.data);
            thread.onerror = () => finish(false, new Error("Worker failed"));
            thread.onmessageerror = () =>
              finish(false, new Error("Invalid worker message"));
            thread.postMessage(data);
          } catch (e) {
            finish(false, e);
          }
        },
      };
      signal?.addEventListener("abort", job.cancel, { once: true });
      pending.push(job);
      drain();
    });
  }
  return {
    run,
    get size() {
      return pending.length + active.size;
    },
    destroy() {
      closed = true;
      for (const job of [...active, ...pending]) job.cancel();
    },
  };
}
