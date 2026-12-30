// The round map and the speed dial.
import { HALF_X, HALF_Z, areas, buildings, repairs, roads } from "../../shared/city.ts";
import { COLORS, type PlayerInfo } from "../../shared/protocol.ts";

const SCALE = 0.75; // map pixels per metre
/** The whole city drawn once, then turned and cropped for the round map. */
const sheet = (() => {
  const c = document.createElement("canvas"); c.width = Math.ceil(HALF_X * 2 * SCALE); c.height = Math.ceil(HALF_Z * 2 * SCALE); const x = c.getContext("2d")!;
  x.fillStyle = "#1b242c"; x.fillRect(0, 0, c.width, c.height); x.setTransform(SCALE, 0, 0, SCALE, HALF_X * SCALE, HALF_Z * SCALE); x.lineCap = x.lineJoin = "round";
  const shape = (p: number[][]) => { x.beginPath(); p.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); };
  for (const a of areas) { shape(a.p); x.fillStyle = a.kind === "water" ? "#2b5f7d" : "#28433a"; x.fill(); }
  x.fillStyle = "#2c3843"; for (const b of buildings) { shape(b.p); x.fill(); }
  const sorted = [...roads].sort((a, b) => b.c - a.c); for (const r of sorted) { shape(r.p); x.lineWidth = Math.max(r.w, 5) + (r.c < 4 ? 3 : 0); x.strokeStyle = ["#e9b65a", "#f3f6f8", "#dfe6ea", "#c3cdd4", "#93a1ab", "#5a6771"][r.c]; x.stroke(); }
  return c;
})();
export interface Dot { x: number; z: number; color: string }

