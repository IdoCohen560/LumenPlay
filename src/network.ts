export interface Command<I> {
  owner: number;
  seq: number;
  input: I;
}
export interface Snapshot<S> {
  tick: number;
  players: { ack: number; state: S }[];
}
export interface Rules<S, I> {
  initial: readonly S[];
  validInput: (value: unknown) => value is I;
  validState: (value: unknown) => value is S;
  // Reducers are pure. Positions, scores and ownership come from the authority.
  apply: (state: S, input: I, owner: number) => S;
}
export function fields(
  v: unknown,
  keys: string[],
): v is Record<string, unknown> {
  return (
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((key) => Object.hasOwn(v, key))
  );
}
function sequence(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
}
function check<S, I>(rules: Rules<S, I>, state: Snapshot<S>) {
  if (
    !fields(state, ["tick", "players"]) ||
    !sequence(state.tick) ||
    !Array.isArray(state.players) ||
    state.players.length !== rules.initial.length ||
    !state.players.every(
      (p) =>
        fields(p, ["ack", "state"]) &&
        sequence(p.ack) &&
        rules.validState(p.state),
    )
  )
    throw Error("snapshot");
}
// Latest valid command per owner and tick wins. A connection supplies its authenticated slot.
export function authority<S, I>(rules: Rules<S, I>) {
  if (
    !rules.initial.length ||
    rules.initial.length > 32 ||
    !rules.initial.every(rules.validState)
  )
    throw Error("initial");
  let current: Snapshot<S> = {
    tick: 0,
    players: rules.initial.map((state) => ({
      ack: 0,
      state: structuredClone(state),
    })),
  };
  const inbox = new Map<number, Command<I>>();
  function submit(slot: number, packet: unknown) {
    if (
      !fields(packet, ["owner", "seq", "input"]) ||
      !sequence(slot) ||
      slot >= current.players.length ||
      !sequence(packet.seq) ||
      !packet.seq
    )
      return "invalid";
    if (packet.owner !== slot) return "ownership";
    if (!rules.validInput(packet.input)) return "invalid";
    const ack = current.players[slot].ack;
    if (packet.seq <= (inbox.get(slot)?.seq ?? ack)) return "stale";
    if (packet.seq > ack + 64) return "window";
    inbox.set(slot, {
      owner: slot,
      seq: packet.seq,
      input: structuredClone(packet.input),
    });
    return "accepted";
  }
  const snapshot = () => structuredClone(current);
  function advance() {
    const accepted: Command<I>[] = [];
    const players = current.players.map((p, owner) => {
      const cmd = inbox.get(owner);
      if (!cmd) return p;
      const state = rules.apply(p.state, cmd.input, owner);
      if (!rules.validState(state)) throw Error("state");
      accepted.push(cmd);
      return { ack: cmd.seq, state };
    });
    current = { tick: current.tick + 1, players };
    inbox.clear();
    return { snapshot: snapshot(), accepted };
  }
  return {
    submit,
    advance,
    snapshot,
    disconnect(slot: number) {
      inbox.delete(slot);
    },
  };
}

export function replica<S, I>(
  rules: Rules<S, I>,
  owner: number,
  initial: Snapshot<S>,
) {
  check(rules, initial);
  if (!sequence(owner) || owner >= initial.players.length)
    throw RangeError("owner");
  const history = [structuredClone(initial)];
  let seq = initial.players[owner].ack,
    predicted = structuredClone(initial.players[owner].state);
  let pending: Command<I>[] = [];
  function send(input: I) {
    if (!rules.validInput(input)) throw Error("input");
    if (pending.length >= 64) throw Error("backpressure");
    const next = rules.apply(predicted, input, owner);
    if (!rules.validState(next)) throw Error("state");
    predicted = next;
    const message = { owner, seq: ++seq, input };
    pending.push(structuredClone(message));
    return message;
  }
  function receive(snapshot: Snapshot<S>) {
    check(rules, snapshot);
    const last = history[history.length - 1];
    if (snapshot.tick <= last.tick) return false;
    const local = snapshot.players[owner];
    if (
      local.ack > seq ||
      snapshot.players.some((p, i) => p.ack < last.players[i].ack)
    )
      throw Error("ack");
    const remaining = pending.filter((p) => p.seq > local.ack);
    let next = structuredClone(local.state);
    for (const cmd of remaining) next = rules.apply(next, cmd.input, owner);
    if (!rules.validState(next)) throw Error("state");
    pending = remaining;
    predicted = next;
    history.push(structuredClone(snapshot));
    if (history.length > 32) history.shift();
    return true;
  }
  function sample(
    slot: number,
    tick: number,
    blend: (from: S, to: S, f: number) => S,
  ) {
    if (
      !sequence(slot) ||
      slot >= initial.players.length ||
      !Number.isFinite(tick)
    )
      throw Error("sample");
    let previous = history[0];
    for (const frame of history) {
      if (frame.tick >= tick) {
        const t =
          frame === previous
            ? 0
            : (tick - previous.tick) / (frame.tick - previous.tick);
        return blend(
          structuredClone(previous.players[slot].state),
          structuredClone(frame.players[slot].state),
          t,
        );
      }
      previous = frame;
    }
    return structuredClone(previous.players[slot].state);
  }
  return {
    send,
    receive,
    sample,
    get pending() {
      return pending.length;
    },
    get predicted() {
      return structuredClone(predicted);
    },
    get tick() {
      return history[history.length - 1].tick;
    },
  };
}

