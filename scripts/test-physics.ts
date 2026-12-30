// Drives the real car model round the track, without a browser.
import assert from "node:assert/strict";
import { CarPhysics, type Controls } from "../src/car-physics.ts";
import { at, deltaS, LENGTH, nearest, PADS, WALL } from "../shared/track.ts";
import { BOOST_SPEED } from "../shared/protocol.ts";
import { CARS, type CarSpec } from "../shared/cars.ts";

/** Speed the road allows at s, leaving room to brake for what is coming. */
function pace(spec: CarSpec, s: number, wet: number, push: number) {
  const g = spec.grip * (wet ? spec.wet : 1) * 9.81 * push;
  let v = 99;
  for (let d = 0; d < 130; d += 5) v = Math.min(v, Math.sqrt(g / Math.max(1e-4, Math.abs(at(s + d).curv)) + 2 * g * 0.65 * d));
  return v;
}
function lap(spec: CarSpec, o: { wet?: number; drift?: boolean; boost?: boolean; careless?: boolean } = {}) {
  const c = new CarPhysics(); c.spec = spec; c.place(0); c.wet = o.wet ?? 0;
  let progress = -10, t = 0, top = 0, turbos = 0, was = 0, hits = 0, lean = 0;
  while (progress < LENGTH && t < 200) {
    const a = at(c.near.s + 6 + c.vf * 0.35), d = Math.atan2(a.x - c.x, a.z - c.z) - Math.atan2(Math.sin(c.h) * c.vf - Math.cos(c.h) * c.vl, Math.cos(c.h) * c.vf + Math.sin(c.h) * c.vl + 1e-6);
    const turn = -Math.atan2(Math.sin(d), Math.cos(d)), fast = c.vf > pace(spec, c.near.s, c.wet, 0.8);
    c.bump = 0;
    const steer = o.careless ? 0.15 : Math.max(-1, Math.min(1, turn * 5));
    c.step(1 / 120, { steer, gas: fast && !o.careless ? 0 : 1, brake: fast && !o.careless ? 0.8 : 0, drift: !!o.drift && Math.abs(at(c.near.s + 8).curv) > 0.009, boost: !!o.boost && Math.abs(turn) < 0.05 }, []);
    if (c.turbo > was + 0.3) turbos++; was = c.turbo;
    progress += deltaS(progress, c.near.s); t += 1 / 120;
    top = Math.max(top, Math.hypot(c.vf, c.vl)); lean = Math.max(lean, Math.abs(Math.atan2(c.vl, Math.max(3, c.vf))) * 57.3); if (c.bump > 0.1) hits++;
    assert.ok(Math.abs(c.near.lat) <= WALL + 0.05 && Number.isFinite(c.x + c.h + c.spin), "stays inside the barriers");
  }
  return { t: +t.toFixed(1), kmh: Math.round(top * 3.6), hits, turbos, lean: Math.round(lean) };
}
/** Open tarmac: drives for a while with fixed controls, ignoring the track. */
function field(spec: CarSpec, v0: number, secs: number, f: (t: number, c: CarPhysics) => Partial<Controls>, wet = 0) {
  const c = new CarPhysics(); c.spec = spec; c.wet = wet; c.vf = v0;
  let t100 = Infinity;
  for (let i = 0; i < secs * 120; i++) {
    const p = at(60); Object.assign(c, { x: p.x, z: p.z }); c.near = nearest(p.x, p.z, c.near.i);
    c.step(1 / 120, { ...flat, ...f(i / 120, c) }, []); c.turbo = Math.min(c.turbo, 0);
    if (c.vf >= 100 / 3.6) t100 = Math.min(t100, (i + 1) / 120);
  }
  return Object.assign(c, { t100, speed: Math.hypot(c.vf, c.vl) });
}
const flat: Controls = { steer: 0, gas: 1, brake: 0, drift: false, boost: false };
// the new rewards: a held drift gives a burst when released, following a car gives a slipstream, pads boost
{
  const c = new CarPhysics(), p = at(60); c.set(p.x, p.z, Math.atan2(p.tx, p.tz)); c.vf = 40;
  for (let i = 0; i < 90; i++) c.step(1 / 120, { ...flat, steer: i < 30 ? 0.8 : -0.8, drift: true }, []);
  const charge = c.charge; c.step(1 / 120, flat, []);
  assert.ok(charge > 0.45 && c.turbo > 0.5, `drift gives a turbo (charge ${charge.toFixed(2)})`);
  const d = new CarPhysics(); d.set(p.x, p.z, Math.atan2(p.tx, p.tz)); d.vf = 40;
  for (let i = 0; i < 100; i++) d.step(1 / 120, flat, [{ x: d.x + Math.sin(d.h) * 10, z: d.z + Math.cos(d.h) * 10 }]);
  assert.ok(d.draft > 0.9, "slipstream builds behind another car");
  const q = at(PADS[0].s - 6, PADS[0].lat), e = new CarPhysics(); e.set(q.x, q.z, Math.atan2(q.tx, q.tz)); e.vf = 40;
  for (let i = 0; i < 30; i++) e.step(1 / 120, flat, []);
  assert.ok(e.padHit && e.turbo > 0, "pads boost");
}

