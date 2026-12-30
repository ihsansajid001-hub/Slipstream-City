// Finds a way through the streets, for police, rivals and race routes.
import { near, roads, touch, type Road } from "./city.ts";

interface Edge { to: number; d: number; cost: number; w: number }
export interface Node { x: number; z: number; y: number; w: number; c: number; e: Edge[] }
export const nodes: Node[] = [];
const ids = new Map<string, number>();
// slower, narrower streets cost more, and so does driving against a one-way street
const DEAR = [0.8, 0.85, 0.9, 1, 1.25, 2.6];
function node(r: Road, i: number) { const [x, z] = r.p[i], y = r.y[i], k = `${Math.round(x * 2)},${Math.round(z * 2)},${Math.round(y / 3)}`; let n = ids.get(k); if (n === undefined) { n = nodes.length; ids.set(k, n); nodes.push({ x, z, y, w: r.w, c: r.c, e: [] }); } const q = nodes[n]; q.w = Math.max(q.w, r.w); q.c = Math.min(q.c, r.c); return n; }
/** True where something solid stands in the middle of the street. */
function blocked(r: Road, i: number) { const [a, b] = [r.p[i - 1], r.p[i]], n = Math.ceil((r.at[i] - r.at[i - 1]) / 4); for (let k = 0; k <= n; k++) if (touch(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, 1.1, r.y[i - 1] + ((r.y[i] - r.y[i - 1]) * k) / n)) return true; return false; }
for (const r of roads) for (let i = 1; i < r.p.length; i++) { const a = node(r, i - 1), b = node(r, i), d = r.at[i] - r.at[i - 1]; if (a === b) continue; const cost = d * DEAR[r.c] * (blocked(r, i) ? 25 : 1); nodes[a].e.push({ to: b, d, cost, w: r.w }); nodes[b].e.push({ to: a, d, cost: cost * (r.oneway ? 3 : 1), w: r.w }); }
// keep to the one big connected network
export const linked = new Uint8Array(nodes.length);
{ let best: number[] = []; const seen = new Uint8Array(nodes.length); for (let i = 0; i < nodes.length; i++) { if (seen[i]) continue; const q = [i]; seen[i] = 1; for (let k = 0; k < q.length; k++) for (const e of nodes[q[k]].e) if (!seen[e.to]) { seen[e.to] = 1; q.push(e.to); } if (q.length > best.length) best = q; } for (const i of best) linked[i] = 1; }

const CELL = 60, grid = new Map<string, number[]>();
nodes.forEach((n, i) => { if (!linked[i]) return; const k = `${Math.floor(n.x / CELL)},${Math.floor(n.z / CELL)}`; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i); });
/** Joined-up street points within r metres. */
export function around(x: number, z: number, r: number) { const out: number[] = []; for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) for (const n of grid.get(`${i},${j}`) ?? []) if (Math.hypot(nodes[n].x - x, nodes[n].z - z) <= r) out.push(n); return out; }
export function closest(x: number, z: number, y = 0) {
  // the ends of the street underneath come first, so a car on a flyover does not get a route on the street below
  const o = near(x, z).filter((q) => Math.abs(q.y - y) < 2.5).sort((a, b) => a.dist - b.dist)[0];
  if (o) { const n = ids.get(`${Math.round(o.r.p[o.f < 0.5 ? o.k : o.k + 1][0] * 2)},${Math.round(o.r.p[o.f < 0.5 ? o.k : o.k + 1][1] * 2)},${Math.round(o.r.y[o.f < 0.5 ? o.k : o.k + 1] / 3)}`); if (n !== undefined && linked[n]) return n; }
  for (const r of [60, 150, 400, 1200]) { let best = -1, d = Infinity; for (const n of around(x, z, r)) { const q = Math.hypot(nodes[n].x - x, nodes[n].z - z) + Math.abs(nodes[n].y - y) * 6; if (q < d) { d = q; best = n; } } if (best >= 0) return best; }
  return -1;
}

export type Way = [x: number, z: number, y: number, w: number];
const cost = new Float64Array(nodes.length), via = new Int32Array(nodes.length), mark = new Uint32Array(nodes.length); let run = 0;
/** The best way between two street points, or null. */
export function route(from: number, to: number): Way[] | null {
  if (from < 0 || to < 0) return null; run++; const heap: number[] = [], key: number[] = [], goal = nodes[to];
  const push = (n: number, k: number) => { let i = heap.length; heap.push(n); key.push(k); while (i) { const p = (i - 1) >> 1; if (key[p] <= k) break; heap[i] = heap[p]; key[i] = key[p]; i = p; } heap[i] = n; key[i] = k; };
  const pop = () => { const top = heap[0], n = heap.pop()!, k = key.pop()!; if (heap.length) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && key[c + 1] < key[c]) c++; if (key[c] >= k) break; heap[i] = heap[c]; key[i] = key[c]; i = c; } heap[i] = n; key[i] = k; } return top; };
  cost[from] = 0; via[from] = -1; mark[from] = run; push(from, 0);
  while (heap.length) {
    const n = pop(); if (n === to) break;
    for (const e of nodes[n].e) { const c = cost[n] + e.cost, q = nodes[e.to]; if (mark[e.to] === run && cost[e.to] <= c) continue; mark[e.to] = run; cost[e.to] = c; via[e.to] = n; push(e.to, c + Math.hypot(q.x - goal.x, q.z - goal.z) * 0.8); }
  }
  if (mark[to] !== run) return null; const out: Way[] = []; for (let n = to; n >= 0; n = via[n]) out.push([nodes[n].x, nodes[n].z, nodes[n].y, nodes[n].w]); return out.reverse();
}
