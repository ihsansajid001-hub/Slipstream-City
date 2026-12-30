// Every car's numbers in one place, shared by the browser and the server.
export const G = 9.81;
const AIR = 1.225, ROLLING = 0.013;

interface Tuning {
  /** how long the boost lasts, 1 as standard */
  tank?: number;
  id: string; name: string; note: string;
  drive: "front" | "rear" | "all";
  mass: number; // kg
  front: number; // share of the weight on the front wheels
  wheelbase: number; // m
  t100: number; // seconds from 0 to 100 km/h, dry
  top: number; // top speed in km/h without boost
  grip: number; // tyre grip on a dry road
  wet: number; // share of that grip left in the rain
  agility: number; // how quickly it changes direction
  driftHold: number; // 0..1, how much speed it keeps while sliding
  driftAngle: number; // slide angle in degrees with the wheel held centred
}
/** Power and air drag are worked out so the car meets its 0-100 time and top speed. */
export interface CarSpec extends Tuning { power: number; dragArea: number }

const TUNING: Tuning[] = [
  { id: "tupai", name: "Tupai GT", note: "Light hatch. Forgiving and quick to turn.", drive: "front", mass: 1080, front: 0.6, wheelbase: 2.45, t100: 4.8, top: 214, grip: 2.75, wet: 0.84, agility: 1.12, driftHold: 0.55, driftAngle: 18 },
  { id: "ribut", name: "Ribut", note: "Rear-drive coupe. Best drifter, loose in rain.", drive: "rear", mass: 1260, front: 0.5, wheelbase: 2.72, t100: 4.2, top: 230, grip: 2.62, wet: 0.77, agility: 1, driftHold: 1, driftAngle: 27 },
  { id: "taring", name: "Taring", note: "Heavy all-wheel-drive sedan. Fast, steady in rain.", drive: "all", mass: 1520, front: 0.56, wheelbase: 2.8, t100: 3.7, top: 240, grip: 2.5, wet: 0.92, agility: 0.84, driftHold: 0.7, driftAngle: 20 },
];

/** Most force the driven wheels can put down, including weight moving to the back. */
export function traction(c: Tuning, grip: number) {
  const w = grip * c.mass * G, shift = grip * 0.17;
  return c.drive === "all" ? w : c.drive === "front" ? (w * c.front) / (1 + shift) : (w * (1 - c.front)) / (1 - shift);
}
export const drag = (c: CarSpec, v: number) => 0.5 * AIR * c.dragArea * v * v + ROLLING * c.mass * G;
export const engine = (c: CarSpec, v: number, grip: number) => Math.min(c.power / Math.max(v, 1), traction(c, grip));

export function solve(t: Tuning): CarSpec {
  const top = t.top / 3.6;
  let lo = 20_000, hi = 1_600_000, c: CarSpec = { ...t, power: lo, dragArea: 0 };
  for (let i = 0; i < 40; i++) {
    const power = (lo + hi) / 2;
    c = { ...t, power, dragArea: Math.max(0.05, ((power / top - ROLLING * t.mass * G) * 2) / (AIR * top * top)) };
    let v = 0, s = 0;
    while (v < 100 / 3.6 && s < 30) { v += ((engine(c, v, t.grip) - drag(c, v)) / t.mass) / 120; s += 1 / 120; }
    if (s > t.t100) lo = power; else hi = power;
  }
  return c;
}
export const CARS = TUNING.map(solve);
export const carAt = (i: number) => CARS[i] ?? CARS[0];
