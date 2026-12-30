// Turns an OpenStreetMap extract of central Kuala Lumpur into shared/kl-map.js, the compact map the game loads.
// Usage: node scripts/build-map.ts <overpass-extract.json>
// Map data (c) OpenStreetMap contributors, available under the Open Database Licence.
import { readFileSync, writeFileSync } from "node:fs";

interface El { type: string; tags?: Record<string, string>; geometry?: { lat: number; lon: number }[]; members?: { role: string; geometry?: { lat: number; lon: number }[] }[] }
type P = [x: number, z: number];
const els: El[] = JSON.parse(readFileSync(process.argv[2], "utf8")).elements;
const LAT = 3.1515, LON = 101.708, KX = 111320 * Math.cos((LAT * Math.PI) / 180), KZ = 110574;
const HALF_X = 1880, HALF_Z = 1590;
const put = (g: { lat: number; lon: number }): P => [+((g.lon - LON) * KX).toFixed(1), +(-(g.lat - LAT) * KZ).toFixed(1)];
const inside = ([x, z]: P, m = 0) => Math.abs(x) < HALF_X - m && Math.abs(z) < HALF_Z - m;
let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const hash = (p: P) => { const v = Math.sin(p[0] * 12.9898 + p[1] * 78.233) * 43758.5453; return v - Math.floor(v); };

// ---------- roads ----------
const CLASS: Record<string, number> = { motorway: 0, trunk: 0, primary: 1, secondary: 2, tertiary: 3, unclassified: 4, residential: 4, living_street: 4, service: 5 };
const LANES = [3, 3, 2, 2, 1.6, 1.4];
interface Road { n: number; c: number; w: number; o: boolean; b: number; p: P[]; y: number[]; link: boolean }
const names: string[] = [""], roads: Road[] = [];
for (const e of els) {
  const t = e.tags, raw = t?.highway;
  if (!t || !raw || !e.geometry) continue;
  const link = raw.endsWith("_link"), c = CLASS[raw.replace("_link", "")];
  if (c === undefined || t.tunnel || t.covered === "yes" || t.indoor || +(t.layer ?? 0) < 0 || t.area === "yes") continue;
  if (c === 5 && (t.service === "parking_aisle" || t.service === "drive-through" || t.access === "private" || t.access === "no")) continue;
  const o = t.oneway === "yes" || t.junction === "roundabout", lanes = Math.min(6, +(t.lanes ?? 0) || (link ? 1.4 : o || c > 2 ? LANES[c] : LANES[c] * 2));
  const w = c === 5 ? 5 : +(Math.max(lanes, 1.4) * 3.4 + (c < 3 ? 1.2 : 0.8)).toFixed(1);
  let i = names.indexOf(t.name ?? ""); if (i < 0) i = names.push(t.name) - 1;
  // cut at the edge of the map
  let run: P[] = [];
  const flush = () => { if (run.length > 1) roads.push({ n: i, c, w, o, b: t.bridge ? Math.max(1, +(t.layer ?? 1) || 1) : 0, p: run, y: [], link }); run = []; };
  for (const p of e.geometry.map(put)) { if (inside(p, 14)) { if (!run.length || Math.hypot(p[0] - run.at(-1)![0], p[1] - run.at(-1)![1]) > 0.4) run.push(p); } else flush(); }
  flush();
}
// long stretches get extra points so bridges can curve up smoothly
for (const r of roads) if (r.b) { const q: P[] = [r.p[0]]; for (let k = 1; k < r.p.length; k++) { const a = r.p[k - 1], b = r.p[k], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 12); for (let j = 1; j <= n; j++) q.push([+(a[0] + ((b[0] - a[0]) * j) / n).toFixed(1), +(a[1] + ((b[1] - a[1]) * j) / n).toFixed(1)]); } r.p = q; }

