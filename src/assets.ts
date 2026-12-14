// A manifest describes immutable runtime resources. The host supplies decoders.
export type Asset = {
  id: string;
  path: string;
  origin: string;
  license: string;
  sha256: string;
  bytes: number;
  decodedBytes: number;
  dependencies: string[];
};
export interface Manifest {
  schemaVersion: 1;
  assets: Asset[];
}
function validPath(path: string) {
  return (
    typeof path === "string" &&
    path.length <= 255 &&
    /^([a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(path)
  );
}
export function assetRegistry(input: Manifest, maxDecoded = 256 * 1024 * 1024) {
  if (
    !input ||
    input.schemaVersion !== 1 ||
    !Array.isArray(input.assets) ||
    input.assets.length > 4096 ||
    !Number.isSafeInteger(maxDecoded) ||
    maxDecoded < 1
  )
    throw Error("Invalid asset manifest");
  const entries = new Map<string, Asset>();
  const paths = new Set<string>();
  for (const item of input.assets) {
    if (
      !item ||
      typeof item.id !== "string" ||
      !/^[a-zA-Z][\w-]{0,62}$/.test(item.id) ||
      entries.has(item.id)
    )
      throw Error("Invalid or duplicate asset ID");
    if (!validPath(item.path) || paths.has(item.path.toLowerCase()))
      throw Error("Invalid or duplicate asset path");
    if (
      [item.license, item.origin].some(
        (x) => typeof x !== "string" || !x.trim() || x.length > 512,
      )
    )
      throw Error("Missing asset attribution");
    if (typeof item.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(item.sha256))
      throw Error("Invalid SHA-256");
    if (
      ![item.bytes, item.decodedBytes].every(
        (n) => Number.isSafeInteger(n) && n > 0,
      ) ||
      item.decodedBytes > maxDecoded ||
      item.bytes > maxDecoded
    )
      throw Error("Asset exceeds budget");
    if (
      !Array.isArray(item.dependencies) ||
      item.dependencies.length > 128 ||
      item.dependencies.some((x) => typeof x !== "string") ||
      new Set(item.dependencies).size !== item.dependencies.length
    )
      throw Error("Invalid dependencies");
    paths.add(item.path.toLowerCase());
    const entry = structuredClone(item);
    Object.freeze(entry.dependencies);
    entries.set(item.id, Object.freeze(entry));
  }
  function get(id: string) {
    const item = entries.get(id);
    if (!item) throw Error("Unknown asset");
    return item;
  }
  function plan(ids: readonly string[]) {
    const depth = new Map<string, number>(),
      active = new Set<string>();
    const assets: Asset[] = [];
    let decodedBytes = 0,
      bytes = 0;
    function visit(id: string) {
      if (depth.has(id)) return;
      if (active.has(id) || active.size >= 64)
        throw Error("Dependency cycle or depth limit");
      const item = get(id);
      active.add(id);
      for (const dep of item.dependencies) visit(dep);
      active.delete(id);
      // A previously visited subtree still contributes its full dependency depth.
      const height =
        1 + Math.max(0, ...item.dependencies.map((dep) => depth.get(dep)!));
      if (height > 64) throw Error("Dependency cycle or depth limit");
      depth.set(id, height);
      assets.push(item);
      decodedBytes += item.decodedBytes;
      bytes += item.bytes;
    }
    for (const id of ids) visit(id);
    return { assets, bytes, decodedBytes };
  }
  const all = plan([...entries.keys()]);
  return { get, plan, all };
}

// Leases pin their dependency closure. Concurrent callers share in-flight work.
export function assetStore<T>(
  registry: ReturnType<typeof assetRegistry>,
  budget: number,
  load: (
    asset: Asset,
    signal: AbortSignal,
    dependencies: ReadonlyMap<string, T>,
  ) => Promise<T>,
  dispose: (value: T) => void,
  { concurrency = 4 }: { concurrency?: number } = {},
) {
  if (!Number.isSafeInteger(budget) || budget <= 0)
    throw RangeError("Invalid budget");
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64)
    throw RangeError("Invalid concurrency");
  type Entry = {
    priority: boolean;
    start: () => void;
    reject: (reason: unknown) => void;
    deps: Entry[];
    asset: Asset;
    controller: AbortController;
    refs: number;
    ready: Promise<T>;
    used: number;
    value?: T;
    settled: boolean;
  };
  const cache = new Map<string, Entry>();
  const queue = new Set<Entry>();
  const speculative = new Set<AbortController>();
  let running = 0,
    scheduled = false;
  // Wake on a reservation or completion. No frame polling or per-request timers.
  function wake() {
    if (scheduled || closed) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      while (!closed && running < concurrency) {
        let selected: Entry | undefined;
        for (const e of queue) {
          if (!e.deps.every((d) => d.settled)) continue;
          if (!selected || e.priority) selected = e;
          if (e.priority) break;
        }
        if (!selected) break;
        queue.delete(selected);
        selected.start();
      }
    });
  }
  let used = 0,
    time = 0,
    closed = false;
  function remove(e: Entry) {
    if (cache.get(e.asset.id) !== e) return;
    cache.delete(e.asset.id);
    used -= e.asset.decodedBytes;
    e.controller.abort();
    queue.delete(e);
    if (!e.settled) {
      e.reject(e.controller.signal.reason);
      for (const waiting of queue)
        if (waiting.deps.includes(e)) remove(waiting);
    }
    if (e.settled) dispose(e.value!);
  }
  function reserve(asset: Asset, priority: boolean) {
    const entry = cache.get(asset.id);
    if (entry) {
      entry.refs++;
      entry.priority ||= priority;
      entry.used = ++time;
      return entry;
    }
    const controller = new AbortController();
    const deps = asset.dependencies.map((id) => cache.get(id)!);
    let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
    const ready = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const next: Entry = {
      asset,
      controller,
      deps,
      priority,
      ready,
      reject,
      refs: 1,
      used: ++time,
      settled: false,
      async start() {
        running++;
        try {
          const values = new Map(deps.map((d) => [d.asset.id, d.value!]));
          const value = await load(asset, controller.signal, values);
          if (controller.signal.aborted) {
            dispose(value);
            controller.signal.throwIfAborted();
          }
          next.value = value;
          next.settled = true;
          resolve(value);
        } catch (error) {
          reject(error);
          remove(next);
        } finally {
          running--;
          wake();
        }
      },
    };
    queue.add(next);
    used += asset.decodedBytes;
    cache.set(asset.id, next);
    return next;
  }
  async function request(
    ids: readonly string[],
    signal: AbortSignal | undefined,
    priority: boolean,
  ) {
    if (closed) throw Error("Store closed");
    signal?.throwIfAborted();
    const { assets, decodedBytes } = registry.plan(ids);
    if (decodedBytes > budget) throw Error("Insufficient asset budget");
    const required = new Set(assets.map((a) => a.id));
    let additional = assets.reduce(
      (n, a) => n + (cache.has(a.id) ? 0 : a.decodedBytes),
      0,
    );
    if (priority && used + additional > budget && speculative.size) {
      // Cancel speculative leases only if unpinned eviction would be insufficient.
      let available = budget - used;
      for (const e of cache.values())
        if (!e.refs && !required.has(e.asset.id))
          available += e.asset.decodedBytes;
      if (available < additional) {
        for (const controller of speculative) controller.abort();
        additional = assets.reduce(
          (n, a) => n + (cache.has(a.id) ? 0 : a.decodedBytes),
          0,
        );
      }
    }
    const candidates = [...cache.values()]
      .filter((e) => !e.refs && !required.has(e.asset.id))
      .sort((a, b) => a.used - b.used);
    if (
      used +
        additional -
        candidates.reduce((n, e) => n + e.asset.decodedBytes, 0) >
      budget
    )
      throw Error("Insufficient asset budget");
    for (const e of candidates) {
      if (used + additional <= budget) break;
      remove(e);
    }
    const entries = assets.map((a) => reserve(a, priority));
    wake();
    let released = false;
    function release() {
      if (released) return;
      released = true;
      signal?.removeEventListener("abort", abort);
      for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i];
        e.used = ++time;
        if (--e.refs === 0 && !e.settled) remove(e);
      }
    }
    let rejectCanceled: (err: unknown) => void;
    const canceled = new Promise<never>((_, reject) => {
      rejectCanceled = reject;
    });
    function abort() {
      release();
      rejectCanceled(signal?.reason);
    }
    signal?.addEventListener("abort", abort, { once: true });
    try {
      const values = await Promise.race([
        Promise.all(entries.map((e) => e.ready)),
        canceled,
      ]);
      signal?.throwIfAborted();
      if (closed) throw Error("Store closed");
      return {
        values: new Map(values.map((value, i) => [assets[i].id, value])),
        release,
      };
    } catch (error) {
      release();
      throw error;
    }
  }
  function acquire(ids: readonly string[], signal?: AbortSignal) {
    return request(ids, signal, true);
  }
  async function prefetch(ids: readonly string[], signal?: AbortSignal) {
    const cancel = new AbortController();
    speculative.add(cancel);
    try {
      const lease = await request(
        ids,
        signal ? AbortSignal.any([signal, cancel.signal]) : cancel.signal,
        false,
      );
      lease.release();
      return !cancel.signal.aborted;
    } catch (error) {
      if (cancel.signal.aborted) return false;
      throw error;
    } finally {
      speculative.delete(cancel);
    }
  }
  return {
    acquire,
    prefetch,
    get bytes() {
      return used;
    },
    get size() {
      return cache.size;
    },
    destroy() {
      closed = true;
      for (const e of [...cache.values()].reverse()) remove(e);
    },
  };
}

