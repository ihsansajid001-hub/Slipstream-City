// Checks the open city: its layout, driving into things, traffic, and the online room.
import assert from "node:assert/strict";
import { spawn as run } from "node:child_process";
import { WebSocket } from "ws";
import { GARAGE } from "../shared/garage.ts";
import { buildings, ground, HALF_X, HALF_Z, parked, pointOn, props, repairs, repairAt, roadAt, roads, spawn, touch, traffic, trafficAt } from "../shared/city.ts";
import { hourAt, monthAt, weatherAt } from "../shared/clock.ts";
import type { RoomInfo, ServerMsg } from "../shared/protocol.ts";
import { CarPhysics } from "../src/car-physics.ts";

const t0 = performance.now();
for (let k = 0; k < 8; k++) { const p = spawn(k); assert.ok(!touch(p.x, p.z, 1.3) && roadAt(p.x, p.z)?.r.name === "Jalan Ampang", `starting place ${k} is clear`); }
// drive the middle of every street, following its height, and count the places where something is in the way
let steps = 0, blocked = 0; const where = new Map<string, number>();
for (const r of roads) if (r.c < 5) { let y = r.y[0]; for (let s = 0; s < r.length; s += 4) { const p = pointOn(r, s, 0), g = ground(p.x, p.z, y); y = Math.abs(g.y - p.y) < 1.7 ? p.y : g.y; steps++; if (touch(p.x, p.z, 1, y)) { blocked++; where.set(r.name || "unnamed", (where.get(r.name || "unnamed") ?? 0) + 1); } } }
console.log(`streets blocked: ${blocked} of ${steps}`, [...where].sort((a, b) => b[1] - a[1]).slice(0, 8));
assert.ok(blocked / steps < 0.01, "streets are open");
let bad = 0, n = 0;
for (const t of traffic) for (let k = 0; k < 40; k++) {
  const a = trafficAt(t, k * 3.7), b = trafficAt(t, k * 3.7 + 0.05), d = Math.hypot(b.x - a.x, b.z - a.z);
  n++; if (touch(a.x, a.z, 0.8, a.y)) bad++;
  assert.ok(d < 1 && Number.isFinite(a.h), `traffic moves smoothly (${d.toFixed(2)} m)`);
}
console.log(`traffic touching something: ${bad} of ${n}`);
assert.ok(bad / n < 0.02, "traffic keeps clear");
assert.equal(repairs.length, 7); for (const p of repairs) { assert.ok(repairAt(p.x, p.z) >= 0 && !touch(p.x, p.z, 1.2), "repair shops can be driven through"); }
console.log(`map checks ${Math.round(performance.now() - t0)} ms`);
assert.ok(hourAt(0) === 9 && Math.abs(hourAt(60_000) - 10) < 1e-9, "one real minute is one hour");
for (let t = 0; t < 1e7; t += 1000) { const a = weatherAt(t), b = weatherAt(t + 1000); assert.ok(Math.abs(a.rain - b.rain) < 0.05 && Math.abs(a.wet - b.wet) < 0.05, "weather changes gradually"); }
{ // storms belong to the late afternoon, mist to the morning, haze to the middle of the year, and every kind turns up
  const seen = new Map<string, number>(); let pm = 0, am = 0; for (let t = 90_000; t < 12 * 40 * 24 * 60_000; t += 120_000) { const w = weatherAt(t), h = hourAt(t), m = monthAt(t); seen.set(w.name, (seen.get(w.name) ?? 0) + 1); if (w.name === "Thunderstorm") { if (h >= 13 && h < 23) pm++; else am++; } if (w.name === "Morning mist") assert.ok(h >= 5 && h < 9.1, "mist in the morning"); if (w.name === "Haze") assert.ok(m >= 5 && m <= 9, "haze from June to October"); }
  assert.ok(seen.size === 8 && pm > am * 10, "Malaysian weather"); console.log("weather", Object.fromEntries(seen)); }

// twenty minutes of wild driving: never inside a wall, never stuck for good, never a broken number
let stuck = 0, far = 0;
for (let n = 0; n < 20; n++) {
  const c = new CarPhysics(); c.spec = GARAGE[n % GARAGE.length]; c.world = { touch, ground }; const p = spawn(n % 8); c.set(p.x, p.z, p.h);
  let still = 0;
  for (let i = 0; i < 60 * 120; i++) {
    const back = still > 60; if (still > 300) still = 0;
    c.step(1 / 120, { steer: Math.sin(i / (90 + n * 13)) * 1.2 * (back ? -1 : 1), gas: back ? 0 : 1, brake: back ? 1 : 0, drift: i % 900 > 700, boost: i % 1500 > 1200 }, []);
    still = Math.abs(c.vf) < 1.5 || back ? still + 1 : 0;
    if (Math.abs(c.vf) < 0.5) stuck++;
    assert.ok(Number.isFinite(c.x + c.z + c.h + c.vf + c.spin), "numbers stay sane");
    assert.ok((touch(c.x, c.z, 0.5, c.y)?.depth ?? 0) < 0.8 && Math.abs(c.x) < HALF_X && Math.abs(c.z) < HALF_Z, `inside a wall at ${c.x.toFixed(1)}, ${c.z.toFixed(1)}`);
  }
  far = Math.max(far, Math.hypot(c.x - p.x, c.z - p.z));
}
assert.ok(far > 300, "the car gets somewhere");

