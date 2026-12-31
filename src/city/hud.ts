// The map in the corner, and the gearbox for the display.
import { HALF_X, HALF_Z, areas, buildings, repairs, roads } from "../../shared/city.ts";

const SCALE = 0.75; // map pixels per metre
/** The whole city drawn once, then turned and cropped for the round map. */
const sheet = (() => {
  const c = document.createElement("canvas"); c.width = Math.ceil(HALF_X * 2 * SCALE); c.height = Math.ceil(HALF_Z * 2 * SCALE); const x = c.getContext("2d")!;
  x.fillStyle = "#1a2127"; x.fillRect(0, 0, c.width, c.height); x.setTransform(SCALE, 0, 0, SCALE, HALF_X * SCALE, HALF_Z * SCALE); x.lineCap = x.lineJoin = "round";
  const shape = (p: number[][]) => { x.beginPath(); p.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); };
  for (const a of areas) { shape(a.p); x.fillStyle = a.kind === "water" ? "#2b5f7d" : "#28433a"; x.fill(); }
  x.fillStyle = "#2c3843"; for (const b of buildings) { shape(b.p); x.fill(); }
  const sorted = [...roads].sort((a, b) => b.c - a.c); for (const r of sorted) { shape(r.p); x.lineWidth = Math.max(r.w, 5) + (r.c < 4 ? 3 : 0); x.strokeStyle = ["#e9b65a", "#f3f6f8", "#dfe6ea", "#c3cdd4", "#93a1ab", "#5a6771"][r.c]; x.stroke(); }
  return c;
})();
export interface Marks { traps: { x: number; z: number }[]; chopper: { x: number; z: number } | null; goal: { x: number; z: number } | null;  police: { x: number; z: number; h: number; chasing: boolean }[]; blocks: { x: number; z: number }[]; rivals: { x: number; z: number }[]; friends: { x: number; z: number; color: string }[]; search: { x: number; z: number; r: number } | null; races: { x: number; z: number; won: boolean; kind: string }[]; path: { x: number[]; z: number[] } | null; heat: number }

