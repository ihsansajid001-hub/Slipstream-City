// A scripted second player for trying multiplayer alone: node scripts/bot.ts [room] [speed]
import { WebSocket } from "ws";
import { at, gridSlot } from "../shared/track.ts";
import type { RoomInfo, ServerMsg } from "../shared/protocol.ts";
const [room, speed = "46"] = process.argv.slice(2);
const ws = new WebSocket(process.env.WS ?? "ws://localhost:3100/ws");
let info: RoomInfo | null = null, id = 0, s = 0, last = Date.now();
ws.on("open", () => ws.send(JSON.stringify({ t: "join", name: "Second Player", ...(room ? { room } : {}) })));
ws.on("message", (d) => {
  const m: ServerMsg = JSON.parse(String(d));
  if (m.t === "welcome") { id = m.id; console.log(`Joined room ${m.room.code}`); }
  if (m.t === "error") console.log(m.msg);
  if (m.t === "welcome" || m.t === "room") {
    if (m.room.phase !== info?.phase) console.log(m.room.phase, m.room.players.map((p) => `${p.name}:${p.finish ?? "-"}`).join(" "));
    info = m.room;
    if (info.phase === "countdown") s = gridSlot(info.players.find((p) => p.id === id)!.slot).progress;
  }
});
ws.on("close", () => process.exit());
setInterval(() => {
  const dt = (Date.now() - last) / 1000; last = Date.now();
  if (info?.phase !== "racing" || ws.readyState !== 1) return;
  s += Number(speed) * dt;
  const p = at(s, Math.sin(s / 60) * 3);
  ws.send(JSON.stringify({ t: "s", x: p.x, z: p.z, h: Math.atan2(p.tx, p.tz), v: Number(speed), st: 0, f: 0 }));
}, 50);
