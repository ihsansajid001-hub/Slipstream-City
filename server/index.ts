import { randomInt } from "node:crypto";
import { createReadStream, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { WebSocketServer, type WebSocket } from "ws";
import { TICK_HZ, type ClientMsg } from "../shared/protocol.ts";
import { CityRoom } from "./city-room.ts";
import { Room } from "./room.ts";

const PORT = Number(process.env.PORT ?? 3100);
const DIST = resolve(import.meta.dirname, "../dist");
const MAX_ROOMS = 200;
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".woff2": "font/woff2", ".woff": "font/woff", ".jpg": "image/jpeg", ".webp": "image/webp", ".glb": "model/gltf-binary",
};

const SQUEEZE = new Set([".html", ".js", ".css", ".svg", ".bin"]), small = new Map<string, Buffer>(); // compressed once, then kept

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
let handler: Handler = (req, res) => {
  let path: string;
  try { path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname); }
  catch { res.writeHead(400).end(); return; }
  if (path === "/health") { res.end("ok"); return; }
  const file = resolve(join(DIST, path === "/" ? "index.html" : path)), stat = file.startsWith(DIST + sep) ? statSync(file, { throwIfNoEntry: false }) : undefined;
  if (!stat?.isFile()) { res.writeHead(404).end("Not found"); return; }
  // a browser that already has this very file is told so instead of being sent it again
  const tag = `W/"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`; if (req.headers["if-none-match"] === tag) { res.writeHead(304, { ETag: tag, Vary: "Accept-Encoding" }).end(); return; }
  const squeeze = SQUEEZE.has(extname(file)) && /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
  res.writeHead(200, {
    ...(squeeze ? { "Content-Encoding": "gzip" } : {}), Vary: "Accept-Encoding", ETag: tag,
    "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
    "Cache-Control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    "X-Content-Type-Options": "nosniff",
  });
  if (squeeze) { let z = small.get(file); if (!z) small.set(file, (z = gzipSync(readFileSync(file)))); res.end(z); return; }
  createReadStream(file).pipe(res);
};

const http = createServer((req, res) => handler(req, res));

if (process.argv.includes("--dev")) {
  const { createServer: createVite } = await import("vite");
  const vite = await createVite({ server: { middlewareMode: true, hmr: { server: http } } });
  handler = (req, res) => vite.middlewares(req, res);
}

const rooms = new Map<string, Room | CityRoom>();
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
function createRoom(open: boolean, roam: boolean) {
  let code: string;
  do code = Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join(""); while (rooms.has(code));
  const room = roam ? new CityRoom(code, open) : new Room(code, open);
  rooms.set(code, room);
  return room;
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
http.on("upgrade", (req, socket, head) => {
  if (req.url === "/ws") wss.handleUpgrade(req, socket, head, (ws) => connect(ws));
});

const alive = new WeakSet<WebSocket>();

function connect(ws: WebSocket) {
  let room: Room | CityRoom | null = null, id = 0, count = 0, since = Date.now();
  alive.add(ws);
  ws.on("pong", () => alive.add(ws));
  ws.on("error", () => ws.terminate());
  const refuse = (msg: string) => { ws.send(JSON.stringify({ t: "error", msg })); ws.close(); };
  const idle = setTimeout(() => { if (!room) ws.close(); }, 10_000);

  ws.on("message", (data) => {
    if (Date.now() - since > 1000) { since = Date.now(); count = 0; }
    if (++count > 120) { ws.close(1008, "Too many messages"); return; }
    let m: ClientMsg;
    try { m = JSON.parse(String(data)); } catch { return; }
    if (!m || typeof m !== "object") return;
    if (room) { room.message(id, m); return; }
    if (m.t !== "join") return;

    const name = String(m.name ?? "").replace(/[\p{C}]/gu, "").trim().slice(0, 16) || "Driver";
    if (m.room) {
      const found = rooms.get(String(m.room).toUpperCase());
      if (!found || found instanceof CityRoom !== !!m.roam) return refuse("That room has closed. Start a new one or use Quick race.");
      if (found.full) return refuse("That room is full.");
      room = found;
    } else {
      const free = m.create ? undefined : [...rooms.values()].find((r) => r.open && !r.full && (m.roam ? r instanceof CityRoom : r instanceof Room && r.phase === "lobby"));
      if (!free && rooms.size >= MAX_ROOMS) return refuse("All race servers are busy. Try again in a minute.");
      room = free ?? createRoom(!m.create, !!m.roam);
    }
    id = room.join(ws, name, m.color, m.car);
  });
  ws.on("close", () => {
    clearTimeout(idle);
    if (!room) return;
    room.leave(id);
    if (!room.humans.length) rooms.delete(room.code);
  });
}

let last = performance.now();
setInterval(() => {
  const now = performance.now(), dt = Math.min(0.2, (now - last) / 1000);
  last = now;
  for (const r of rooms.values()) r.tick(dt);
}, 1000 / TICK_HZ);

setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.has(ws)) { ws.terminate(); continue; }
    alive.delete(ws);
    ws.ping();
  }
}, 15_000);

http.listen(PORT, () => console.log(`Slipstream City running at http://localhost:${PORT}`));
