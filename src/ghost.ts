import { LENGTH } from "../shared/track.ts";

const EVERY = 100; // ms between saved points
type Lap = { ms: number; pts: number[] }; // x, z, heading, repeated

/** Records each lap and keeps the quickest one on this device, to race against as a ghost. */
export class Ghost {
  best: Lap | null = null;
  private key = "";
  private start = 0;
  private pts: number[] = [];

  /** Each car keeps its own dry and wet lap. */
  use(rain: boolean, car: string) {
    this.key = `ghost-${Math.round(LENGTH)}-${car}-${rain ? "wet" : "dry"}`;
    this.best = null;
    try {
      const saved = JSON.parse(localStorage.getItem(this.key) ?? "null");
      if (saved?.ms > 0 && Array.isArray(saved.pts) && saved.pts.length > 30 && saved.pts.every(Number.isFinite)) this.best = saved;
    } catch { /* unreadable: start afresh */ }
  }

  begin(now: number) { this.start = now; this.pts = []; }

  sample(now: number, x: number, z: number, h: number) {
    const due = Math.floor((now - this.start) / EVERY) + 1;
    // after a slow frame, repeat the point so the timing stays right
    while (this.pts.length / 3 < due) this.pts.push(+x.toFixed(2), +z.toFixed(2), +h.toFixed(3));
  }

  /** Ends the lap. Returns its time if it is a new best. */
  finish(now: number): number | null {
    const ms = Math.round(now - this.start);
    if (this.best && ms >= this.best.ms) return null;
    this.best = { ms, pts: this.pts };
    try { localStorage.setItem(this.key, JSON.stringify(this.best)); } catch { /* storage full or blocked: keep it for this visit */ }
    return ms;
  }

  /** Where the best lap was at this point of the current lap. */
  at(now: number) {
    if (!this.best) return null;
    const f = (now - this.start) / EVERY, i = Math.floor(f), k = f - i, p = this.best.pts;
    if (i < 0 || (i + 2) * 3 > p.length) return null;
    const a = i * 3, b = a + 3, dh = Math.atan2(Math.sin(p[b + 2] - p[a + 2]), Math.cos(p[b + 2] - p[a + 2]));
    return { x: p[a] + (p[b] - p[a]) * k, z: p[a + 1] + (p[b + 1] - p[a + 1]) * k, h: p[a + 2] + dh * k, v: Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1]) * (1000 / EVERY) };
  }
}