// Keep failures bounded before passing any bytes to an application decoder.
async function readBody(
  body: ReadableStream<Uint8Array>,
  length: number,
  exact: boolean,
) {
  const bytes = new Uint8Array(length);
  const reader = body.getReader();
  let offset = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > bytes.length) {
      void reader.cancel().catch(() => {});
      throw RangeError("Asset too large");
    }
    bytes.set(value, offset);
    offset += value.length;
  }
  if (!exact) return bytes.subarray(0, offset);
  if (offset !== length) throw RangeError("Incomplete asset");
  return bytes;
}

function backoff(delay: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    function stop() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, delay);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

export interface DownloadPolicy {
  timeoutMs?: number;
  retries?: number;
}
export async function fetchAsset(
  item: Asset | Pick<Asset, "path" | "bytes" | "sha256">,
  base: URL,
  signal?: AbortSignal,
  policy?: DownloadPolicy,
) {
  return download(item, base, signal, policy, true);
}

// The revision comes from a trusted build, never from the downloaded document.
export async function fetchRegistry(
  revision: string,
  base: URL,
  signal?: AbortSignal,
  policy?: DownloadPolicy,
): Promise<ReturnType<typeof assetRegistry>> {
  if (typeof revision !== "string" || !/^[a-f0-9]{64}$/.test(revision))
    throw Error("Invalid manifest revision");
  const bytes = await download(
    { path: revision + ".json", sha256: revision, bytes: 256 * 1024 },
    base,
    signal,
    policy,
    false,
  );
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  return assetRegistry(JSON.parse(text));
}

