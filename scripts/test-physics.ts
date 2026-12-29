// Drives the real car model round the track, without a browser.
import assert from "node:assert/strict";
import { CarPhysics, type Controls } from "../src/car-physics.ts";
import { at, deltaS, LENGTH, PADS, WALL } from "../shared/track.ts";
import { BOOST_SPEED, MAX_SPEED } from "../shared/protocol.ts";

function lap(style: (c: CarPhysics, turn: number) => Partial<Controls>, wet = 0) {
  const c = new CarPhysics(); c.place(0); c.wet = wet;
  let progress = -10, t = 0, top = 0, turbos = 0, was = 0, hits = 0, slide = 0;
  while (progress < LENGTH && t < 200) {
    const a = at(c.near.s + 10 + c.vf * 0.45), d = Math.atan2(a.x - c.x, a.z - c.z) - c.h, turn = Math.atan2(Math.sin(d), Math.cos(d));
    c.bump = 0;
    c.step(1 / 120, { steer: Math.max(-1, Math.min(1, -turn * 6)), gas: 1, brake: 0, drift: false, boost: false, ...style(c, turn) }, []);
    if (c.turbo > was + 0.3) turbos++; was = c.turbo;
    progress += deltaS(progress, c.near.s); t += 1 / 120;
    top = Math.max(top, Math.hypot(c.vf, c.vl)); slide = Math.max(slide, Math.abs(c.vl)); if (c.bump > 0.1) hits++;
    assert.ok(Math.abs(c.near.lat) <= WALL + 0.05, "stays inside the barriers");
  }
  return { t: +t.toFixed(1), kmh: Math.round(top * 3.6), top, hits, turbos, slide: +slide.toFixed(1), boost: c.boost };
}
// the new rewards: a held drift gives a burst when released, following a car gives a slipstream, pads boost
{
  const flat = { steer: 0, gas: 1, brake: 0, drift: false, boost: false };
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

const normal = lap(() => ({})), boosted = lap((c, turn) => ({ boost: Math.abs(turn) < 0.1 && c.boost > 0.05 })), drift = lap((_, turn) => ({ drift: Math.abs(turn) > 0.11 }));
const careless = lap((_, turn) => ({ steer: turn > 0 ? 0.4 : -0.1 }));
const rain = lap(() => ({}), 1);
console.log({ normal, boosted, drift, careless, rain });
assert.ok(rain.slide > normal.slide && rain.t >= normal.t && rain.t < normal.t * 1.15, "rain slides more and is a little slower");
assert.ok(normal.top <= MAX_SPEED + 0.5, "cornering must not add speed");
assert.ok(boosted.top <= BOOST_SPEED + 0.5 && boosted.t < normal.t, "boost is faster but limited");
assert.ok(drift.slide > normal.slide, "drifting slides");
assert.ok(careless.t < 200 || careless.hits > 0, "scraping the wall never escapes it");
console.log("PASS  driving");