// heights: a bridge climbs from wherever it meets the ground, at no more than 8%
const key = (p: P) => `${p[0]},${p[1]}`, touching = new Map<string, Road[]>();
for (const r of roads) for (const p of r.p) { const k = key(p); let l = touching.get(k); if (!l) touching.set(k, (l = [])); if (!l.includes(r)) l.push(r); }
const height = new Map<string, number>(), next = new Map<string, [string, number][]>();
for (const r of roads) if (r.b) for (let k = 0; k < r.p.length; k++) {
  const a = key(r.p[k]), low = touching.get(a)!.some((q) => !q.b);
  height.set(a, low ? 0 : Math.min(height.get(a) ?? 99, 6.6 * Math.min(2, r.b)));
  if (k) { const b = key(r.p[k - 1]), d = Math.hypot(r.p[k][0] - r.p[k - 1][0], r.p[k][1] - r.p[k - 1][1]); for (const [u, v] of [[a, b], [b, a]]) { let l = next.get(u); if (!l) next.set(u, (l = [])); l.push([v, d]); } }
}
const queue = [...height.keys()];
while (queue.length) { const a = queue.pop()!; for (const [b, d] of next.get(a) ?? []) if (height.get(b)! > height.get(a)! + d * 0.08 + 1e-6) { height.set(b, height.get(a)! + d * 0.08); queue.push(b); } }
for (const r of roads) { const y = r.p.map((p) => (r.b ? height.get(key(p))! : 0)); r.y = y.map((v, k) => +((y[Math.max(0, k - 1)] + 2 * v + y[Math.min(y.length - 1, k + 1)]) / 4 * (v === 0 ? 0 : 1)).toFixed(2)); }
// where separate roads share a point, make them agree
const agreed = new Map<string, number>(); for (const r of roads) r.p.forEach((p, k) => { const q = key(p); agreed.set(q, Math.min(agreed.get(q) ?? 99, r.y[k])); });
for (const r of roads) r.y = r.p.map((p) => agreed.get(key(p))!);