export interface Point {
  x: number;
  y: number;
}
function point(p: unknown): p is Point {
  return (
    fields(p, ["x", "y"]) &&
    typeof p.x === "number" &&
    typeof p.y === "number" &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y)
  );
}
export function interpolate(a: Point, b: Point, t: number) {
  if (!Number.isFinite(t) || t < 0 || t > 1) throw RangeError("fraction");
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
export function approach(a: Point, b: Point, limit: number) {
  if (!Number.isFinite(limit) || limit <= 0) throw RangeError("distance");
  const length = Math.hypot(a.x - b.x, a.y - b.y);
  return length <= limit ? { ...b } : interpolate(a, b, limit / length);
}
export const arena: Rules<Point, Point> = {
  initial: [
    { x: 4, y: 8 },
    { x: 28, y: 8 },
  ],
  validInput: (v): v is Point =>
    point(v) &&
    Number.isInteger(v.x) &&
    Number.isInteger(v.y) &&
    Math.abs(v.x) + Math.abs(v.y) <= 1,
  validState: (v): v is Point =>
    point(v) &&
    Number.isInteger(v.x) &&
    Number.isInteger(v.y) &&
    v.x >= 0 &&
    v.x <= 32 &&
    v.y >= 0 &&
    v.y <= 16,
  apply: (p, input) => ({
    x: Math.max(0, Math.min(p.x + input.x, 32)),
    y: Math.max(0, Math.min(p.y + input.y, 16)),
  }),
};

// Join a trusted endpoint. Resumption codes stay in memory, outside the input log.
export function connect<S, I>(
  url: string,
  code: string,
  rules: Rules<S, I>,
  onStatus: (status: string) => void = () => {},
) {
  const socket = new WebSocket(url);
  type Client = {
    owner: number;
    resume: string;
    local: ReturnType<typeof replica<S, I>>;
    send: (input: I) => void;
    close: () => void;
    closed: Promise<number>;
  };
  let client: Client | undefined;
  const closed = new Promise<number>((resolve) =>
    socket.addEventListener("close", (e) => resolve(e.code)),
  );
  return new Promise<Client>((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.close();
      reject(Error("join timeout"));
    }, 6000);
    socket.onopen = () => socket.send(JSON.stringify({ join: code }));
    socket.onclose = () => {
      clearTimeout(timeout);
      if (!client) reject(Error("join failed"));
    };
    socket.onmessage = (e) => {
      try {
        if (typeof e.data !== "string" || e.data.length > 16384)
          throw Error("frame");
        const message = JSON.parse(e.data);
        if (!client) {
          const { owner, resume, snapshot } = message;
          if (typeof resume !== "string" || !/^[0-9a-f]{64}$/.test(resume))
            throw Error("join");
          const local = replica(rules, owner, snapshot);
          client = {
            owner,
            resume,
            local,
            closed,
            close: () => socket.close(),
            send(input) {
              if (
                socket.readyState !== WebSocket.OPEN ||
                socket.bufferedAmount >= 16384
              )
                throw Error("connection");
              const frame = JSON.stringify({
                owner,
                seq: Number.MAX_SAFE_INTEGER,
                input,
              });
              if (new TextEncoder().encode(frame).length > 512)
                throw RangeError("payload");
              socket.send(JSON.stringify(local.send(input)));
            },
          };
          clearTimeout(timeout);
          resolve(client);
        } else if (fields(message, ["snapshot"]))
          client.local.receive(message.snapshot as Snapshot<S>);
        else if (
          fields(message, ["status"]) &&
          typeof message.status === "string"
        )
          onStatus(message.status);
        else throw Error("response");
      } catch {
        socket.close(4000, "protocol");
      }
    };
  });
}
