import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { WebSocketServer, WebSocket } from "ws";
import { authority, arena, fields } from "../dist/network.js";

// Loopback development host. Only the process holding the host can issue invitations.
export async function localSession(rules = arena) {
  const world = authority(rules);
  const token = () => randomBytes(32).toString("hex");
  const seats = rules.initial.map(() => ({
    code: token(),
    socket: null,
    received: 0,
  }));
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 512,
    perMessageDeflate: false,
  });
  const module = readFileSync(new URL("../dist/network.js", import.meta.url));
  const server = createServer((req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    if (req.headers.host !== host || req.method !== "GET")
      return res.writeHead(403).end();
    if (req.url === "/network.js")
      return res
        .writeHead(200, { "Content-Type": "text/javascript" })
        .end(module);
    if (req.url === "/")
      return res
        .writeHead(200, {
          "Content-Type": "text/html",
          "Content-Security-Policy":
            "default-src 'none'; script-src 'self'; connect-src 'self' ws://" +
            host,
        })
        .end("<!doctype html><title>Local session</title>");
    res.writeHead(404).end();
  });
  server.maxConnections = 32;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const host = "127.0.0.1:" + server.address().port;
  const origin = "http://" + host;
  server.on("upgrade", (req, socket, head) => {
    if (
      req.headers.host !== host ||
      req.headers.origin !== origin ||
      req.url !== "/session" ||
      sockets.clients.size >= 16
    )
      return socket.destroy();
    sockets.handleUpgrade(req, socket, head, (ws) =>
      sockets.emit("connection", ws),
    );
  });
  function send(ws, msg) {
    if (ws.readyState !== WebSocket.OPEN) return;
    const text = JSON.stringify(msg);
    if (ws.bufferedAmount > 65536 || Buffer.byteLength(text) > 16384)
      return ws.close(1008, "capacity");
    ws.send(text);
  }
  sockets.on("connection", (ws) => {
    let slot = -1,
      requests = 0;
    const timeout = setTimeout(() => ws.terminate(), 5000);
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      clearTimeout(timeout);
      if (slot >= 0 && seats[slot].socket === ws) {
        seats[slot].socket = null;
        world.disconnect(slot);
      }
    });
    ws.on("message", (data, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (binary) return ws.close(1003, "text only");
      if (slot < 0 ? ++requests > 1 : ++seats[slot].received > 16)
        return ws.close(1008, "limit");
      let packet;
      try {
        packet = JSON.parse(data.toString("utf8"));
      } catch {
        return ws.close(1007, "json");
      }
      if (slot < 0) {
        if (!fields(packet, ["join"]) || typeof packet.join !== "string")
          return ws.close(1008, "join");
        const index = seats.findIndex((s) => s.code === packet.join);
        if (index < 0 || seats[index].socket) return ws.close(1008, "join");
        clearTimeout(timeout);
        slot = index;
        const seat = seats[slot];
        seat.socket = ws;
        seat.code = token();
        send(ws, {
          owner: slot,
          resume: seat.code,
          snapshot: world.snapshot(),
        });
        return;
      }
      const status = world.submit(slot, packet);
      send(ws, { status });
    });
  });
  return {
    origin,
    url: "ws://" + host + "/session",
    invite: (slot) => seats[slot].code,
    get connected() {
      return seats.filter((s) => s.socket).length;
    },
    advance() {
      const frame = world.advance();
      for (const seat of seats) {
        seat.received = 0;
        if (seat.socket) send(seat.socket, { snapshot: frame.snapshot });
      }
      return frame;
    },
    snapshot: world.snapshot,
    async close() {
      for (const ws of sockets.clients) ws.terminate();
      sockets.close();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
