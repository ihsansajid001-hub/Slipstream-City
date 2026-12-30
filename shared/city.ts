// Central Kuala Lumpur: where the roads are, what is solid, and what stands beside the streets.
// Shared by the browser and the server. x runs east, z runs south, y is height, all in metres.
import map from "./kl-map.js";

export type P = [x: number, z: number];
export interface Road { id: number; name: string; c: number; w: number; oneway: boolean; link: boolean; p: P[]; y: number[]; at: number[]; length: number }
export interface Building { p: P[]; h: number; y: number; style: number; solid: boolean; seed: number }
export interface Area { kind: "water" | "forest" | "grass"; p: P[] }

const pairs = (f: number[]) => { const o: P[] = []; for (let i = 0; i < f.length; i += 2) o.push([f[i], f[i + 1]]); return o; };
const hash = (a: number, b: number) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
export const [HALF_X, HALF_Z] = map.half;
export const CREDIT = "Map data \u00a9 OpenStreetMap contributors";

export const roads: Road[] = map.roads.map((r, id) => {
  const p = pairs(r.p), at = [0];
  for (let i = 1; i < p.length; i++) at.push(at[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  return { id, name: map.names[r.n], c: r.c, w: r.w, oneway: !!r.o, link: !!r.l, p, y: r.y ?? p.map(() => 0), at, length: at.at(-1)! };
});
export const areas: Area[] = map.areas.map((a) => ({ kind: a.k, p: pairs(a.p) }));
export const buildings: Building[] = map.buildings.map((b) => { const p = pairs(b.p); return { p, h: b.h, y: b.y, style: b.s, solid: !b.o, seed: hash(p[0][0], p[0][1]) }; });

// ---------- a grid for quick lookups ----------
const CELL = 40, COLS = Math.ceil((HALF_X * 2 + 200) / CELL), ROWS = Math.ceil((HALF_Z * 2 + 200) / CELL);
const col = (x: number) => Math.max(0, Math.min(COLS - 1, Math.floor((x + HALF_X + 100) / CELL))), row = (z: number) => Math.max(0, Math.min(ROWS - 1, Math.floor((z + HALF_Z + 100) / CELL)));
interface Seg { r: Road; k: number }
interface Solid { p: P[]; x0: number; x1: number; z0: number; z1: number; kind: "wall" | "water" | "car" }
const segs: Seg[][] = Array.from({ length: COLS * ROWS }, () => []), solids: Solid[][] = Array.from({ length: COLS * ROWS }, () => []), posts: [number, number, number][][] = Array.from({ length: COLS * ROWS }, () => []);
function spread<T>(grid: T[][], v: T, x0: number, x1: number, z0: number, z1: number, m: number) { for (let i = col(x0 - m); i <= col(x1 + m); i++) for (let j = row(z0 - m); j <= row(z1 + m); j++) grid[i * ROWS + j].push(v); }
function solid(p: P[], kind: Solid["kind"]) {
  const s: Solid = { p, kind, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const [x, z] of p) { s.x0 = Math.min(s.x0, x); s.x1 = Math.max(s.x1, x); s.z0 = Math.min(s.z0, z); s.z1 = Math.max(s.z1, z); }
  spread(solids, s, s.x0, s.x1, s.z0, s.z1, 3);
}
for (const r of roads) for (let k = 0; k + 1 < r.p.length; k++) { const [a, b] = [r.p[k], r.p[k + 1]]; spread(segs, { r, k }, Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1]), r.w / 2 + 4); }
for (const b of buildings) if (b.solid) solid(b.p, "wall");
for (const a of areas) if (a.kind === "water") solid(a.p, "water");

export function inside(x: number, z: number, p: P[]) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[i], b = p[j]; if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c; }
  return c;
}

