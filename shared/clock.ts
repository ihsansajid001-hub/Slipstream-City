// Time of day and weather, worked out from the server's clock so everyone in a room shares them.
export const DAY_MS = 24 * 60_000; // a whole day passes in 24 minutes, one minute an hour
const START = 9; // hour shown when the clock reads zero

/** `skip` is how many hours the room has jumped ahead. */
export const hourAt = (now: number, skip = 0) => (((now % DAY_MS) / DAY_MS) * 24 + START + skip) % 24;

const SPELL = 5 * 60_000; // weather changes about every five minutes
const kinds = [0, 0, 1, 0, 2, 1, 0, 0, 2, 1]; // 0 clear, 1 cloudy, 2 rain
const kind = (k: number) => { let h = Math.imul(k ^ 0x5bd1e995, 0x27d4eb2d); h ^= h >>> 15; return kinds[(h >>> 0) % kinds.length]; };
/** How cloudy, how hard it rains and how wet the road is, each 0 to 1. */
export function weatherAt(now: number) {
  const k = Math.floor(now / SPELL), f = (now % SPELL) / SPELL, ease = Math.min(1, f * 6);
  const a = kind(k - 1), b = kind(k), mix = (v: number[]) => v[a] + (v[b] - v[a]) * ease;
  return { cloud: mix([0.32, 0.8, 1]), rain: Math.max(0, mix([0, 0, 1])), wet: mix([0.3, 0.42, 1]) };
}
