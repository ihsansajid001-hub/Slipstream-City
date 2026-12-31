// Car-shaped bodies: two boxes that can never sit inside each other, pushed and spun by weight and speed.

/** Another car. Without a heading it is a plain round thing, as on the race track. */
export interface Body {
  x: number; z: number; vx?: number; vz?: number;
  h?: number; /** turning rate of the heading */ w?: number; /** kg */ m?: number; /** height of the road under it */ y?: number;
  /** false for a car somebody else drives: it is felt here, but only its own driver moves it */ free?: boolean;
  /** hardest hit since it was last read, in m/s, and where on this body: x to the right, z forward */ hit?: number; hx?: number; hz?: number;
}
export interface Solid extends Body { vx: number; vz: number; h: number; w: number; m: number }
/** Half the width and half the length of a car. */
export const WIDE = 0.93, LONG = 2.28;
const SPIN = (LONG * LONG + WIDE * WIDE) / 3, BOUNCE = 0.12, RUB = 0.32;

export interface Hit { speed: number; x: number; z: number; nx: number; nz: number }
/** Parts two cars that touch and shares the blow between them. Changes both, and says how hard it was. */
export function collide(a: Solid, b: Solid): Hit | null {
  const dx = a.x - b.x, dz = a.z - b.z; if (dx * dx + dz * dz > 25 || Math.abs((a.y ?? 0) - (b.y ?? 0)) > 2.2) return null;
  const sa = Math.sin(a.h), ca = Math.cos(a.h), sb = Math.sin(b.h), cb = Math.cos(b.h); let depth = Infinity, nx = 0, nz = 0;
  for (const [x, z] of [[sa, ca], [-ca, sa], [sb, cb], [-cb, sb]]) {
    const reach = (s: number, c: number) => LONG * Math.abs(x * s + z * c) + WIDE * Math.abs(-x * c + z * s), d = dx * x + dz * z, o = reach(sa, ca) + reach(sb, cb) - Math.abs(d);
    if (o <= 0) return null; if (o < depth) { depth = o; const k = d < 0 ? -1 : 1; nx = x * k; nz = z * k; }
  }
  // where they touch: the middle of every corner that is inside the other car
  let px = 0, pz = 0, n = 0; const corners = (p: Solid, s: number, c: number, q: Solid, qs: number, qc: number) => { for (const i of [-1, 1]) for (const j of [-1, 1]) { const x = p.x + s * LONG * i - c * WIDE * j, z = p.z + c * LONG * i + s * WIDE * j, ex = x - q.x, ez = z - q.z; if (Math.abs(ex * qs + ez * qc) <= LONG + 0.02 && Math.abs(-ex * qc + ez * qs) <= WIDE + 0.02) { px += x; pz += z; n++; } } };
  corners(a, sa, ca, b, sb, cb); corners(b, sb, cb, a, sa, ca); if (n) { px /= n; pz /= n; } else { px = (a.x + b.x) / 2; pz = (a.z + b.z) / 2; }
  const free = b.free !== false, share = free ? b.m / (a.m + b.m) : 1; a.x += nx * depth * share; a.z += nz * depth * share; if (free) { b.x -= nx * depth * (1 - share); b.z -= nz * depth * (1 - share); }
  const ax = px - a.x, az = pz - a.z, bx = px - b.x, bz = pz - b.z, rx = a.vx + az * a.w - b.vx - bz * b.w, rz = a.vz - ax * a.w - b.vz + bx * b.w, into = rx * nx + rz * nz;
  if (into >= 0) return { speed: 0, x: px, z: pz, nx, nz };
  const heavy = (ex: number, ez: number) => { const ta = az * ex - ax * ez, tb = bz * ex - bx * ez; return 1 / a.m + 1 / b.m + (ta * ta) / (a.m * SPIN) + (tb * tb) / (b.m * SPIN); };
  const push = (ex: number, ez: number, j: number) => { a.vx += (ex * j) / a.m; a.vz += (ez * j) / a.m; a.w += ((az * ex - ax * ez) * j) / (a.m * SPIN); if (free) { b.vx -= (ex * j) / b.m; b.vz -= (ez * j) / b.m; b.w -= ((bz * ex - bx * ez) * j) / (b.m * SPIN); } };
  const j = (-(1 + BOUNCE) * into) / heavy(nx, nz); push(nx, nz, j);
  const along = rx * -nz + rz * nx, f = Math.max(-RUB * j, Math.min(RUB * j, -along / heavy(-nz, nx))); push(-nz, nx, f);
  // the lighter car feels more of the blow
  mark(a, (-into * 2 * b.m) / (a.m + b.m), px, pz); mark(b, (-into * 2 * a.m) / (a.m + b.m), px, pz); return { speed: -into, x: px, z: pz, nx, nz };
}
function mark(o: Solid, speed: number, px: number, pz: number) { if (speed <= (o.hit ?? 0)) return; const x = px - o.x, z = pz - o.z, s = Math.sin(o.h), c = Math.cos(o.h); o.hit = speed; o.hx = -x * c + z * s; o.hz = x * s + z * c; }
export const solid = (b: Body): b is Solid => b.h !== undefined;