export interface OnRoad { r: Road; k: number; f: number; s: number; dist: number; lat: number; y: number; px: number; pz: number; tx: number; tz: number }
/** Every road segment near a point, with how far it is and how high the road is there. */
export function near(x: number, z: number): OnRoad[] {
  const out: OnRoad[] = [];
  for (const { r, k } of segs[col(x) * ROWS + row(z)]) {
    const a = r.p[k], b = r.p[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz, l = Math.sqrt(l2), f = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
    const px = a[0] + dx * f, pz = a[1] + dz * f, dist = Math.hypot(x - px, z - pz);
    if (dist > r.w / 2 + 4) continue;
    out.push({ r, k, f, s: r.at[k] + l * f, dist, lat: ((x - px) * -dz + (z - pz) * dx) / l, y: r.y[k] + (r.y[k + 1] - r.y[k]) * f, px, pz, tx: dx / l, tz: dz / l });
  }
  return out;
}
/** The road under a car at height y, preferring bigger roads, or null beside the road. */
export function roadAt(x: number, z: number, y = 0): OnRoad | null {
  let best: OnRoad | null = null;
  for (const o of near(x, z)) if (o.dist < o.r.w / 2 + 0.3 && Math.abs(o.y - y) < 1.7 && (!best || o.r.c < best.r.c || (o.r.c === best.r.c && o.dist < best.dist))) best = o;
  return best;
}
export function ground(x: number, z: number, y = 0) {
  let top = -1, on = false;
  for (const o of near(x, z)) if (o.dist < o.r.w / 2 + 0.6 && Math.abs(o.y - y) < 1.7) { on = true; top = Math.max(top, o.y); }
  if (on) return { y: top, grip: 1 };
  for (const a of areas) if (a.kind !== "water" && x > boxOf(a)[0] && x < boxOf(a)[1] && z > boxOf(a)[2] && z < boxOf(a)[3] && inside(x, z, a.p)) return { y: 0, grip: 0.62 };
  return { y: 0, grip: 0.92 };
}
const boxes = new WeakMap<Area, number[]>();
const boxOf = (a: Area) => { let b = boxes.get(a); if (!b) { const xs = a.p.map((q) => q[0]), zs = a.p.map((q) => q[1]); boxes.set(a, (b = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)])); } return b; };

export interface Hit { nx: number; nz: number; depth: number }
/** Deepest overlap between a circle at height y and anything solid. */
export function touch(x: number, z: number, radius: number, y = 0): Hit | null {
  let best: Hit | null = null;
  const keep = (nx: number, nz: number, depth: number) => { if (depth > (best?.depth ?? 0)) best = { nx, nz, depth }; };
  if (Math.abs(x) > HALF_X - 8 - radius) keep(-Math.sign(x), 0, Math.abs(x) - HALF_X + 8 + radius);
  if (Math.abs(z) > HALF_Z - 8 - radius) keep(0, -Math.sign(z), Math.abs(z) - HALF_Z + 8 + radius);
  const roadsHere = near(x, z), low = roadsHere.some((o) => o.y < 0.9 && o.dist < o.r.w / 2 + 0.5);
  if (y > 0.9) {
    // up on a flyover: stay between its walls
    let out = Infinity, close: OnRoad | null = null;
    for (const o of roadsHere) if (Math.abs(o.y - y) < 1.7) { const d = o.dist - (o.r.w / 2 - radius); if (d < out) { out = d; close = o; } }
    if (close && out > 0) { const d = close.dist || 1; keep((close.px - x) / d, (close.pz - z) / d, Math.min(out, 3)); }
    if (y > 4) return best;
  } else if (!low) {
    // the solid side of a ramp, seen from the ground
    for (const o of roadsHere) if (o.y > 0.9 && o.y < 3.6 && o.dist < o.r.w / 2 + radius) { const d = o.dist || 1; keep((x - o.px) / d, (z - o.pz) / d, o.r.w / 2 + radius - o.dist); }
  }
  const c = col(x) * ROWS + row(z);
  for (const s of solids[c]) {
    if (x < s.x0 - radius || x > s.x1 + radius || z < s.z0 - radius || z > s.z1 + radius || (s.kind === "water" && low)) continue;
    let d2 = Infinity, px = 0, pz = 0;
    for (let i = 0; i < s.p.length; i++) {
      const a = s.p[i], b = s.p[(i + 1) % s.p.length], dx = b[0] - a[0], dz = b[1] - a[1], f = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
      const ex = a[0] + dx * f, ez = a[1] + dz * f, q = (x - ex) ** 2 + (z - ez) ** 2;
      if (q < d2) { d2 = q; px = ex; pz = ez; }
    }
    const d = Math.sqrt(d2), into = inside(x, z, s.p);
    if (into) keep((px - x) / (d || 1), (pz - z) / (d || 1), d + radius); else if (d < radius) keep((x - px) / (d || 1), (z - pz) / (d || 1), radius - d);
  }
  if (y < 2) for (const [px, pz, pr] of posts[c]) { const d = Math.hypot(x - px, z - pz); if (d < radius + pr) keep((x - px) / (d || 1), (z - pz) / (d || 1), radius + pr - d); }
  return best;
}

