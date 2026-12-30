// The track, shared by the browser and the server so both agree on where the road is.
// A closed spline through these points, resampled at an even spacing.
const POINTS: [x: number, y: number, z: number][] = [
  [-200, 4, -40], [-100, 4, -30], [0, 4, -30], [90, 4, -25],
  [170, 1, 10], [240, -8, 75], [330, -11, 100], [420, -9.5, 70], [470, -1, -10],
  [480, 6, -100], [430, 10, -180], [340, 12, -190], [270, 11, -140], [190, 10, -130],
  [130, 12, -190], [50, 14, -240], [-50, 12, -220], [-110, 10, -160], [-190, 9, -150],
  [-270, 9, -190], [-350, 7, -170], [-370, 5, -90], [-300, 4, -45],
];

export const HALF_WIDTH = 8;
export const WALL = HALF_WIDTH - 0.9;
export const TUBE_RADIUS = 10.5;
const N = 1024;

export interface Sample { x: number; y: number; z: number; tx: number; ty: number; tz: number; curv: number; tunnel: boolean }
export interface Near { i: number; s: number; lat: number; dist: number; x: number; y: number; z: number; tx: number; ty: number; tz: number }

function spline(u: number): [number, number, number] {
  const n = POINTS.length, i = Math.floor(u), f = u - i;
  const p = (k: number) => POINTS[(i + k + n) % n];
  const [a, b, c, d] = [p(-1), p(0), p(1), p(2)];
  return [0, 1, 2].map((k) =>
    0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3),
  ) as [number, number, number];
}

function build() {
  const fine = Array.from({ length: 12000 }, (_, i) => spline((i / 12000) * POINTS.length));
  const cum = [0];
  for (let i = 1; i <= fine.length; i++) {
    const a = fine[i - 1], b = fine[i % fine.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[2] - a[2]));
  }
  const length = cum[fine.length];
  const samples: Sample[] = [];
  for (let i = 0, j = 0; i < N; i++) {
    const d = (i / N) * length;
    while (cum[j + 1] < d) j++;
    const f = (d - cum[j]) / (cum[j + 1] - cum[j]);
    const a = fine[j], b = fine[(j + 1) % fine.length];
    samples.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, z: a[2] + (b[2] - a[2]) * f, tx: 0, ty: 0, tz: 0, curv: 0, tunnel: false });
  }
  const step = length / N;
  for (let i = 0; i < N; i++) {
    const a = samples[(i + N - 1) % N], b = samples[(i + 1) % N], s = samples[i];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    s.tx = (b.x - a.x) / l; s.tz = (b.z - a.z) / l; s.ty = (b.y - a.y) / l;
    s.tunnel = s.y < 2.6;
  }
  for (let i = 0; i < N; i++) {
    const a = samples[(i + N - 3) % N], b = samples[(i + 3) % N];
    // signed: positive curves right
    samples[i].curv = (a.tx * b.tz - a.tz * b.tx) / (6 * step);
  }
  return { length, step, samples };
}

const built = build();
export const LENGTH = built.length;
export const STEP = built.step;
export const SAMPLES = built.samples;

/** Closest point on the centre line. `hint` limits the search to around a known sample. */
export function nearest(x: number, z: number, hint = -1, window = 24): Near {
  let best = Infinity, bi = 0;
  const from = hint < 0 ? 0 : hint - window, to = hint < 0 ? N : hint + window + 1;
  for (let k = from; k < to; k++) {
    const i = ((k % N) + N) % N, s = SAMPLES[i];
    const d = (s.x - x) ** 2 + (s.z - z) ** 2;
    if (d < best) { best = d; bi = i; }
  }
  const s = SAMPLES[bi];
  const along = Math.max(-STEP, Math.min(STEP, (x - s.x) * s.tx + (z - s.z) * s.tz));
  const p = at(bi * STEP + along);
  // right of the travel direction is positive
  const lat = (x - p.x) * -p.tz + (z - p.z) * p.tx;
  return { i: bi, s: p.s, lat, dist: Math.hypot(x - p.x, z - p.z), x: p.x, y: p.y, z: p.z, tx: p.tx, ty: p.ty, tz: p.tz };
}

/** Point and direction at distance s, optionally offset sideways. */
export function at(s: number, lat = 0) {
  s = ((s % LENGTH) + LENGTH) % LENGTH;
  const f0 = s / STEP, i = Math.floor(f0) % N, f = f0 - Math.floor(f0);
  const a = SAMPLES[i], b = SAMPLES[(i + 1) % N];
  let tx = a.tx + (b.tx - a.tx) * f, tz = a.tz + (b.tz - a.tz) * f;
  const l = Math.hypot(tx, tz); tx /= l; tz /= l;
  return {
    s, i, tx, tz, ty: a.ty + (b.ty - a.ty) * f,
    x: a.x + (b.x - a.x) * f - tz * lat, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f + tx * lat,
    curv: a.curv + (b.curv - a.curv) * f, tunnel: a.tunnel,
  };
}

/** Shortest signed distance from a to b around the loop. */
export function deltaS(a: number, b: number) {
  let d = (b - a) % LENGTH;
  if (d > LENGTH / 2) d -= LENGTH;
  if (d < -LENGTH / 2) d += LENGTH;
  return d;
}

/** Starting position for a grid slot, behind the line. */
export function gridSlot(slot: number) {
  const s = -(10 + slot * 7), lat = slot % 2 ? 3.4 : -3.4;
  return { ...at(s, lat), progress: s };
}

/** Boost pads, each moved to the straightest bit of road nearby. */
export const PADS = [[0.12, 4], [0.3, -4], [0.47, 4], [0.66, -4], [0.87, 4]].map(([f, lat]) => {
  let best = f * LENGTH, least = Infinity;
  for (let d = -70; d <= 70; d += 5) {
    const s = f * LENGTH + d, c = Math.abs(at(s - 12).curv) + Math.abs(at(s).curv) + Math.abs(at(s + 25).curv);
    if (c < least) { least = c; best = s; }
  }
  return { s: best, lat };
});
