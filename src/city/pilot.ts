// A computer driver: the same car physics as the player, steered along a line through the streets.
import { G } from "../../shared/cars.ts";
import { ground, touch } from "../../shared/city.ts";
import type { CityCarSpec } from "../../shared/garage.ts";
import type { Way } from "../../shared/nav.ts";
import type { Body } from "../bodies.ts";
import { CarPhysics } from "../car-physics.ts";

export interface Line { x: number[]; z: number[]; w: number[]; s: number[]; v: number[]; length: number }
const STEP = 5, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** Rounds the corners of a way and works out how fast each part can be taken. */
export function line(way: Way[], grip = 2.6, care = 0.5): Line {
  const x: number[] = [], z: number[] = [], w: number[] = [];
  for (let i = 0; i + 1 < way.length; i++) { const [ax, az, , aw] = way[i], [bx, bz, , bw] = way[i + 1], n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / STEP)); for (let k = 0; k < n; k++) { x.push(ax + ((bx - ax) * k) / n); z.push(az + ((bz - az) * k) / n); w.push(Math.min(aw, bw)); } }
  const e = way.at(-1)!; x.push(e[0]); z.push(e[1]); w.push(e[3]);
  for (let pass = 0; pass < 5; pass++) for (const a of [x, z]) { let was = a[0]; for (let i = 1; i + 1 < a.length; i++) { const now = a[i]; a[i] = (was + now * 2 + a[i + 1]) / 4; was = now; } }
  const s = [0]; for (let i = 1; i < x.length; i++) s.push(s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]));
  const v = x.map((_, i) => { const a = Math.max(0, i - 2), b = Math.min(x.length - 1, i + 2); if (b - a < 4) return 90; const bend = Math.abs(wrap(Math.atan2(x[b] - x[i], z[b] - z[i]) - Math.atan2(x[i] - x[a], z[i] - z[a]))) / Math.max(1, (s[b] - s[a]) / 2); return Math.max(7, Math.sqrt((grip * G * care) / Math.max(bend, 1e-4))); });
  for (let i = v.length - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * 9 * (s[i + 1] - s[i])));
  return { x, z, w, s, v, length: s.at(-1)! };
}

export class Pilot {
  car = new CarPhysics(); at = 0; line: Line | null = null; stuck = 0; lost = 0;
  private back = 0; private lane = 0; private acc = 0;
  constructor(spec: CityCarSpec) { this.car.spec = spec; this.car.world = { touch, ground }; this.car.boost = 1; }
  follow(l: Line, at = 0) { this.line = l; this.at = at; }
  get s() { return this.line?.s[this.at] ?? 0; }
  /** One frame of driving. `aim` heads straight for a place; otherwise the line is followed, no faster than `limit`. */
  drive(dt: number, others: Body[], o: { limit?: number; aim?: { x: number; z: number; v: number }; push?: number; boost?: boolean } = {}) {
    const c = this.car; let tx = 0, tz = 0, want = o.limit ?? 90;
    if (o.aim) { tx = o.aim.x; tz = o.aim.z; want = Math.min(want, o.aim.v); }
    else if (this.line) {
      const l = this.line, n = l.x.length; let best = Infinity, to = this.at;
      for (let i = Math.max(0, this.at - 3); i < Math.min(n, this.at + 14); i++) { const d = Math.hypot(l.x[i] - c.x, l.z[i] - c.z); if (d < best) { best = d; to = i; } } this.at = to; this.lost = best;
      const look = Math.min(n - 1, to + 2 + Math.round(Math.abs(c.vf) * 0.11)); tx = l.x[look]; tz = l.z[look]; want = Math.min(want, l.v[Math.min(n - 1, to + 1)] * (o.push ?? 1));
      // move over for slower cars in the way
      const hx = Math.sin(c.h), hz = Math.cos(c.h), room = Math.max(0, l.w[to] / 2 - 1.6); let lane = 0, seen = Infinity;
      for (const b of others) { const dx = b.x - c.x, dz = b.z - c.z, ahead = dx * hx + dz * hz, side = dz * hx - dx * hz; if (ahead > 2 && ahead < 12 + Math.abs(c.vf) * 1.1 && ahead < seen && Math.abs(side) < 2.6) { seen = ahead; lane = side > 0 ? -3.2 : 3.2; } }
      this.lane += (clamp(lane, -room, room) - this.lane) * Math.min(1, dt * (lane ? 3.5 : 1)); const fx = l.x[look] - l.x[Math.max(0, look - 1)], fz = l.z[look] - l.z[Math.max(0, look - 1)], f = Math.hypot(fx, fz) || 1; tx -= (fz / f) * this.lane; tz += (fx / f) * this.lane;
    }
    const off = wrap(Math.atan2(tx - c.x, tz - c.z) - c.h), v = c.vf; this.stuck = Math.abs(v) < 1.2 && want > 4 ? this.stuck + dt : Math.max(0, this.stuck - dt * 2);
    if (this.stuck > 1.6 && this.back <= 0) { this.back = 1.3; this.stuck = 0.4; } this.back -= dt; const reversing = this.back > 0; if (Math.abs(off) > 1.2) want = Math.min(want, 9);
    const input = reversing ? { steer: clamp(off * 2, -1, 1), gas: 0, brake: 1, drift: false, boost: false } : { steer: clamp(-off * 2.4, -1, 1), gas: clamp((want - v) * 0.6, 0, 1), brake: v > want + 1.5 ? clamp((v - want) * 0.2, 0, 1) : 0, drift: false, boost: !!o.boost && want > v + 6 && Math.abs(off) < 0.15 };
    for (this.acc = Math.min(this.acc + dt, 0.1); this.acc >= 1 / 60; this.acc -= 1 / 60) c.step(1 / 60, input, others);
  }
}