// ---------- what stands beside the streets ----------
export type PropKind = "tree" | "palm" | "lamp";
/** a is the heading, s the size. A lamp's arm points along its heading. */
export interface Prop { kind: PropKind; x: number; z: number; y: number; a: number; s: number }
export interface Parked { x: number; z: number; a: number; model: number; color: number }
export const props: Prop[] = [], parked: Parked[] = [];
export const LAMP_GAP = 34;
let seed = 77; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const free = (x: number, z: number, m: number) => Math.abs(x) < HALF_X - 12 && Math.abs(z) < HALF_Z - 12 && !near(x, z).some((o) => o.y < 5 && o.dist < o.r.w / 2 + m) && !touch(x, z, m);
const along = (r: Road, s: number, lat: number) => { let k = 0; while (k + 2 < r.p.length && r.at[k + 1] < s) k++; const a = r.p[k], b = r.p[k + 1], l = r.at[k + 1] - r.at[k], f = (s - r.at[k]) / l, tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l; return { x: a[0] + (b[0] - a[0]) * f - tz * lat, z: a[1] + (b[1] - a[1]) * f + tx * lat, y: r.y[k] + (r.y[k + 1] - r.y[k]) * f, h: Math.atan2(tx, tz), tx, tz }; };
export const pointOn = along;

for (const r of roads) {
  if (r.c > 4) continue;
  for (let s = LAMP_GAP / 2, i = 0; s < r.length; s += LAMP_GAP, i++) {
    const side = r.oneway ? -1 : i % 2 ? 1 : -1, q = along(r, s, side * (r.w / 2 + (r.w > 6 ? 0.7 : 0.5)));
    // flyovers carry their lights on the wall
    if (q.y > 0.9 ? !near(q.x, q.z).some((o) => o.r !== r && Math.abs(o.y - q.y) < 2 && o.dist < o.r.w / 2) : free(q.x, q.z, 0.3)) props.push({ kind: "lamp", x: q.x, z: q.z, y: q.y, a: q.h + (side < 0 ? -Math.PI / 2 : Math.PI / 2), s: 1 });
  }
  if (Math.max(...r.y) > 0.5) continue;
  for (const side of r.oneway ? [-1] : [-1, 1]) for (let s = 6; s < r.length - 5; s += 11) {
    if (rnd() < 0.42) { const q = along(r, s, side * (r.w / 2 + 2.3)); if (free(q.x, q.z, 1.1)) props.push({ kind: r.c < 3 && r.id % 3 === 0 ? "palm" : "tree", x: q.x, z: q.z, y: 0, a: rnd() * 6, s: 0.6 + rnd() * 0.6 }); }
    if (r.c >= 3 && rnd() < 0.2) {
      const q = along(r, s + 5, side * (r.w / 2 + 1.2)), a = q.h + (side > 0 ? Math.PI : 0);
      if ([-2.2, 0, 2.2].every((d) => !near(q.x + q.tx * d, q.z + q.tz * d).some((o) => o.r !== r && o.dist < o.r.w / 2 + 1.6) && !touch(q.x + q.tx * d, q.z + q.tz * d, 1.1))) {
        parked.push({ x: q.x, z: q.z, a, model: Math.floor(rnd() * 3), color: Math.floor(rnd() * 8) });
        solid([[-0.92, -2.2], [0.92, -2.2], [0.92, 2.2], [-0.92, 2.2]].map(([i, j]): P => [q.x - q.tz * i + q.tx * j, q.z + q.tx * i + q.tz * j]), "car");
      }
    }
  }
}
for (const a of areas) {
  if (a.kind === "water") continue;
  const [x0, x1, z0, z1] = boxOf(a), n = Math.min(900, Math.round(((x1 - x0) * (z1 - z0)) / (a.kind === "forest" ? 70 : 210)));
  for (let i = 0; i < n; i++) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0); if (inside(x, z, a.p) && free(x, z, 1.4)) props.push({ kind: a.kind === "grass" && rnd() < 0.15 ? "palm" : "tree", x, z, y: 0, a: rnd() * 6, s: (a.kind === "forest" ? 1.1 : 0.75) + rnd() * 0.7 }); }
}
for (const p of props) if (p.kind !== "lamp") posts[col(p.x) * ROWS + row(p.z)].push([p.x, p.z, 0.22]);