// ---------- which places a car can drive between ----------
interface Edge { to: string; d: number; r: Road; k: number; dir: 1 | -1 }
const graph = new Map<string, Edge[]>();
for (const r of roads) if (r.c < 5) for (let k = 1; k < r.p.length; k++) {
  const a = key(r.p[k - 1]), b = key(r.p[k]), d = Math.hypot(r.p[k][0] - r.p[k - 1][0], r.p[k][1] - r.p[k - 1][1]);
  const add = (u: string, e: Edge) => { let l = graph.get(u); if (!l) graph.set(u, (l = [])); l.push(e); };
  add(a, { to: b, d, r, k, dir: 1 }); if (!r.o) add(b, { to: a, d, r, k, dir: -1 });
}
const at = (k: string) => k.split(",").map(Number) as P;
const sharp = (a: Edge | null, from: string, e: Edge, prev: string | null) => { if (!a || !prev) return false; const p = at(prev), q = at(from), s = at(e.to), u = [q[0] - p[0], q[1] - p[1]], v = [s[0] - q[0], s[1] - q[1]]; return u[0] * v[0] + u[1] * v[1] < -0.35 * Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]); };
/** A random drive that finds its way back to where it began. */
function loop(start: string) {
  const path: { from: string; e: Edge }[] = []; let u = start, d = 0, last: Edge | null = null, prev: string | null = null;
  while (d < 700) {
    const all = (graph.get(u) ?? []).filter((e) => e.to !== prev && !sharp(last, u, e, prev));
    if (!all.length) return null;
    // mostly carry on along the same road
    const same = all.filter((e) => e.r.n === last?.r.n), e: Edge = same.length && rnd() < 0.7 ? same[0] : all[Math.floor(rnd() * all.length)];
    path.push({ from: u, e }); d += e.d; prev = u; u = e.to; last = e;
  }
  const best = new Map([[u, 0]]), via = new Map<string, { from: string; e: Edge }>(), open: [number, string][] = [[0, u]];
  while (open.length) {
    let m = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[m][0]) m = i;
    const [g, v] = open.splice(m, 1)[0];
    if (v === start) break;
    if (g > best.get(v)! || g > 2600) continue;
    const p = v === u ? prev : via.get(v)!.from;
    for (const e of graph.get(v) ?? []) { if (e.to === p) continue; const n = g + e.d; if (n < (best.get(e.to) ?? Infinity)) { best.set(e.to, n); via.set(e.to, { from: v, e }); open.push([n, e.to]); } }
  }
  if (!via.has(start)) return null;
  const back = []; for (let v = start; v !== u;) { const s = via.get(v)!; back.unshift(s); v = s.from; if (back.length > 800) return null; }
  return [...path, ...back];
}
/** Follows the loop in the left-hand lane, as in Malaysia, as [x, z, y] points. */
function lane(steps: { from: string; e: Edge }[], pick: number) {
  const out: number[][] = [];
  for (const [i, s] of steps.entries()) {
    const nextStep = steps[(i + 1) % steps.length], a = at(s.from), b = at(s.e.to), c = at(nextStep.e.to), l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const off = (e: Edge) => { const lanes = Math.max(1, Math.floor((e.r.w - 0.6) / 3.3)); return e.r.o ? (Math.min(lanes - 1, Math.floor(pick * lanes)) - (lanes - 1) / 2) * 3.4 : -e.r.w / 4; };
    let tx = (b[0] - a[0]) / l1 + (c[0] - b[0]) / l2, tz = (b[1] - a[1]) / l1 + (c[1] - b[1]) / l2; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    const o = (off(s.e) + off(nextStep.e)) / 2;
    out.push([b[0] - tz * o, b[1] + tx * o, agreed.get(s.e.to)!]);
  }
  // round the corners off, twice
  let q = out;
  for (let n = 0; n < 2; n++) q = q.flatMap((p, i) => { const r = q[(i + 1) % q.length]; return Math.hypot(r[0] - p[0], r[1] - p[1]) < 2 ? [p.map((v, k) => (v + r[k]) / 2)] : [p.map((v, k) => v * 0.75 + r[k] * 0.25), p.map((v, k) => v * 0.25 + r[k] * 0.75)]; });
  return q.filter((p, i) => { const r = q[(i + 1) % q.length]; return Math.hypot(r[0] - p[0], r[1] - p[1]) > 0.3; }).map((p) => p.map((v) => +v.toFixed(1)));
}
const starts = [...graph.keys()].filter((k) => graph.get(k)!.some((e) => e.r.c < 4)), routes: number[][] = [];
for (let n = 0; n < 2000 && routes.length < 170; n++) { const steps = loop(starts[Math.floor(rnd() * starts.length)]); if (steps) routes.push(lane(steps, rnd()).flat()); }

