// The ten cars of the city, slowest first. The names and shapes are our own.
import { CARS, solve, type CarSpec } from "./cars.ts";

export interface CityCarSpec extends CarSpec { hp: number }
const base = { front: 0.55, wheelbase: 2.6, wet: 0.84, driftHold: 0.7, driftAngle: 20 };
const own = (id: string) => CARS.find((c) => c.id === id)!;
export const GARAGE: CityCarSpec[] = [
  { hp: 110, ...solve({ ...base, id: "semut", name: "Semut", note: "Small and slow, but it turns on a coin. Everyone starts here.", drive: "front", mass: 890, front: 0.61, wheelbase: 2.3, t100: 7.4, top: 172, grip: 2.45, agility: 1.18, driftHold: 0.5, driftAngle: 16 }) },
  { hp: 185, ...solve({ ...own("tupai"), t100: 5.9, top: 196 }) },
  { hp: 260, ...solve({ ...base, id: "belalang", name: "Belalang", note: "Straight-lined coupe. All four wheels pull, so rain and grass hardly slow it.", drive: "all", mass: 1240, t100: 4.9, top: 208, grip: 2.6, wet: 0.95, agility: 1.08, driftAngle: 23 }) },
  { hp: 320, ...solve({ ...own("ribut"), t100: 4.6, top: 226 }) },
  { hp: 400, ...solve({ ...own("taring"), t100: 4.0, top: 238 }) },
  { hp: 480, ...solve({ ...base, id: "helang", name: "Helang", note: "Muscle car. Huge pull, heavy nose, loves to slide.", drive: "rear", mass: 1640, front: 0.54, wheelbase: 2.85, t100: 3.9, top: 252, grip: 2.5, wet: 0.76, agility: 0.86, driftHold: 0.95, driftAngle: 28 }) },
  { hp: 560, ...solve({ ...base, id: "todak", name: "Todak", note: "Sharp sports car. Light, low and precise.", drive: "rear", mass: 1290, front: 0.46, wheelbase: 2.7, t100: 3.5, top: 266, grip: 2.85, agility: 1.08, driftHold: 0.8 }) },
  { hp: 650, ...solve({ ...base, id: "harimau", name: "Harimau GT", note: "Track car with a big wing. Grips where others slide.", drive: "rear", mass: 1330, front: 0.47, wheelbase: 2.85, t100: 3.2, top: 278, grip: 3.05, wet: 0.8, agility: 1.05, driftHold: 0.65, driftAngle: 16 }) },
  { hp: 790, ...solve({ ...base, id: "naga", name: "Naga", note: "Mid-engined supercar. Fast everywhere, forgiving nowhere.", drive: "all", mass: 1420, front: 0.43, wheelbase: 2.72, t100: 2.8, top: 296, grip: 3.05, wet: 0.86, agility: 1.06 }) },
  { hp: 1050, ...solve({ ...base, id: "garuda", name: "Garuda", note: "The fastest car in the city.", drive: "all", mass: 1380, front: 0.44, wheelbase: 2.8, t100: 2.4, top: 320, grip: 3.2, wet: 0.88, agility: 1.1 }) },
];
/** Sixteen paints, each in three finishes. A car's colour travels as paint + 16 x finish. The first eight match the race track's. */
export const PAINTS: [name: string, hex: number][] = [["Lagoon", 0x0b5a5e], ["Rambutan", 0x8c1648], ["Turmeric", 0xc07a08], ["Orchid", 0x3a2170], ["Rainforest", 0x0f4a2a], ["Sambal", 0xb8380c], ["Pearl white", 0xd9dbdc], ["Royal blue", 0x123f8a], ["Jet black", 0x08090a], ["Gunmetal", 0x2b3035], ["Silver", 0x9ea4a8], ["Signal red", 0xa30a0c], ["Sky", 0x3a86b4], ["Lime", 0x6f9c12], ["Copper", 0x7a3a18], ["Midnight", 0x070d2a]];
export const FINISHES = ["Gloss", "Metallic", "Matte"];
/** Parts that change how a car looks. They travel inside the colour number: paint + 16 x finish + 48 x wheels + 144 x spoiler + 432 x stickers. */
export const WHEELS = ["Factory wheels", "Five spoke", "Mesh"], SPOILERS = ["No spoiler", "Lip", "Track wing"], STICKERS = ["Plain", "Racing stripes", "Side flash", "Tiger"];
export const LOOKS = 1728;
export const looks = (c: number) => ({ paint: c % 16, finish: Math.floor(c / 16) % 3, wheels: Math.floor(c / 48) % 3, spoiler: Math.floor(c / 144) % 3, sticker: Math.floor(c / 432) % 4 });
export const pack = (l: ReturnType<typeof looks>) => l.paint + 16 * l.finish + 48 * l.wheels + 144 * l.spoiler + 432 * l.sticker;
export const paintHex = (c: number) => `#${PAINTS[c % 16][1].toString(16).padStart(6, "0")}`;
/** A brighter version for names and map marks. */
export const paintMark = (c: number) => { const h = PAINTS[c % 16][1], v = [h >> 16, (h >> 8) & 255, h & 255], top = Math.max(...v, 40), k = 235 / top; return `rgb(${v.map((n) => Math.round(Math.min(255, 28 + n * k * 0.88))).join(" ")})`; };
/** Driver level that opens nitro. */
export const NITRO_LEVEL = 3;
/** Upgrade stages, 0 to 3 each. */
export type Tune = [engine: number, tyres: number, boost: number];
/** A car with its upgrades fitted. */
export function tuned(i: number, [e, t, b]: Tune): CityCarSpec {
  const c = garageAt(i); return { ...c, ...solve({ ...c, t100: c.t100 * (1 - 0.045 * e), top: c.top * (1 + 0.02 * e), grip: c.grip * (1 + 0.03 * t) }), hp: Math.round((c.hp * (1 + 0.07 * e)) / 5) * 5, tank: 1 + 0.3 * b };
}
export const garageAt = (i: number) => GARAGE[i] ?? GARAGE[0];
/** The fastest any car can go in the city, in m/s, with boost. */
export const CITY_SPEED = 104;
