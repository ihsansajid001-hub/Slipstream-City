// Watches the everyday drivers: red lights, a car parked in their lane, a crash, and no two cars inside each other.
import assert from "node:assert/strict";
import { collide, LONG, type Solid } from "../src/bodies.ts";
import { CarPhysics } from "../src/car-physics.ts";
import { lamp, signals } from "../src/city/signals.ts";
import { TrafficBrain, tracks } from "../src/city/traffic.ts";
import { traffic } from "../shared/city.ts";
import { GARAGE } from "../shared/garage.ts";

assert.ok(signals.length > 40); let ms = 0, frames = 0, stopped = 0, cars = 0, ran = 0, passed = 0, over = 0, longest = 0, knocked = 0;
const spots = [[380, -800], ...[0, 9, 18, 27, 36, 45].map((i) => [signals[i].x, signals[i].z])];
for (const [x, z] of spots) {
  const b = new TrafficBrain(), was = new Map<number, number>(), still = new Map<number, number>();
  for (let f = 0; f < 60 * 100; f++) {
    const t = 5000 + f / 60, q = performance.now(); b.update(x, z, t, 1 / 60, 0, [], []); ms += performance.now() - q; frames++; b.settle();
    for (const i of b.near) { const m = b.minds![i], s0 = was.get(i); was.set(i, m.s); if (m.loose) knocked++; if (s0 === undefined || f < 300) continue; for (const o of tracks[traffic[i].route].stops) if (s0 <= o.s && m.s > o.s && m.s - s0 < 3) { passed++; if (lamp(o.sig, o.group, t) === 2 && lamp(o.sig, o.group, t - 1.5) === 2) ran++; } const w = m.v < 0.3 ? (still.get(i) ?? 0) + 1 / 60 : 0; still.set(i, w); longest = Math.max(longest, w); if (f % 30 === 0) { cars++; if (m.v < 0.3) stopped++; } }
    if (f % 60 === 0 && f > 300) for (const p of b.bodies) for (const c of b.bodies) if (p.traffic < c.traffic && Math.hypot(p.x - c.x, p.z - c.z) < 1.7) over++;
  }
}
console.log(`drivers: ${(ms / frames).toFixed(2)} ms a frame, ${passed} stop lines crossed, ${ran} on red, ${((stopped / cars) * 100).toFixed(0)}% waiting, longest wait ${longest.toFixed(0)} s, overlaps ${over}, knocked ${knocked}`);
assert.ok(passed > 40 && ran / passed < 0.05, "drivers stop at red lights");

// park a car in front of moving drivers: they stop short of it
let good = 0, tried = 0;
for (let i = 3; i < traffic.length && tried < 25; i += 13) {
  const b = new TrafficBrain(); b.update(0, 0, 100, 1 / 60, 0, [], []); const m = b.minds![i], t = tracks[traffic[i].route], s = (m.s + 32) % t.length; let k = 0; while (t.d[k + 1] <= s) k++; const p = t.p[k], q = t.p[(k + 1) % t.p.length]; if (p[2] > 0.5 || b.minds!.some((o, n) => n !== i && Math.hypot(o.pos.x - p[0], o.pos.z - p[1]) < 34)) continue; tried++;
  const c: Solid = { x: p[0], z: p[1], y: 0, h: Math.atan2(q[0] - p[0], q[1] - p[1]), vx: 0, vz: 0, w: 0, m: 1300, hit: 0 }; let hard = 0; for (let f = 0; f < 60 * 12; f++) { b.update(p[0], p[1], 100 + f / 60, 1 / 60, 0, [c], []); for (const o of b.bodies) { const h = collide(o, c); if (h) hard = Math.max(hard, h.speed); } b.settle(); }
  if (hard < 1) good++;
}
console.log(`a parked car in the lane: ${good} of ${tried} drivers never touched it`); assert.ok(good / tried > 0.8, "drivers stop for what is in their way");

// a crash moves both cars by weight, turns them, leaves damage, and never leaves them inside each other
for (const [side, turn, v] of [[0, 0, 30], [1, 0, 25], [0.6, 1.57, 22], [-1.2, 0.5, 40], [0, 3.14, 35]]) {
  const me = new CarPhysics(); me.spec = GARAGE[4]; me.world = { touch: () => null, ground: () => ({ y: 0, grip: 1 }) }; me.set(0, 0, 0); me.vf = v; const o: Solid = { x: side, z: 9, y: 0, h: turn, vx: 0, vz: 0, w: 0, m: 1250, hit: 0 };
  for (let i = 0; i < 240; i++) { me.step(1 / 120, { steer: 0, gas: 1, brake: 0, drift: false, boost: false }, [o]); o.x += o.vx / 120; o.z += o.vz / 120; o.h += o.w / 120; const d = Math.hypot(me.x - o.x, me.z - o.z); assert.ok(d > 1.6, `cars overlap at ${d.toFixed(2)} m`); if (turn === 0 && !side) assert.ok(d > 2 * LONG - 0.35, `bumper inside bumper: ${d.toFixed(2)}`); }
  assert.ok(o.hit! > 5 && me.crash.speed > 5 && Math.hypot(o.vx, o.vz) > 4, "both cars feel it"); if (side) assert.ok(Math.abs(o.h - turn) > 0.02, "an off-centre hit turns the car");
}
console.log("Traffic and crashes PASS");
