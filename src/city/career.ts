// The driver's level, race wins and unlocked cars, kept in this browser.
import { GARAGE, NITRO_LEVEL, type Tune } from "../../shared/garage.ts";

/** Driver level that opens each car, for people who would rather drive than race. */
export const LEVELS = [1, 3, 5, 8, 11, 14, 18, 22, 27, 32];
export const xpFor = (level: number) => Math.round(220 * (level - 1) ** 1.45);
const saved = (() => { try { const s = JSON.parse(localStorage.getItem("career") ?? "{}") as { xp?: unknown; wins?: unknown; cash?: unknown; tunes?: unknown; lost?: unknown }; const tune = (t: unknown): Tune => [0, 1, 2].map((k) => { const v = Array.isArray(t) ? t[k] : 0; return v === 1 || v === 2 || v === 3 ? v : 0; }) as Tune; return { lost: GARAGE.map((_, i) => { const v: unknown = Array.isArray(s.lost) ? s.lost[i] : 0; return typeof v === "number" && v > 0 && v <= 0.3 ? v : 0; }), cash: typeof s.cash === "number" && s.cash >= 0 ? s.cash : 0, tunes: GARAGE.map((_, i) => tune(Array.isArray(s.tunes) ? s.tunes[i] : null)), xp: typeof s.xp === "number" && s.xp >= 0 ? s.xp : 0, wins: Array.isArray(s.wins) ? s.wins.filter((n): n is number => Number.isInteger(n)) : [] }; } catch { return { lost: GARAGE.map(() => 0), xp: 0, wins: [] as number[], cash: 0, tunes: GARAGE.map((): Tune => [0, 0, 0]) }; } })();
export const career = {
  xp: saved.xp, cash: saved.cash, tunes: saved.tunes, wins: new Set<number>(saved.wins),
  get level() { let l = 1; while (this.xp >= xpFor(l + 1)) l++; return l; },
  /** share of the way to the next level */
  get part() { const l = this.level; return (this.xp - xpFor(l)) / (xpFor(l + 1) - xpFor(l)); },
  /** Winning race n opens car n + 1. */
  open(car: number) { return car === 0 || this.level >= LEVELS[car] || this.wins.has(car - 1); },
  /** Adds experience. Gives back what it opened, to tell the driver. */
  earn(xp: number, win = -1, cash = 0) {
    const level = this.level, had = GARAGE.map((_, i) => this.open(i)); this.xp += xp; this.cash += cash; if (win >= 0) this.wins.add(win); this.save();
    return { nitro: level < NITRO_LEVEL && this.nitro, level: this.level > level ? this.level : 0, cars: GARAGE.filter((_, i) => !had[i] && this.open(i)).map((c) => c.name) };
  },
  /** share of each car's horsepower the police have taken, until it is repaired */
  lost: saved.lost,
  get nitro() { return this.level >= NITRO_LEVEL; },
  /** Busted: the car gives up a tenth of its horsepower, three times at most. */
  bust(car: number) { this.lost[car] = Math.min(0.3, Math.round((this.lost[car] + 0.1) * 100) / 100); this.save(); return this.lost[car]; },
  mend(car: number) { if (!this.lost[car]) return false; this.lost[car] = 0; this.save(); return true; },
  /** What the next stage costs in ringgit, or 0 when it is fully upgraded. */
  price(car: number, part: number) { const l = this.tunes[car][part]; return l > 2 ? 0 : Math.round((350 * (1 + car * 0.6) * (l + 1)) / 50) * 50; },
  buy(car: number, part: number) { const p = this.price(car, part); if (!p || p > this.cash || !this.open(car)) return false; this.cash -= p; this.tunes[car][part]++; this.save(); return true; },
  fine(most: number) { const f = Math.min(this.cash, most); this.cash -= f; this.save(); return f; },
  save() { localStorage.setItem("career", JSON.stringify({ xp: Math.round(this.xp), wins: [...this.wins], cash: Math.round(this.cash), tunes: this.tunes, lost: this.lost })); },
};
