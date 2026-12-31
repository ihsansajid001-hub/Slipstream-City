// The drivers of everyday cars. Each keeps its distance, stops at red lights, watches for anything in its way,
// moves over for sirens, goes round a blocked lane, and reacts when it is hit.
import { ground, routes, touch, traffic, trafficAt } from "../../shared/city.ts";
import { collide, type Solid } from "../bodies.ts";
import type { Moving } from "./crowd.ts";
import { groupOf, lamp, signals, type Signal } from "./signals.ts";

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const NEAR = 330, BRAKE = 1.7, GAP = 2.2, BODY = 4.6;
/** Routes measured in metres, with the speed for each point and the stop lines on the way. */
interface Track { p: number[][]; d: number[]; v: number[]; length: number; stops: { s: number; sig: Signal; group: 0 | 1 }[] }
export const tracks: Track[] = routes.map((r) => {
  const n = r.p.length, d = [0], v: number[] = []; for (let i = 0; i < n; i++) { const a = r.p[i], b = r.p[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); d.push(d[i] + l); v.push(clamp(l / Math.max(1e-3, r.t[i + 1] - r.t[i]), 3, 14)); }
  const stops: Track["stops"] = []; for (const sig of signals) { let was = true; for (let i = 0; i < n * 2; i++) { const p = r.p[i % n], q = Math.hypot(p[0] - sig.x, p[1] - sig.z), inside = q < sig.r && p[2] < 1; if (inside && !was && i > 0) { let through = false; for (let k = i; k < i + 24; k++) { const o = r.p[k % n]; if (Math.hypot(o[0] - sig.x, o[1] - sig.z) < sig.core) { through = true; break; } } const a = r.p[(i + n - 1) % n], s = d[(i + n - 1) % n]; if (through && !stops.some((o) => Math.abs(o.s - s) < 1)) stops.push({ s, sig, group: groupOf(sig, Math.atan2(p[0] - a[0], p[1] - a[1])) }); } was = inside; } }
  return { p: r.p, d, v, length: d[n], stops: stops.sort((a, b) => a.s - b.s) };
});
interface Place { x: number; y: number; z: number; h: number }
function put(t: Track, s: number, k: number, side: number, out: Place) {
  const n = t.p.length; while (k < n - 1 && t.d[k + 1] <= s) k++; while (k > 0 && t.d[k] > s) k--;
  const a = t.p[k], b = t.p[(k + 1) % n], c = t.p[(k + 2) % n], f = (s - t.d[k]) / (t.d[k + 1] - t.d[k] || 1), h0 = Math.atan2(b[0] - a[0], b[1] - a[1]), h = h0 + wrap(Math.atan2(c[0] - b[0], c[1] - b[1]) - h0) * f;
  out.x = a[0] + (b[0] - a[0]) * f - Math.cos(h) * side; out.z = a[1] + (b[1] - a[1]) * f + Math.sin(h) * side; out.y = a[2] + (b[2] - a[2]) * f; out.h = h; return k;
}
/** One driver. `side` is how far right of the lane the car is, `turn` how far it points away from it. */
interface Mind { s: number; k: number; v: number; acc: number; side: number; want: number; turn: number; next: number; wait: number; horn: number; T: number; eager: number; loose: (Solid & { age: number }) | null; hurt: number[]; shock: number; theirs: { by: number; at: number; s: number } | null; pos: Place }
export interface CarBody extends Solid { traffic: number }

export class TrafficBrain {
  moving: Moving[] = []; bodies: CarBody[] = []; near: number[] = []; /** a car somebody leaned on the horn in, with how far away it is */ horns: { x: number; z: number }[] = [];
  minds: Mind[] | null = null; private scan = 0; private clock = 0;
  private wake(seconds: number) { this.minds = traffic.map((c, i) => { const p = trafficAt(c, seconds), t = tracks[c.route], r = routes[c.route], at = (((seconds + c.start) % r.time) + r.time) % r.time; let k = 0, hi = r.p.length; while (hi - k > 1) { const m = (k + hi) >> 1; if (r.t[m] <= at) k = m; else hi = m; } const f = (at - r.t[k]) / (r.t[k + 1] - r.t[k]), q = (i * 0.618) % 1; return { s: t.d[k] + (t.d[k + 1] - t.d[k]) * f, k, v: p.v, acc: 0, side: 0, want: 0, turn: 0, next: q * 0.12, wait: 0, horn: 0, T: 1.15 + q * 0.7, eager: 0.9 + ((i * 0.37) % 1) * 0.2, loose: null, hurt: [0, 0, 0, 0], shock: 0, theirs: null, pos: p }; }); }

