// Runs a whole race between two scripted players against a real server, plus a cheating check.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { WebSocket } from "ws";
import { at, gridSlot, LENGTH } from "../shared/track.ts";
import { type RoomInfo, type ServerMsg } from "../shared/protocol.ts";

const PORT = "3199", LAPS = 1; // one lap keeps the test short
const server = spawn(process.execPath, ["server/index.ts"], { env: { ...process.env, PORT, LOBBY_MS: "1500", RACE_LAPS: String(LAPS) }, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((r) => server.stdout.once("data", r));

function player(name: string, speed: number, opts: { room?: string; create?: boolean } = {}) {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
  const p = { id: 0, room: null as RoomInfo | null, fixes: 0, seen: new Set<number>(), error: "", s: 0, ws, drive: true };
  let last = Date.now();
  ws.on("open", () => ws.send(JSON.stringify({ t: "join", name, ...opts })));
  ws.on("message", (d) => {
    const m: ServerMsg = JSON.parse(String(d));
    if (m.t === "welcome") { p.id = m.id; p.room = m.room; }
    if (m.t === "room") {
      p.room = m.room;
      if (m.room.phase === "countdown") p.s = gridSlot(m.room.players.find((q) => q.id === p.id)!.slot).progress;
    }
    if (m.t === "fix") p.fixes++;
    if (m.t === "error") p.error = m.msg;
    if (m.t === "w") for (const c of m.c) p.seen.add(c[0]);
  });
  const timer = setInterval(() => {
    const now = Date.now(), dt = (now - last) / 1000;
    last = now;
    if (p.room?.phase !== "racing" || !p.drive || ws.readyState !== 1) return;
    p.s += speed * dt;
    const q = at(p.s);
    ws.send(JSON.stringify({ t: "s", x: q.x, z: q.z, h: Math.atan2(q.tx, q.tz), v: speed, st: 0, f: 0 }));
  }, 50);
  ws.on("close", () => clearInterval(timer));
  return p;
}
const until = async (what: string, ok: () => boolean, ms: number) => {
  const end = Date.now() + ms;
  while (!ok()) { if (Date.now() > end) throw new Error(`Timed out: ${what}`); await new Promise((r) => setTimeout(r, 30)); }
};

try {
  const a = player("Ada", 73), b = player("Bo", 70);
  await until("both in one room", () => a.room?.players.length === 2 && a.room.code === b.room?.code, 3000);
  await until("race starts", () => a.room?.phase === "racing", 9000);
  assert.equal(a.room!.players.length, 4, "computer drivers fill the grid");

  const late = player("Late", 60, { room: a.room!.code });
  await until("late player waits", () => !!late.room?.players.find((p) => p.id === late.id)?.waiting, 2000);

  // a teleport must be refused
  const cheat = at(a.s + LENGTH / 3);
  a.ws.send(JSON.stringify({ t: "s", x: cheat.x, z: cheat.z, h: 0, v: 50, st: 0, f: 0 }));
  await until("teleport refused", () => a.fixes > 0, 1000);
  a.fixes = 0;

  await until("results", () => a.room?.phase === "results", ((LAPS * LENGTH) / 70) * 1000 + 15000);
  const result = a.room!.players;
  const fa = result.find((p) => p.id === a.id)!.finish!, fb = result.find((p) => p.id === b.id)!.finish!;
  assert.ok(fa < fb, "the faster driver wins");
  assert.equal(a.fixes, 0, "honest driving is never corrected");
  assert.equal(a.seen.size, 4, "every car is broadcast");

  const gone = player("Gone", 1, { room: "ZZZZZ" });
  await until("missing room message", () => gone.error.includes("closed"), 2000);
  console.log(`PASS  track ${Math.round(LENGTH)} m, ${LAPS} lap, Ada ${(fa / 1000).toFixed(1)}s, Bo ${(fb / 1000).toFixed(1)}s`);
  for (const p of [a, b, late]) p.ws.close();
} finally {
  server.kill();
}