// ---------- areas ----------
const rings = (e: El): P[][] => {
  if (e.type === "way") return e.geometry ? [e.geometry.map(put)] : [];
  // a relation's outline can come in pieces: join them end to end
  const bits = (e.members ?? []).filter((m) => m.role === "outer" && m.geometry).map((m) => m.geometry!.map(put)), out: P[][] = [];
  while (bits.length) { let ring = bits.pop()!; for (let k = 0; k < bits.length; k++) { const b = bits[k], end = key(ring.at(-1)!); if (key(b[0]) === end || key(b.at(-1)!) === end) { ring = [...ring, ...(key(b[0]) === end ? b : [...b].reverse()).slice(1)]; bits.splice(k, 1); k = -1; } } out.push(ring); }
  return out;
};
const area = (p: P[]) => p.reduce((a, q, i) => { const n = p[(i + 1) % p.length]; return a + q[0] * n[1] - n[0] * q[1]; }, 0) / 2;
const centre = (p: P[]): P => [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length];
const within = ([x, z]: P, poly: P[]) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [d, e] = poly[j]; if (b > z !== e > z && x < ((d - a) * (z - b)) / (e - b) + a) c = !c; } return c; };
function tidy(p: P[]) {
  if (p.length > 1 && key(p[0]) === key(p.at(-1)!)) p = p.slice(0, -1);
  p = p.filter((q, i) => Math.hypot(q[0] - p[(i + 1) % p.length][0], q[1] - p[(i + 1) % p.length][1]) > 0.25);
  p = p.filter((q, i) => { const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length]; return Math.abs((q[0] - a[0]) * (b[1] - a[1]) - (q[1] - a[1]) * (b[0] - a[0])) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1) > 0.12; });
  return area(p) < 0 ? p.reverse() : p;
}
const areas: { k: string; p: P[] }[] = [];
for (const e of els) {
  const t = e.tags ?? {}; if (t.building || t["building:part"] || t.highway || t.railway) continue;
  const k = t.natural === "water" ? "water" : t.landuse === "forest" ? "forest" : t.leisure === "park" || t.leisure === "garden" || t.landuse === "grass" || t.leisure === "pitch" ? "grass" : "";
  if (k) for (const r of rings(e)) { const p = tidy(r); if (p.length > 2 && p.every((q) => inside(q, -300)) && Math.abs(area(p)) > 30) areas.push({ k, p }); }
}

// ---------- buildings ----------
/** Styles: 0 glass tower, 1 stone, 2 flats with balconies, 3 shophouses, 4 plain concrete, 5 steel (Petronas) */
interface B { p: P[]; h: number; y: number; s: number; solid: boolean }
const num = (v?: string) => { const n = parseFloat(v ?? ""); return Number.isFinite(n) ? n : 0; };
const parts: { p: P[]; t: Record<string, string> }[] = [], whole: { p: P[]; t: Record<string, string> }[] = [];
for (const e of els) { const t = e.tags; if (!t || !(t.building || t["building:part"]) || t.building === "roof" || t.location === "underground" || num(t.layer) < 0) continue; for (const r of rings(e)) { const p = tidy(r); if (p.length > 2 && p.every((q) => inside(q, 4)) && area(p) > 12) (t["building:part"] ? parts : whole).push({ p, t }); } }
const detailed = new Set<unknown>(), PETRONAS: P = put({ lat: 3.1579, lon: 101.7118 });
for (const w of whole) { let covered = 0; for (const q of parts) if (within(centre(q.p), w.p) && num(q.t["min_height"]) < 1 && num(q.t["building:min_level"]) < 1) covered += area(q.p); if (covered > area(w.p) * 0.4) detailed.add(w); }
const buildings: B[] = [];
for (const [list, part] of [[whole, false], [parts, true]] as const) for (const w of list) {
  if (detailed.has(w)) continue;
  const { p, t } = w, a = area(p), c = centre(p), r = hash(c), type = t.building ?? "", levels = num(t["building:levels"]);
  let h = num(t.height) || levels * 3.5, y = num(t.min_height) || num(t["building:min_level"]) * 3.5;
  if (!h) {
    if (part) continue;
    h = /apartments|office|hotel|commercial/.test(type) && a > 500 ? 28 + r * 70 : a < 260 ? 7 + Math.floor(r * 3) * 3.5 : a < 1200 ? 10 + r * r * 34 : 12 + r * r * 40;
  }
  if (h - y < 1.5) continue;
  const near = Math.hypot(c[0] - PETRONAS[0], c[1] - PETRONAS[1]) < 95 && h > 90;
  const s = near ? 5 : /apartments|residential/.test(type) && h > 18 ? 2 : h > 60 ? (r < 0.68 ? 0 : 1) : h > 22 ? (r < 0.3 ? 0 : r < 0.6 ? 1 : r < 0.8 ? 2 : 4) : a < 420 ? 3 : r < 0.5 ? 1 : 4;
  buildings.push({ p, h: +h.toFixed(1), y: +y.toFixed(1), s, solid: y < 4.5 });
}
// a street that runs through or under a building stays open: lift that building clear of it
const CELL = 60, grid = new Map<string, B[]>();
for (const b of buildings) { const xs = b.p.map((q) => q[0]), zs = b.p.map((q) => q[1]); for (let i = Math.floor((Math.min(...xs) - 6) / CELL); i <= Math.floor((Math.max(...xs) + 6) / CELL); i++) for (let j = Math.floor((Math.min(...zs) - 6) / CELL); j <= Math.floor((Math.max(...zs) + 6) / CELL); j++) { const k = `${i},${j}`; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(b); } }
const edge = ([x, z]: P, p: P[]) => { let m = Infinity; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], dx = b[0] - a[0], dz = b[1] - a[1], f = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz))); m = Math.min(m, Math.hypot(x - a[0] - dx * f, z - a[1] - dz * f)); } return m; };
let lifted = 0;
const service: Road[] = [];
for (const r of roads) {
  let blocked = false;
  for (let k = 1; k < r.p.length; k++) { const a = r.p[k - 1], b = r.p[k], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3); for (let j = 0; j <= n; j++) {
    const q: P = [a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n], y = r.y[k - 1] + ((r.y[k] - r.y[k - 1]) * j) / n;
    for (const b of grid.get(`${Math.floor(q[0] / CELL)},${Math.floor(q[1] / CELL)}`) ?? []) if (b.solid && y < 3 && (within(q, b.p) || edge(q, b.p) < 1.7)) { if (r.c === 5) blocked = true; else { b.solid = false; b.y = Math.max(b.y, 6); b.h = Math.max(b.h, 10); lifted++; } }
  } }
  if (blocked) service.push(r);
}
const open = roads.filter((r) => !service.includes(r));