const table: Record<string, unknown> = {};
for (const spec of CARS) {
  const run = field(spec, 0, 90, () => ({}));
  assert.ok(Math.abs(run.t100 / spec.t100 - 1) < 0.05, `${spec.name} 0-100 in ${run.t100}`);
  assert.ok(Math.abs((run.vf * 3.6) / spec.top - 1) < 0.05, `${spec.name} top speed ${run.vf * 3.6}`);
  const still = field(spec, 0, 5, () => ({ gas: 0, steer: 1 }));
  assert.ok(Math.abs(still.vf) + Math.abs(still.vl) + Math.abs(still.spin) < 0.01, "stands still when parked");

  // a tap of steering at speed settles again, and a hard corner stays controlled
  const settle = field(spec, 55, 4, (t) => ({ steer: t < 0.4 ? 1 : 0 }));
  assert.ok(Math.abs(settle.spin) < 0.03 && Math.abs(settle.vl) < 0.5, `${spec.name} settles (spin ${settle.spin.toFixed(3)}, slide ${settle.vl.toFixed(2)})`);
  const corner = field(spec, 35, 3, () => ({ steer: 1, gas: 0.6 })), pull = (corner.spin * corner.speed) / 9.81;
  assert.ok(pull > spec.grip * 0.7 && Math.abs(corner.vl / corner.vf) < 0.3, `${spec.name} corners at ${pull.toFixed(2)} g, slide ${(corner.vl / corner.vf).toFixed(2)}`);

  // a held drift keeps its speed at a catchable angle, then comes back straight
  const drift = field(spec, 35, 2, () => ({ steer: 0.3, drift: true })), angle = Math.atan2(-drift.vl, drift.vf) * 57.3;
  assert.ok(angle > 12 && angle < 45, `${spec.name} drift angle ${angle}`);
  assert.ok(drift.speed > 35 * 0.85, `${spec.name} drift keeps speed ${drift.speed}`);
  const after = field(spec, 35, 3.5, (t) => ({ steer: t < 1.5 ? 0.3 : 0, drift: t < 1.5 }));
  assert.ok(Math.abs(after.vl) < 1.5 && Math.abs(after.spin) < 0.15, `${spec.name} recovers (slide ${after.vl.toFixed(2)}, spin ${after.spin.toFixed(2)})`);

  const dry = lap(spec), rain = lap(spec, { wet: 1 }), slide = lap(spec, { drift: true }), boosted = lap(spec, { boost: true }), careless = lap(spec, { careless: true });
  table[spec.name] = { t100: +run.t100.toFixed(2), top: Math.round(run.vf * 3.6), cornerG: +pull.toFixed(2), driftDeg: Math.round(angle), driftKeeps: `${Math.round((drift.speed / 35) * 100)}%`, dry: dry.t, rain: rain.t, drift: slide.t, driftLean: slide.lean, turbos: slide.turbos, boost: boosted.t, hits: `${dry.hits}/${rain.hits}/${slide.hits}` };
  assert.ok(rain.t > dry.t, "rain is slower");
  assert.ok(boosted.t < dry.t && boosted.kmh <= BOOST_SPEED * 3.6 + 2, "boost is faster but limited");
  assert.ok(careless.t < 200, "scraping the wall never gets stuck");
}
console.table(table);
// the same drive drawn at 30, 60 and 144 frames a second ends in the same place
{
  const ends = [30, 60, 144].map((fps) => {
    const c = new CarPhysics(); c.spec = CARS[1]; c.place(0);
    let acc = 0, n = 0;
    for (let i = 0; i < 10 * fps; i++) { acc += 1 / fps; while (acc >= 1 / 120 - 1e-9 && n < 1200) { acc -= 1 / 120; c.step(1 / 120, { ...flat, steer: Math.sin(n++ / 90) * 0.6 }, []); } }
    return c;
  });
  for (const e of ends) assert.ok(Math.hypot(e.x - ends[0].x, e.z - ends[0].z) < 0.25, "same path at any frame rate");
}
console.log("PASS  driving");