const PORT = "3198", server = run(process.execPath, ["server/index.ts"], { env: { ...process.env, PORT, JOIN_MS: "1500" }, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((ok) => server.stdout.once("data", ok));
function person(name: string, extra = {}) {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`), p = { ws, id: 0, room: null as RoomInfo | null, fixes: 0, seen: new Map<number, number[]>() };
  ws.on("open", () => ws.send(JSON.stringify({ t: "join", name, roam: true, ...extra })));
  ws.on("message", (d) => { const m: ServerMsg = JSON.parse(String(d)); if (m.t === "welcome") { p.id = m.id; p.room = m.room; } if (m.t === "room") p.room = m.room; if (m.t === "fix") p.fixes++; if (m.t === "w") for (const c of m.c) p.seen.set(c[0], c); });
  return p;
}
const until = async (what: string, ok: () => boolean) => { const end = Date.now() + 3000; while (!ok()) { if (Date.now() > end) throw new Error(`Timed out: ${what}`); await new Promise((r) => setTimeout(r, 20)); } };
try {
  const a = person("Ada", { car: 9, color: 827 }); await until("Ada is in", () => !!a.room); // the first one in is the host
  const b = person("Bo", { car: 2 }), race = person("Cy", { roam: undefined });
  await until("two share a city", () => a.room?.players.length === 2 && a.room.code === b.room?.code);
  assert.ok(race.room === null || race.room.code !== a.room!.code, "racing and roaming are kept apart");
  const ada = b.room!.players.find((p) => p.id === a.id)!;
  assert.deepEqual([ada.car, ada.color], [9, 827], "others see the car, wheels, wing and stickers that were picked");
  const s = spawn(0), send = (x: number, z: number) => a.ws.send(JSON.stringify({ t: "s", x, z, h: 0, v: 5, st: 0, f: 0 }));
  const mx = s.x + Math.sin(s.h) * 3, mz = s.z + Math.cos(s.h) * 3;
  send(mx, mz); await until("the move is shared", () => Math.abs((b.seen.get(a.id)?.[2] ?? 0) - mz) < 0.1 && Math.abs((b.seen.get(a.id)?.[1] ?? 0) - mx) < 0.1); assert.equal(a.fixes, 0);
  send(s.x + 900, s.z); await until("a teleport is refused", () => a.fixes === 1);
  a.ws.send(JSON.stringify({ t: "s", x: mx, z: mz, h: 0, v: 0, st: 0, f: 0, d: 56832 })); await until("the other player sees the dents", () => b.seen.get(a.id)?.[7] === 56832);
  b.ws.send(JSON.stringify({ t: "later" })); a.ws.send(JSON.stringify({ t: "later" })); await until("time moves on for both", () => b.room?.skip === 3);
  // police cars are seen by the others, but only near the driver they chase
  a.ws.send(JSON.stringify({ t: "cops", u: [[0, mx + 20, mz, 1, 10, 1], [1, mx + 2000, mz, 1, 10, 1]] })); await until("the other player sees the police", () => b.seen.has(-(a.id * 10 + 1))); assert.ok(!b.seen.has(-(a.id * 10 + 2)), "police far away are refused");
  // a race together: one starts, the other joins on the grid, gates count in order, the first one home wins
  const say = (p: typeof a, m: object) => p.ws.send(JSON.stringify(m)), racer = (id: number) => b.room?.race?.racers.find((q) => q.id === id), pause = (ms: number) => new Promise((r) => setTimeout(r, ms)), fixed = b.fixes;
  say(a, { t: "race", id: 0, gates: 3 }); await until("the race is offered", () => b.room?.race?.by === a.id); say(b, { t: "enter" }); await until("both are on the grid", () => b.room?.race?.racers.length === 2 && b.fixes === fixed + 1);
  say(b, { t: "gate", g: 1 }); await pause(b.room!.race!.startAt - Date.now() + 750); assert.equal(racer(b.id)?.gate, 0, "no gate before the start");
  say(b, { t: "gate", g: 3 }); say(b, { t: "gate", g: 1 }); say(b, { t: "gate", g: 2 }); await until("gates in order, not all at once", () => racer(b.id)?.gate === 1); await pause(720); assert.equal(racer(b.id)?.gate, 1);
  say(b, { t: "gate", g: 2 }); await pause(720); say(b, { t: "gate", g: 3 }); await until("Bo finishes", () => racer(b.id)?.finish != null); assert.equal(racer(a.id)?.finish, null);
  say(a, { t: "quit" }); await until("the race ends", () => b.room?.race === null);
  for (const p of [a, b, race]) p.ws.close();
} finally { server.kill(); }
console.log(`PASS  city: ${roads.length} roads, ${buildings.length} buildings, ${props.length} trees and lamps, ${parked.length} parked, ${traffic.length} moving cars; furthest wild drive ${Math.round(far)} m, stopped ${((stuck / 144000) * 100).toFixed(1)}% of the time`);
