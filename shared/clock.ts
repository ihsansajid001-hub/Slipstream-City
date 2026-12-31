// Time of day and weather, worked out from the server's clock so everyone in a room shares them.
export const DAY_MS = 24 * 60_000; // a whole day passes in 24 minutes, one minute an hour
const START = 9; // hour shown when the clock reads zero

/** `skip` is how many hours the room has jumped ahead. */
export const hourAt = (now: number, skip = 0) => (((now % DAY_MS) / DAY_MS) * 24 + START + skip) % 24;

// Kuala Lumpur's weather: bright mornings, storms that build in the late afternoon, long monsoon rain at the turn of
// the year, the driest weeks around June and smoke haze from July to October. Every day in the city is the next month.
export interface Weather { name: string; cloud: number; rain: number; wet: number; mist: number; haze: number; heat: number; storm: number }
const kind = (name: string, cloud: number, rain = 0, mist = 0, haze = 0, heat = 0, storm = 0) => ({ name, cloud, rain, mist, haze, heat, storm });
export const WEATHERS = [
  kind("Sunny", 0.25, 0, 0, 0, 0.5), kind("Hot and humid", 0.5, 0, 0.12, 0, 1), kind("Cloudy", 0.85), kind("Drizzle", 0.92, 0.25, 0.15),
  kind("Monsoon rain", 1, 0.7, 0.3), kind("Thunderstorm", 1, 1, 0.1, 0, 0, 1), kind("Morning mist", 0.45, 0, 1), kind("Haze", 0.4, 0, 0, 1),
];
const [SUN, HOT, CLOUD, DRIZZLE, MONSOON, STORM, MIST, HAZE] = [0, 1, 2, 3, 4, 5, 6, 7];
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
//               Jan  Feb  Mar  Apr  May  Jun  Jul  Aug  Sep  Oct  Nov  Dec
const STORMY = [0.5, 0.6, 0.8, 1.0, 0.7, 0.4, 0.4, 0.5, 0.7, 1.0, 1.0, 0.8];
const SMOKY = [0, 0, 0, 0, 0, 0.15, 0.35, 0.5, 0.6, 0.4, 0, 0];
const SOAKED = [0.25, 0.1, 0, 0, 0, 0, 0, 0, 0, 0.1, 0.35, 0.4];
const SLOT = 2 * 60_000; // the weather may change every two hours of the day
const chance = (n: number, salt: number) => { let h = Math.imul(n ^ salt, 0x27d4eb2d); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const dayOf = (t: number) => Math.floor((t + START * 60_000) / DAY_MS);
/** The month in the city. `t` is the clock with the hours the room skipped added, as for weatherAt. */
export const monthAt = (t: number) => ((dayOf(t) % 12) + 12) % 12;
function pick(k: number) {
  const t = (k + 0.5) * SLOT, d = dayOf(t), m = monthAt(t), h = hourAt(t), r = chance(k, 0x5bd1e995), wet = STORMY[m];
  if (chance(d, 0x1b873593) < SMOKY[m]) return h > 15 && h < 19 && r < 0.15 ? STORM : HAZE;
  if (chance(d, 0x3c6ef372) < SOAKED[m]) return r < 0.55 ? MONSOON : r < 0.8 ? DRIZZLE : CLOUD;
  if (h < 5 || h >= 23) return r < 0.55 ? SUN : r < 0.88 ? CLOUD : DRIZZLE;
  if (h < 9) return r < 0.4 ? MIST : r < 0.8 ? SUN : CLOUD;
  if (h < 13) return r < 0.5 ? SUN : r < 0.88 ? HOT : CLOUD;
  if (h < 15) return r < wet * 0.2 ? STORM : r < 0.7 ? HOT : CLOUD;
  if (h < 19) return r < wet * 0.6 ? STORM : r < 0.72 ? CLOUD : r < 0.8 ? DRIZZLE : HOT;
  return r < wet * 0.22 ? STORM : r < 0.4 ? DRIZZLE : r < 0.65 ? CLOUD : SUN;
}
/** How wet the road is by the end of a spell: rain soaks it, then it dries over the next few. */
function soaked(k: number) { for (let i = 0; i < 4; i++) { const r = WEATHERS[pick(k - i)].rain; if (r) return Math.max(0.2, Math.min(1, 0.5 + r * 0.6) * 0.5 ** i); } return 0.2; }
/** The weather now: every amount runs from 0 to 1 and changes gradually. */
export function weatherAt(t: number): Weather {
  const k = Math.floor(t / SLOT), f = (t % SLOT) / SLOT, e = Math.min(1, f * 4), a = WEATHERS[pick(k - 1)], b = WEATHERS[pick(k)], mix = (x: number, y: number, n = e) => x + (y - x) * n;
  return { name: (e < 0.5 ? a : b).name, cloud: mix(a.cloud, b.cloud), rain: mix(a.rain, b.rain), mist: mix(a.mist, b.mist), haze: mix(a.haze, b.haze), heat: mix(a.heat, b.heat), storm: mix(a.storm, b.storm), wet: mix(soaked(k - 1), soaked(k), Math.min(1, f * (b.rain ? 3 : 1.5))) };
}
/** One kind of weather, held still, for a driver who is alone in the city. */
export const steady = (i: number): Weather => { const w = WEATHERS[i]; return { ...w, wet: w.rain ? Math.min(1, 0.5 + w.rain * 0.6) : 0.25 }; };