/** The map in the corner: the way the car points is up. */
export function drawMap(c: HTMLCanvasElement, x: number, z: number, h: number, v: number, m: Marks) {
  const g = c.getContext("2d")!, W = c.width, H = c.height, ox = W / 2, oy = H * 0.7, k = 1.02 - Math.min(0.42, v / 110), turn = h + Math.PI, cos = Math.cos(turn), sin = Math.sin(turn), flash = Math.floor(performance.now() / 240) % 2;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "#1a2127"; g.fillRect(0, 0, W, H); g.save(); g.translate(ox, oy); g.rotate(turn); g.scale(k / SCALE, k / SCALE); g.drawImage(sheet, -(x + HALF_X) * SCALE, -(z + HALF_Z) * SCALE); g.restore();
  const place = (px: number, pz: number): [number, number] => { const dx = (px - x) * k, dz = (pz - z) * k; return [ox + dx * cos - dz * sin, oy + dx * sin + dz * cos]; };
  /** Keeps a mark on the map's edge when the place is further away. */
  const pin = (px: number, pz: number, edge: boolean, pad = 34): [number, number] | null => { const [a, b] = place(px, pz), dx = a - ox, dy = b - oy, f = Math.min(1, (W / 2 - pad) / Math.abs(dx || 1), dy < 0 ? (oy - pad) / -dy : (H - oy - pad * 0.6) / (dy || 1)); if (f < 1 && !edge) return null; return [ox + dx * f, oy + dy * f]; };
  const tile = (p: [number, number], fill: string, r = 13) => { g.fillStyle = fill; g.strokeStyle = "#0a0d10"; g.lineWidth = 3; g.beginPath(); g.moveTo(p[0], p[1] - r); g.lineTo(p[0] + r, p[1]); g.lineTo(p[0], p[1] + r); g.lineTo(p[0] - r, p[1]); g.closePath(); g.fill(); g.stroke(); };
  if (m.search) { const [a, b] = place(m.search.x, m.search.z); g.fillStyle = "rgb(61 123 255 / .26)"; g.strokeStyle = "#5b93ff"; g.lineWidth = 4; g.beginPath(); g.arc(a, b, m.search.r * k, 0, 7); g.fill(); g.stroke(); }
  if (m.path) { g.strokeStyle = m.goal ? "#8fe6ff" : "#ff4322"; g.lineWidth = 10; g.lineJoin = g.lineCap = "round"; g.beginPath(); m.path.x.forEach((a, i) => { const p = place(a, m.path!.z[i]); if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.stroke(); }
  const closest = <T extends { x: number; z: number }>(l: T[]) => l.reduce<T | null>((b, r) => (!b || Math.hypot(r.x - x, r.z - z) < Math.hypot(b.x - x, b.z - z) ? r : b), null), shop = closest(repairs), next = closest(m.races.filter((r) => !r.won));
  for (const r of repairs) { const p = pin(r.x, r.z, r === shop); if (!p) continue; tile(p, "#22c98b", 15); g.fillStyle = "#04150f"; g.fillRect(p[0] - 7, p[1] - 2, 14, 4); g.fillRect(p[0] - 2, p[1] - 7, 4, 14); }
  for (const r of m.races) { const p = pin(r.x, r.z, r === next); if (!p) continue; tile(p, r.won ? "#a9b4bb" : r.kind === "duel" ? "#ff5a3c" : r.kind === "getaway" ? "#8f8bff" : "#ffc23d", 15); g.fillStyle = "#0a0d10"; for (let i = 0; i < 4; i++) g.fillRect(p[0] - 6 + (i % 2) * 6, p[1] - 6 + (i >> 1) * 6, 6 * +((i + (i >> 1)) % 2 === 0), 6); }
  for (const r of m.rivals) { const p = pin(r.x, r.z, true); if (p) tile(p, "#ffffff", 9); } for (const f of m.friends) { const p = pin(f.x, f.z, true); if (p) tile(p, f.color, 12); }
  for (const b of m.blocks) { const p = pin(b.x, b.z, true); if (!p) continue; g.strokeStyle = "#ff4322"; g.lineWidth = 7; g.beginPath(); g.moveTo(p[0] - 10, p[1] - 10); g.lineTo(p[0] + 10, p[1] + 10); g.moveTo(p[0] + 10, p[1] - 10); g.lineTo(p[0] - 10, p[1] + 10); g.stroke(); }
  for (const t of m.traps) { const p = pin(t.x, t.z, true); if (!p) continue; g.fillStyle = "#ffd400"; g.strokeStyle = "#0a0d10"; g.lineWidth = 3; g.beginPath(); g.rect(p[0] - 13, p[1] - 8, 26, 17); g.fill(); g.stroke(); g.fillStyle = "#0a0d10"; g.beginPath(); g.arc(p[0], p[1], 5, 0, 7); g.fill(); }
  if (m.goal) { const p = pin(m.goal.x, m.goal.z, true); if (p) { g.strokeStyle = "#fff"; g.lineWidth = 5; g.beginPath(); g.arc(p[0], p[1], 21, 0, 7); g.stroke(); } }
  if (m.chopper) { const p = pin(m.chopper.x, m.chopper.z, true, 24); if (p) { const a = performance.now() / 90; g.strokeStyle = flash ? "#ff3020" : "#5b93ff"; g.lineWidth = 6; g.beginPath(); for (const e of [a, a + Math.PI / 2]) { g.moveTo(p[0] - Math.cos(e) * 17, p[1] - Math.sin(e) * 17); g.lineTo(p[0] + Math.cos(e) * 17, p[1] + Math.sin(e) * 17); } g.stroke(); g.fillStyle = "#fff"; g.beginPath(); g.arc(p[0], p[1], 5, 0, 7); g.fill(); } }
  // police: how far they can see, then the car, pointing the way it drives
  for (const u of m.police) {
    const p = pin(u.x, u.z, u.chasing || Math.hypot(u.x - x, u.z - z) < 260, 24); if (!p) continue; const a = turn - u.h + Math.PI, out = place(u.x, u.z), here = Math.hypot(out[0] - p[0], out[1] - p[1]) < 1;
    if (here) { const far = 62 * k; g.fillStyle = u.chasing ? "rgb(255 67 34 / .34)" : "rgb(91 147 255 / .34)"; g.beginPath(); g.moveTo(p[0], p[1]); g.arc(p[0], p[1], far, a - Math.PI / 2 - 0.5, a - Math.PI / 2 + 0.5); g.closePath(); g.fill(); }
    g.save(); g.translate(p[0], p[1]); g.rotate(a); g.fillStyle = u.chasing ? (flash ? "#ff3020" : "#2f6bff") : "#5b93ff"; g.strokeStyle = "#fff"; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -16); g.lineTo(11, 12); g.lineTo(0, 6); g.lineTo(-11, 12); g.closePath(); g.fill(); g.stroke(); g.restore();
  }
  g.fillStyle = "#fff"; g.strokeStyle = "#0a0d10"; g.lineWidth = 4; g.beginPath(); g.moveTo(ox, oy - 21); g.lineTo(ox + 14, oy + 14); g.lineTo(ox, oy + 6); g.lineTo(ox - 14, oy + 14); g.closePath(); g.stroke(); g.fill();
  if (m.heat) { const e = g.createRadialGradient(ox, H / 2, H * 0.45, ox, H / 2, W * 0.6); e.addColorStop(0, "rgb(0 0 0 / 0)"); e.addColorStop(1, m.search ? "rgb(30 80 255 / .5)" : flash ? "rgb(255 40 20 / .6)" : "rgb(255 40 20 / .3)"); g.fillStyle = e; g.fillRect(0, 0, W, H); }
}

const GEARS = [0, 14, 24, 35, 46, 57, 90];
/** Gear and engine speed (0 to 1) for a road speed in metres a second. */
export function gearbox(v: number) { if (v < -0.5) return { gear: "R", rev: Math.min(1, -v / 12) }; if (v < 0.5) return { gear: "N", rev: 0.12 }; let g = 1; while (g < 6 && v > GEARS[g]) g++; const lo = g === 1 ? 0 : GEARS[g - 1] * 0.62, hi = GEARS[g]; return { gear: String(g), rev: Math.max(0.12, Math.min(1, (v - lo) / (hi - lo))) }; }