  /** Moves every car on. `others` are the players, police and rivals; `sirens` the police cars in a chase. */
  update(x: number, z: number, seconds: number, dt: number, night: number, others: Solid[], sirens: Solid[], start = true) {
    if (!this.minds) this.wake(seconds); const minds = this.minds!; this.clock += dt; this.moving.length = 0; this.bodies.length = 0; this.horns.length = 0; if (!start) return;
    if ((this.scan -= dt) < 0) { this.scan = 0.4; this.near = []; minds.forEach((m, i) => { const p = m.loose ?? m.pos; if (Math.abs(p.x - x) < NEAR && Math.abs(p.z - z) < NEAR) this.near.push(i); else { if (m.loose || m.hurt.some((h) => h)) { m.loose = null; m.hurt = [0, 0, 0, 0]; m.side = m.want = m.turn = 0; } } }); }
    const list: CarBody[] = this.near.map((i) => { const m = minds[i]; if (m.loose) return Object.assign(m.loose, { traffic: i }); const { x, y, z, h } = m.pos; return { traffic: i, x, y, z, h: h + m.turn, vx: Math.sin(h) * m.v, vz: Math.cos(h) * m.v, w: 0, m: 1250, hit: 0 }; });
    const isNear = new Set(this.near), all: Solid[] = [...others, ...list];
    minds.forEach((m, i) => {
      const c = traffic[i], t = tracks[c.route];
      if (!isNear.has(i)) { const goal = t.v[m.k]; m.v = goal; m.s += goal * dt; if (m.s >= t.length) { m.s -= t.length; m.k = 0; } m.k = put(t, m.s, m.k, 0, m.pos); return; }
      const live = m.theirs && this.clock - m.theirs.at < 1.2; if (live && !m.loose) { const off = m.theirs!.s - m.s, gap = off - Math.round(off / t.length) * t.length; m.theirs!.s += m.v * dt; if (Math.abs(gap) > 25) m.s = m.theirs!.s; else m.s += gap * Math.min(1, dt * 3); m.s = ((m.s % t.length) + t.length) % t.length; }
      if (m.loose) { this.slide(m, t, dt); return; }
      if ((m.next -= dt) < 0) { m.next = 0.09 + (i % 5) * 0.008; if (!live) this.think(m, i, t, all, others.length, sirens, seconds); }
      m.shock = Math.max(0, m.shock - dt); m.v = Math.max(0, m.v + m.acc * dt); m.s += m.v * dt; if (m.s >= t.length) { m.s -= t.length; m.k = 0; }
      const go = clamp(m.want - m.side, -1, 1) * Math.min(1.6, m.v * 0.35) * dt; m.side += go; m.turn *= Math.exp(-m.v * dt * 0.35); m.k = put(t, m.s, m.k, m.side, m.pos); m.pos.h -= Math.atan2(go / Math.max(dt, 1e-3), Math.max(m.v, 2)) * 0.8;
    });
    for (let q = 0; q < list.length; q++) {
      const b = list[q], i = b.traffic, m = minds[i], c = traffic[i];
      if (!m.loose) { b.x = m.pos.x; b.z = m.pos.z; b.h = m.pos.h + m.turn; b.vx = Math.sin(b.h) * m.v; b.vz = Math.cos(b.h) * m.v; }
      const d = Math.max(Math.abs(b.x - x), Math.abs(b.z - z)); if (d < 90) b.y = m.pos.y = ground(b.x, b.z, m.pos.y).y; else b.y = m.pos.y;
      if (d < 200 || m.loose) this.bodies.push(b);
      this.moving.push({ x: b.x, y: b.y!, z: b.z, h: b.h, model: c.model + i % 5, color: c.color, on: Math.min(1, night * 1.5), brake: m.loose ? 0.3 : m.acc < -0.7 || m.v < 0.2 ? 1 : 0, hazard: m.loose && Math.hypot(b.vx, b.vz) < 1 ? 1 : 0, hurt: m.hurt });
    }
    // knocked cars can hit the ones around them
    for (const b of this.bodies) if (minds[b.traffic].loose) for (const o of this.bodies) if (o !== b && Math.abs(o.x - b.x) < 5 && Math.abs(o.z - b.z) < 5) collide(b, o);
  }