// ---------- special places ----------
/** Drive-through repair shops: open garages over quiet streets, spread round the city. */
export const repairs: { x: number; z: number; h: number; w: number; name: string }[] = [];
for (const r of [...roads].sort((a, b) => hash(a.id, 3) - hash(b.id, 3))) {
  if (repairs.length === 7) break;
  if ((r.c !== 3 && r.c !== 4) || Math.max(...r.y) > 0) continue;
  const k = r.at.findIndex((v, i) => i + 1 < r.at.length && r.at[i + 1] - v > 42);
  if (k < 0) continue;
  const q = along(r, (r.at[k] + r.at[k + 1]) / 2, 0), w = r.w + 1.4;
  if (repairs.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 750)) continue;
  if ([-1, 1].every((e) => [-7, 0, 7].every((d) => { const x = q.x + q.tx * d - q.tz * e * (w / 2 + 0.4), z = q.z + q.tz * d + q.tx * e * (w / 2 + 0.4); return !near(x, z).some((o) => o.r !== r && o.dist < o.r.w / 2 + 0.5) && !touch(x, z, 0.6); }))) {
    repairs.push({ x: q.x, z: q.z, h: q.h, w, name: r.name });
    for (const e of [-1, 1]) solid([[-0.25, -6.5], [0.25, -6.5], [0.25, 6.5], [-0.25, 6.5]].map(([i, j]): P => [q.x - q.tz * (e * w / 2 + i) + q.tx * j, q.z + q.tx * (e * w / 2 + i) + q.tz * j]), "wall");
  }
}
/** The repair shop a car is driving through, or -1. */
export const repairAt = (x: number, z: number) => repairs.findIndex((r) => { const dx = x - r.x, dz = z - r.z; return Math.abs(dx * Math.sin(r.h) + dz * Math.cos(r.h)) < 6 && Math.abs(dx * Math.cos(r.h) - dz * Math.sin(r.h)) < r.w / 2; });

const home = roads.filter((r) => r.name === "Jalan Ampang" && r.c < 4 && r.w > 9 && Math.max(...r.y) === 0 && r.length > 70).sort((a, b) => Math.hypot(a.p[0][0] - 380, a.p[0][1] + 880) - Math.hypot(b.p[0][0] - 380, b.p[0][1] + 880))[0];
/** Starting places on Jalan Ampang, near the Petronas Towers. */
export function spawn(slot: number) { const n = slot % 8, q = along(home, home.length * 0.5 + 30 - n * 7, n % 2 ? -1.8 : 1.8); return { x: q.x, z: q.z, h: q.h }; }

// ---------- traffic ----------
/** Cars follow loops through the streets. Where each one is depends only on the clock, so everyone sees the same traffic. */
interface Route { p: number[][]; t: number[]; time: number }
export const routes: Route[] = map.routes.map((f) => {
  const p: number[][] = []; for (let i = 0; i < f.length; i += 3) p.push([f[i], f[i + 1], f[i + 2]]);
  const n = p.length, len = p.map((a, i) => Math.hypot(p[(i + 1) % n][0] - a[0], p[(i + 1) % n][1] - a[1]));
  // slower where the road bends, easing in and out
  const v = p.map((b, i) => { const a = p[(i + n - 1) % n], c = p[(i + 1) % n], h = Math.atan2(c[0] - b[0], c[1] - b[1]) - Math.atan2(b[0] - a[0], b[1] - a[1]), bend = Math.abs(Math.atan2(Math.sin(h), Math.cos(h))) / ((len[i] + len[(i + n - 1) % n]) / 2); return Math.max(3.5, Math.min(13.5, Math.sqrt(3.2 / Math.max(bend, 1e-3)))); });
  for (let pass = 0; pass < 2; pass++) for (let i = 2 * n - 1; i >= 0; i--) { const a = i % n, b = (i + 1) % n; v[a] = Math.min(v[a], Math.sqrt(v[b] ** 2 + 5 * len[a])); }
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 2 * n; i++) { const a = i % n, b = (i + 1) % n; v[b] = Math.min(v[b], Math.sqrt(v[a] ** 2 + 4 * len[a])); }
  const t = [0]; for (let i = 0; i < n; i++) t.push(t[i] + (2 * len[i]) / (v[i] + v[(i + 1) % n]));
  return { p, t, time: t[n] };
});
export interface Traffic { route: number; start: number; model: number; color: number }
export const traffic: Traffic[] = routes.flatMap((r, route) => { const n = Math.max(1, Math.round(r.time / 62)), first = rnd(); return Array.from({ length: n }, (_, k) => ({ route, start: (first + k / n) * r.time, model: Math.floor(rnd() * 3), color: Math.floor(rnd() * 8) })); });
export function trafficAt(c: Traffic, seconds: number) {
  const { p, t, time } = routes[c.route], at = (((seconds + c.start) % time) + time) % time;
  let lo = 0, hi = p.length; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= at) lo = m; else hi = m; }
  const n = p.length, a = p[lo], b = p[(lo + 1) % n], c2 = p[(lo + 2) % n], f = (at - t[lo]) / (t[lo + 1] - t[lo]), len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const h0 = Math.atan2(b[0] - a[0], b[1] - a[1]), h1 = Math.atan2(c2[0] - b[0], c2[1] - b[1]);
  return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, y: a[2] + (b[2] - a[2]) * f, h: h0 + Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0)) * f, v: len / (t[lo + 1] - t[lo]) };
}