const flat = (p: P[]) => p.flat();
const data = JSON.stringify({
  credit: "Map data (c) OpenStreetMap contributors, ODbL", half: [HALF_X, HALF_Z], names,
  roads: open.map((r) => ({ n: r.n, c: r.c, w: r.w, o: r.o ? 1 : 0, l: r.link ? 1 : 0, p: flat(r.p), ...(r.y.some((v) => v > 0) ? { y: r.y } : {}) })),
  areas: areas.map((a) => ({ k: a.k, p: flat(a.p) })), buildings: buildings.map((b) => ({ p: flat(b.p), h: b.h, y: b.y, s: b.s, ...(b.solid ? {} : { o: 1 }) })), routes,
});
writeFileSync(new URL("../shared/kl-map.js", import.meta.url), `// Made by scripts/build-map.ts. Map data (c) OpenStreetMap contributors, ODbL.\nexport default JSON.parse(${JSON.stringify(data)});\n`);
const km = (f: (r: Road) => boolean) => (open.filter(f).reduce((a, r) => a + r.p.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - r.p[i][0], p[1] - r.p[i][1]), 0), 0) / 1000).toFixed(1);
console.log({ roads: open.length, streetKm: km((r) => r.c < 5), serviceKm: km((r) => r.c === 5), flyoverKm: km((r) => Math.max(...r.y) > 2), buildings: buildings.length, over100m: buildings.filter((b) => b.h > 100).length, petronasParts: buildings.filter((b) => b.s === 5).length, lifted, areas: areas.length, routes: routes.length });
for (const [n, lat, lon] of [["KL Tower", 3.1528, 101.7038], ["Merdeka 118", 3.1416, 101.7005], ["Exchange 106", 3.1420, 101.7187], ["Petronas 1", 3.1579, 101.7112], ["Petronas 2", 3.1579, 101.7123]] as const) { const q = put({ lat, lon }); console.log(n, q, buildings.filter((b) => { const c = centre(b.p); return Math.hypot(c[0] - q[0], c[1] - q[1]) < 60; }).map((b) => `${b.y}-${b.h}m a${Math.round(area(b.p))} @${centre(b.p).map(Math.round)}`).slice(0, 16).join(" | ")); }