  private at: Place = { x: 0, y: 0, z: 0, h: 0 };
  private think(m: Mind, i: number, t: Track, all: Solid[], first: number, sirens: Solid[], seconds: number) {
    const sx = Math.sin(m.pos.h), sz = Math.cos(m.pos.h), v = m.v, see = 9 + v * 3.4; let free = t.v[m.k] * 1.12 * m.eager, gap = Infinity, lead = 0, blocker: Solid | null = null, red = false;
    // slow down early for the bends ahead
    for (let q = 4; q < see; q += 5) { let s = m.s + q, k = m.k; if (s >= t.length) { s -= t.length; k = 0; } while (k < t.p.length - 1 && t.d[k + 1] <= s) k++; free = Math.min(free, Math.sqrt((t.v[k] * 1.12 * m.eager) ** 2 + 2 * 1.8 * q)); }
    for (const o of t.stops) { let q = o.s - m.s; if (q < -3) q += t.length; if (q > see + 12) continue; const c = lamp(o.sig, o.group, seconds), left = q - BODY / 2; if (c === 2 ? left > -1.5 : c === 1 && left > 0 && (v * v) / (2 * Math.max(left, 0.5)) < 3.2) { gap = Math.max(0.05, left - 0.6 + GAP); lead = 0; red = true; } break; }
    // everything close enough to matter, in front or crossing
    const near: Solid[] = [], who: number[] = []; for (let n = 0; n < all.length; n++) { const b = all[n]; if (n >= first && (b as CarBody).traffic === i) continue; const dx = b.x - m.pos.x, dz = b.z - m.pos.z; if (dx * dx + dz * dz > (see + 14) ** 2 || dx * sx + dz * sz < -1 || Math.abs((b.y ?? 0) - m.pos.y) > 2.5) continue; near.push(b); who.push(n < first ? -1 : (b as CarBody).traffic); }
    if (near.length) {
      const reach = Math.min(see, gap + 4), p = this.at; let k = m.k;
      look: for (let q = BODY / 2 + 0.4; q < reach; q += 2) {
        let s = m.s + q; if (s >= t.length) { s -= t.length; k = 0; } k = put(t, s, k, m.side + (m.want - m.side) * Math.min(1, q / 8), p); const time = Math.min(2.4, q / Math.max(v, 4)), hx = Math.sin(p.h), hz = Math.cos(p.h);
        for (let n = 0; n < near.length; n++) {
          const b = near[n], bs = Math.sin(b.h), bc = Math.cos(b.h), same = hx * bs + hz * bc, speed = Math.hypot(b.vx, b.vz);
          // the middle, nose and tail of the other car against this point of the lane
          let hit = false; for (const e of [0, 1.7, -1.7]) { const dx = b.x + bs * e - p.x, dz = b.z + bc * e - p.z; if (Math.abs(dx * hz - dz * hx) < 1.9 && Math.abs(dx * hx + dz * hz) < 1.4) { hit = true; break; } }
          // somebody about to cross: players and police always come first, among the others the lower number does
          if (!hit && speed > 1.5 && Math.abs(same) < 0.8 && (who[n] < i) && m.wait < 9) { const dx = b.x + b.vx * time - p.x, dz = b.z + b.vz * time - p.z; hit = dx * dx + dz * dz < 9; }
          if (hit) { const g = q - BODY / 2 + 0.3; if (g < gap) { gap = Math.max(0.05, g); lead = b.vx * hx + b.vz * hz; blocker = b; red = false; } break look; }
        }
      }
    }
    // police with the siren on coming from behind: pull to the left and slow down
    let yields = false; for (const c of sirens) { const dx = c.x - m.pos.x, dz = c.z - m.pos.z, a = dx * sx + dz * sz, l = Math.abs(dx * sz - dz * sx); if (a < 6 && a > -70 && l < 9 && Math.hypot(c.vx, c.vz) > 6) yields = true; }
    const still = blocker && Math.hypot(blocker.vx, blocker.vz) < 0.7; m.wait = v < 0.7 && blocker ? m.wait + 0.11 : Math.max(0, m.wait - 0.22);
    if (yields) { m.want = -0.9; free = Math.min(free, 4); }
    else if (blocker && lead < -5) { m.want = -1.1; } // somebody on the wrong side of the road
    else if (still && m.wait > 3 && m.want < 2 && this.clear(m, t, all, i)) m.want = 3;
    else if (m.want && !(m.want > 2 && this.beside(m, all, i))) m.want = 0;
    if (m.want > 2) free = Math.min(free, 5);
    // the Intelligent Driver Model: ease up to the speed you want, keep a gap that grows with speed
    const star = GAP + Math.max(0, v * m.T + (v * (v - lead)) / (2 * Math.sqrt(1.4 * BRAKE))); m.acc = clamp(1.4 * (1 - (v / Math.max(free, 0.5)) ** 4 - (star / Math.max(gap, 0.1)) ** 2), -8.5, 1.6); if (m.shock > 0) m.acc = -6; if (v < 0.4 && gap < GAP + 0.5) { m.acc = -4; }
    m.horn -= 0.11; if (blocker && all.indexOf(blocker) < first && (m.wait > 2.2 || m.acc < -6) && m.horn < 0) { m.horn = 3 + (i % 4); this.horns.push({ x: m.pos.x, z: m.pos.z }); } void red;
  }
  /** Room to go round something: nothing solid and nobody coming in the next lane. */
  private clear(m: Mind, t: Track, all: Solid[], i: number) { const p = this.at; let k = m.k; for (let q = 1; q < 24; q += 3) { let s = m.s + q; if (s >= t.length) { s -= t.length; k = 0; } k = put(t, s, k, 3, p); if (q < 17 && touch(p.x, p.z, 1, p.y)) return false; for (const b of all) if ((b as CarBody).traffic !== i && Math.hypot(b.x - p.x, b.z - p.z) < 2.6) return false; } const hx = Math.sin(m.pos.h), hz = Math.cos(m.pos.h); return !all.some((b) => { const dx = b.x - m.pos.x, dz = b.z - m.pos.z, a = dx * hx + dz * hz; return a > 0 && a < 60 && Math.abs(dz * hx - dx * hz - 3) < 2.4 && b.vx * hx + b.vz * hz < -1; }); }
  private beside(m: Mind, all: Solid[], i: number) { const hx = Math.sin(m.pos.h), hz = Math.cos(m.pos.h); return all.some((b) => { if ((b as CarBody).traffic === i) return false; const dx = b.x - m.pos.x, dz = b.z - m.pos.z, a = dx * hx + dz * hz, l = dz * hx - dx * hz + m.side; return a > -6 && a < 11 && Math.abs(l) < 2.2 && Math.hypot(b.vx, b.vz) < 2; }); }