async function download(
  item: Pick<Asset, "path" | "bytes" | "sha256">,
  base: URL,
  signal: AbortSignal | undefined,
  { timeoutMs = 20000, retries = 0 }: DownloadPolicy = {},
  exact: boolean,
) {
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 120000 ||
    !Number.isInteger(retries) ||
    retries < 0 ||
    retries > 2
  )
    throw RangeError("Invalid download policy");
  const { path, bytes: length, sha256 } = item;
  if (
    !validPath(path) ||
    !Number.isSafeInteger(length) ||
    length < 1 ||
    typeof sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(sha256)
  )
    throw Error("Invalid asset descriptor");
  const url = new URL(path, base);
  if (
    url.origin !== location.origin ||
    !/^https?:$/.test(url.protocol) ||
    url.username ||
    url.password
  )
    throw Error("Local assets only");
  let bytes: Uint8Array<ArrayBuffer>;
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(timeoutMs);
    const active = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const response = await fetch(url, {
        signal: active,
        credentials: "omit",
        redirect: "manual",
        cache: attempt ? "reload" : "default",
      });
      if (response.ok && response.body) {
        bytes = await readBody(response.body, length, exact);
        active.throwIfAborted();
        break;
      }
      void response.body?.cancel().catch(() => {});
      if (
        attempt >= retries ||
        ![408, 500, 502, 503, 504].includes(response.status) ||
        response.headers.has("Retry-After")
      )
        throw Error("Asset unavailable");
    } catch (error) {
      signal?.throwIfAborted();
      if (
        attempt >= retries ||
        (!timeout.aborted && !(error instanceof TypeError))
      )
        throw error;
    }
    await backoff(250 * 2 ** attempt, signal);
  }
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  signal?.throwIfAborted();
  if (
    Array.from(digest, (x) => x.toString(16).padStart(2, "0")).join("") !==
    sha256
  )
    throw Error("Asset integrity mismatch");
  return bytes;
}