export function drawMap(c: HTMLCanvasElement, x: number, z: number, h: number, v: number, me: PlayerInfo, others: Dot[], races: { x: number; z: number; won: boolean }[] = [], path: { x: number[]; z: number[] } | null = null) {
  const g = c.getContext("2d")!, S = c.width, R = S / 2 - 8, zoom = (1.15 - Math.min(0.45, v / 110)) * (S / 440) / SCALE;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S, S); g.save(); g.beginPath(); g.arc(S / 2, S / 2, R, 0, 7); g.clip(); g.fillStyle = "#1b242c"; g.fillRect(0, 0, S, S);
  // the way the car points is up
  g.translate(S / 2, S * 0.62); g.rotate(h + Math.PI); g.scale(zoom, zoom); g.drawImage(sheet, -(x + HALF_X) * SCALE, -(z + HALF_Z) * SCALE); g.restore();
  const cos = Math.cos(h + Math.PI), sin = Math.sin(h + Math.PI), k = zoom * SCALE, place = (px: number, pz: number) => { const dx = (px - x) * k, dz = (pz - z) * k; return [S / 2 + dx * cos - dz * sin, S * 0.62 + dx * sin + dz * cos]; };
  const pin = (px: number, pz: number, edge: boolean) => { let [a, b] = place(px, pz); const d = Math.hypot(a - S / 2, b - S / 2); if (d > R - 14) { if (!edge) return null; a = S / 2 + ((a - S / 2) / d) * (R - 14); b = S / 2 + ((b - S / 2) / d) * (R - 14); } return [a, b]; };
  const near = [...repairs].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
  for (const r of repairs) { const p = pin(r.x, r.z, r === near); if (!p) continue; g.fillStyle = "#19c98a"; g.beginPath(); g.arc(p[0], p[1], 13, 0, 7); g.fill(); g.strokeStyle = "#04150f"; g.lineWidth = 5; g.beginPath(); g.moveTo(p[0] - 6, p[1]); g.lineTo(p[0] + 6, p[1]); g.moveTo(p[0], p[1] - 6); g.lineTo(p[0], p[1] + 6); g.stroke(); }
  if (path) { g.save(); g.beginPath(); g.arc(S / 2, S / 2, R, 0, 7); g.clip(); g.strokeStyle = "#19d3e6"; g.lineWidth = 12; g.lineJoin = "round"; g.beginPath(); path.x.forEach((a, i) => { const p = place(a, path.z[i]); if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.stroke(); g.restore(); }
  const next = [...races].filter((r) => !r.won).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
  for (const r of races) { const p = pin(r.x, r.z, r === next); if (!p) continue; g.fillStyle = r.won ? "#4aa3b5" : "#ffb020"; g.beginPath(); g.arc(p[0], p[1], 13, 0, 7); g.fill(); g.fillStyle = "#141004"; g.fillRect(p[0] - 5, p[1] - 8, 3, 16); g.beginPath(); g.moveTo(p[0] - 2, p[1] - 8); g.lineTo(p[0] + 8, p[1] - 4); g.lineTo(p[0] - 2, p[1]); g.fill(); }
  for (const o of others) { const p = pin(o.x, o.z, true)!; g.fillStyle = o.color; g.strokeStyle = "#0b1218"; g.lineWidth = 3; g.beginPath(); g.arc(p[0], p[1], 10, 0, 7); g.fill(); g.stroke(); }
  g.fillStyle = COLORS[me.color]; g.strokeStyle = "#fff"; g.lineWidth = 4; g.beginPath(); g.moveTo(S / 2, S * 0.62 - 20); g.lineTo(S / 2 + 14, S * 0.62 + 14); g.lineTo(S / 2, S * 0.62 + 6); g.lineTo(S / 2 - 14, S * 0.62 + 14); g.closePath(); g.fill(); g.stroke();
  g.strokeStyle = "rgb(235 242 246 / .85)"; g.lineWidth = 5; g.beginPath(); g.arc(S / 2, S / 2, R, 0, 7); g.stroke();
  // north
  const n = -h - Math.PI, a = S / 2 + Math.sin(-n) * 0, nx = S / 2 + Math.sin(h + Math.PI) * R, ny = S / 2 - Math.cos(h + Math.PI) * R; void a; g.fillStyle = "#0f171d"; g.beginPath(); g.arc(nx, ny, 0.1, 0, 7); g.fill();
  const cx = Math.max(20, Math.min(S - 20, nx)), cy = Math.max(20, Math.min(S - 20, ny)); g.beginPath(); g.arc(cx, cy, 18, 0, 7); g.fill(); g.fillStyle = "#fff"; g.font = "800 26px 'Saira Condensed', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("N", cx, cy + 2);
}

const GEARS = [0, 14, 24, 35, 46, 57, 90];
/** Gear and engine speed (0 to 1) for a road speed in metres a second. */
export function gearbox(v: number) { if (v < -0.5) return { gear: "R", rev: Math.min(1, -v / 12) }; if (v < 0.5) return { gear: "N", rev: 0.12 }; let g = 1; while (g < 6 && v > GEARS[g]) g++; const lo = g === 1 ? 0 : GEARS[g - 1] * 0.62, hi = GEARS[g]; return { gear: String(g), rev: Math.max(0.12, Math.min(1, (v - lo) / (hi - lo))) }; }

let needle = 0;
export function drawDial(c: HTMLCanvasElement, v: number, boost: number, ready: boolean, dt: number) {
  const g = c.getContext("2d")!, S = c.width, m = S / 2, { gear, rev } = gearbox(v); needle += (rev - needle) * Math.min(1, dt * 14);
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25, at = (f: number) => a0 + (a1 - a0) * f, arc = (r: number, f0: number, f1: number, w: number, s: string) => { g.strokeStyle = s; g.lineWidth = w; g.beginPath(); g.arc(m, m, r, at(f0), at(f1)); g.stroke(); };
  g.clearRect(0, 0, S, S); g.fillStyle = "rgb(8 13 18 / .62)"; g.beginPath(); g.arc(m, m, m - 6, 0, 7); g.fill();
  arc(m - 30, 0, 0.82, 10, "rgb(225 235 240 / .3)"); arc(m - 30, 0.82, 1, 10, "#e2483d"); arc(m - 30, 0, needle, 10, needle > 0.82 ? "#ff6a5c" : "#f4f8fa");
  g.fillStyle = "#e6eef2"; g.font = "700 26px 'Saira Condensed', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  for (let i = 0; i <= 8; i++) { const a = at(i / 8), x = Math.cos(a), y = Math.sin(a); g.strokeStyle = "#e6eef2"; g.lineWidth = 4; g.beginPath(); g.moveTo(m + x * (m - 44), m + y * (m - 44)); g.lineTo(m + x * (m - 56), m + y * (m - 56)); g.stroke(); g.fillText(String(i), m + x * (m - 76), m + y * (m - 76)); }
  const a = at(needle); g.strokeStyle = "#ff5a3c"; g.lineWidth = 6; g.lineCap = "round"; g.beginPath(); g.moveTo(m + Math.cos(a) * 92, m + Math.sin(a) * 92); g.lineTo(m + Math.cos(a) * (m - 40), m + Math.sin(a) * (m - 40)); g.stroke(); g.lineCap = "butt";
  g.fillStyle = "#fff"; g.font = "800 112px 'Saira Condensed', sans-serif"; g.fillText(String(Math.round(Math.abs(v) * 3.6)), m, m - 4); g.font = "500 28px 'Saira Condensed', sans-serif"; g.fillStyle = "#b7c6cd"; g.fillText("km/h", m, m + 58);
  g.fillStyle = "#ffb020"; g.font = "800 62px 'Saira Condensed', sans-serif"; g.fillText(gear, m, m + 122);
  g.fillStyle = "rgb(225 235 240 / .25)"; g.fillRect(m - 80, S - 62, 160, 12); g.fillStyle = ready ? "#16e0d0" : "#ffb020"; g.fillRect(m - 80, S - 62, 160 * boost, 12);
}