  /** Knocked out of the driver's hands: tyres scrub, the car turns until it stops, then drives off or waits with its lights blinking. */
  private slide(m: Mind, t: Track, dt: number) {
    const l = m.loose!; l.age += dt; const v = Math.hypot(l.vx, l.vz), s = Math.sin(l.h), c = Math.cos(l.h), along = l.vx * s + l.vz * c, side = -l.vx * c + l.vz * s, sx = l.vx - s * along, sz = l.vz - c * along;
    // sideways the tyres bite hard; forwards the driver is on the brakes
    const k1 = Math.min(1, (6.5 * dt) / Math.max(0.01, Math.abs(along))), k2 = Math.min(1, (8 * dt) / Math.max(0.01, Math.abs(side))); l.vx -= s * along * k1 + sx * k2; l.vz -= c * along * k1 + sz * k2; l.w -= Math.sign(l.w) * Math.min(Math.abs(l.w), (v > 1 ? 2.4 : 6) * dt); l.h += l.w * dt; l.x += l.vx * dt; l.z += l.vz * dt;
    for (const e of [1.45, -1.45]) { const w = touch(l.x + s * e, l.z + c * e, 0.92, l.y); if (!w) continue; l.x += w.nx * w.depth; l.z += w.nz * w.depth; const into = -(l.vx * w.nx + l.vz * w.nz); if (into > 0) { l.vx += w.nx * into * 1.15; l.vz += w.nz * into * 1.15; l.w += clamp((w.nx * c - w.nz * s) * e * into * 0.1, -2, 2); if (into > 3) this.dent(m, e > 0 ? 0 : 1, into * 0.04); } }
    if (v < 0.2 && l.age > 5 && !m.hurt.some((h) => h > 0.55)) {
      let best = Infinity, at = m.s; const p = this.at; for (let q = -20; q < 40; q += 1) { const g = (m.s + q + t.length) % t.length; put(t, g, 0, 0, p); const d = Math.hypot(p.x - l.x, p.z - l.z); if (d < best) { best = d; at = g; } }
      put(t, at, 0, 0, p); const turn = wrap(l.h - p.h); if (best < 3.6 && Math.abs(turn) < 0.75) { m.s = at; m.k = put(t, at, 0, 0, p); m.side = (l.z - p.z) * Math.sin(p.h) - (l.x - p.x) * Math.cos(p.h); m.want = 0; m.turn = turn; m.v = 0; m.acc = 0; m.loose = null; m.k = put(t, at, m.k, m.side, m.pos); }
    }
  }
  private dent(m: Mind, where: number, k: number) { m.hurt[where] = Math.min(1, m.hurt[where] + k); }
  /** Reads what the frame's crashes did to these cars. Gives back the hardest one. */
  settle() {
    let worst = 0; if (this.minds) for (const b of this.bodies) {
      const hit = b.hit ?? 0; if (!hit) continue; b.hit = 0; const m = this.minds[b.traffic]; worst = Math.max(worst, hit); if (hit > 2) this.dent(m, Math.abs(b.hz ?? 0) > 1.5 ? (b.hz! > 0 ? 0 : 1) : (b.hx ?? 0) > 0 ? 3 : 2, Math.min(0.85, (hit - 1.5) * 0.06));
      if (hit < 0.8 && !m.loose) { m.shock = 1; m.v = Math.max(0, Math.min(m.v, b.vx * Math.sin(b.h) + b.vz * Math.cos(b.h))); continue; }
      if (!m.loose) m.loose = { x: b.x, z: b.z, y: b.y, h: b.h, vx: b.vx, vz: b.vz, w: b.w, m: b.m, hit: 0, age: 0 };
    }
    return worst;
  }
  /** What this player's cars are doing, for the others in the city. */
  report(x: number, z: number, people: { x: number; z: number }[]) { const out: number[][] = [], r = (v: number, k = 10) => Math.round(v * k) / k; if (this.minds) for (const i of this.near) { const m = this.minds[i], p = m.loose ?? m.pos, d = Math.hypot(p.x - x, p.z - z); if (d > 120 || out.length > 38 || people.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < d)) continue; const l = m.loose; out.push(l ? [i, 1, r(l.x), r(l.z), r(l.h, 100), Math.round(Math.max(...m.hurt) * 9)] : [i, 0, r(m.s), r(m.v), r(m.side), 0]); } return out; }
  /** What somebody else's traffic is doing. The nearest player to a car decides. */
  hear(by: number, list: number[][], x: number, z: number, people: { x: number; z: number }[]) {
    if (!this.minds) return; for (const [i, kind, a, b, c, d] of list) {
      const m = this.minds[i]; if (!m) continue; const p = m.loose ?? m.pos, mine = Math.hypot(p.x - x, p.z - z); if (!people.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < mine)) continue;
      if (kind) { const l = m.loose ?? (m.loose = { x: a, z: b, y: p.y, h: c, vx: 0, vz: 0, w: 0, m: 1250, hit: 0, age: 0 }); l.x += (a - l.x) * 0.5; l.z += (b - l.z) * 0.5; l.h += wrap(c - l.h) * 0.5; l.vx = l.vz = l.w = 0; l.age = 0; m.hurt[0] = Math.max(m.hurt[0], d / 9); m.theirs = { by, at: this.clock, s: m.s }; }
      else { if (m.loose) m.loose = null; m.theirs = { by, at: this.clock, s: a }; m.v = b; m.acc = 0; m.want = c; }
    }
  }
}
