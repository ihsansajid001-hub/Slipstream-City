// Traffic lights at the big crossings. What each one shows depends only on the clock, so everyone sees the same.
import { near, touch } from "../../shared/city.ts";
import { nodes } from "../../shared/nav.ts";

export interface Pole { x: number; z: number; /** the way the traffic it is for drives */ h: number; group: 0 | 1 }
export interface Signal { x: number; z: number; /** from the middle to the stop line */ r: number; core: number; base: number; offset: number; poles: Pole[] }
const GREEN = 15, AMBER = 3, CLEAR = 2, HALF = GREEN + AMBER + CLEAR;
export const signals: Signal[] = [];
const main = (n: number) => nodes[n].y < 0.4 && nodes[n].c >= 1 && nodes[n].c <= 3;
{
  const cross = nodes.map((_, i) => i).filter((i) => main(i) && nodes[i].e.length > 2 && nodes[i].e.filter((e) => main(e.to)).length > 2), used = new Set<number>(), cell = new Map<string, number[]>(), key = (x: number, z: number) => `${Math.floor(x / 40)},${Math.floor(z / 40)}`;
  for (const i of cross) { const k = key(nodes[i].x, nodes[i].z); let l = cell.get(k); if (!l) cell.set(k, (l = [])); l.push(i); }
  for (const first of cross) {
    if (used.has(first)) continue; const group = [first]; used.add(first); const seed = nodes[first];
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const i of cell.get(key(seed.x + a * 40, seed.z + b * 40)) ?? []) if (!used.has(i) && Math.hypot(nodes[i].x - seed.x, nodes[i].z - seed.z) < 30) { used.add(i); group.push(i); }
    const x = group.reduce((s, i) => s + nodes[i].x, 0) / group.length, z = group.reduce((s, i) => s + nodes[i].z, 0) / group.length, core = Math.max(...group.map((i) => Math.hypot(nodes[i].x - x, nodes[i].z - z))), inside = new Set(group), arms: { h: number; w: number; x: number; z: number }[] = [];
    for (const i of group) for (const e of nodes[i].e) if (!inside.has(e.to) && main(e.to)) { const q = nodes[e.to], d = Math.hypot(q.x - x, q.z - z); if (d > core) arms.push({ h: Math.atan2(q.x - nodes[i].x, q.z - nodes[i].z), w: e.w, x: nodes[i].x, z: nodes[i].z }); }
    if (arms.length < 3) continue; const base = arms[0].h, group2 = (h: number) => (Math.abs(Math.cos(h - base)) > 0.707 ? 0 : 1); if (arms.every((a) => group2(a.h) === group2(arms[0].h))) continue;
    if (signals.some((s) => Math.hypot(s.x - x, s.z - z) < 48)) continue;
    const r = core + Math.max(...arms.map((a) => a.w)) / 2 + 3, poles: Pole[] = [];
    // one pole on the left of every arm, facing the cars that come in
    for (const a of arms) { const s = Math.sin(a.h), c = Math.cos(a.h), h = a.h + Math.PI, out = Math.max(6, a.w / 2 + 4), px = a.x + s * out - c * (a.w / 2 + 0.8), pz = a.z + c * out + s * (a.w / 2 + 0.8); if (!touch(px, pz, 0.15) && !near(px, pz).some((o) => o.dist < o.r.w / 2) && !poles.some((p) => Math.hypot(p.x - px, p.z - pz) < 3)) poles.push({ x: px, z: pz, h, group: group2(a.h) as 0 | 1 }); }
    if (poles.length) signals.push({ x, z, r, core: core + 6, base, offset: ((x * 7 + z * 13) % (2 * HALF) + 2 * HALF) % (2 * HALF), poles });
  }
}
export const groupOf = (s: Signal, h: number): 0 | 1 => (Math.abs(Math.cos(h - s.base)) > 0.707 ? 0 : 1);
/** 0 green, 1 amber, 2 red. */
export function lamp(s: Signal, group: 0 | 1, seconds: number) { const t = (seconds + s.offset + group * HALF) % (2 * HALF); return t < GREEN ? 0 : t < GREEN + AMBER ? 1 : 2; }
