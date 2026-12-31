// The driver's level, race wins and unlocked cars, kept in this browser.
import { GARAGE, LOOKS, NITRO_LEVEL, type Tune } from "../../shared/garage.ts";

/** Driver level that opens each car, for people who would rather drive than race. */
export const LEVELS = [1, 3, 5, 8, 11, 14, 18, 22, 27, 32];
export const xpFor = (level: number) => Math.round(220 * (level - 1) ** 1.45);
export type Records = { /** km/h */ trap: number; /** seconds */ chase: number; /** ringgit */ bounty: number };
/** Reads saved progress and drops anything that makes no sense. */
function read(from: string) {
  let s: Record<string, unknown> = {}; try { const v: unknown = JSON.parse(from); if (v && typeof v === "object") s = v as Record<string, unknown>; } catch { /* start fresh */ }
  const num = (v: unknown, most: number) => (typeof v === "number" && v >= 0 && v <= most ? v : 0), at = (v: unknown, i: number): unknown => (Array.isArray(v) ? v[i] : 0), best = (s.best ?? {}) as Record<string, unknown>;
  return {
    xp: num(s.xp, 1e8), cash: num(s.cash, 1e8), wins: Array.isArray(s.wins) ? s.wins.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < 60) : [], lost: GARAGE.map((_, i) => num(at(s.lost, i), 0.3)),
    tunes: GARAGE.map((_, i) => [0, 1, 2].map((k) => { const v = at(at(s.tunes, i), k); return v === 1 || v === 2 || v === 3 ? v : 0; }) as Tune), best: { trap: num(best.trap, 400), chase: num(best.chase, 1e6), bounty: num(best.bounty, 1e7) } as Records,
  };
}
/** A short number that changes when any letter of a save code does, to catch a code that was not copied whole. */
const check = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) >>> 0; return h.toString(36); };
export interface Look { car: number; color: number }
const saved = read(localStorage.getItem("career") ?? "{}");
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
  best: saved.best,
  /** Keeps a personal best. True when it is a new one. */
  record(what: keyof Records, value: number) { if (value <= this.best[what]) return false; this.best[what] = value; this.save(); return true; },
  /** races won, out of nine */
  get races() { return [...this.wins].filter((w) => w < 9).length; },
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
  /** All progress as one line of text, to carry to another device. */
  code(look: Look) { const body = btoa(JSON.stringify({ xp: Math.round(this.xp), wins: [...this.wins], cash: Math.round(this.cash), tunes: this.tunes, lost: this.lost, best: this.best, look })).replace(/=+$/, ""); return `SLIP-${check(body)}-${body}`; },
  /** Takes over the progress in a code. Gives back the car and colour, or null when the code is damaged. */
  load(code: string): Look | null {
    const m = /^SLIP-([0-9a-z]+)-([A-Za-z0-9+/]+)$/.exec(code.replace(/\s+/g, "")); if (!m || check(m[2]) !== m[1]) return null;
    let text: string, look: Partial<Look>; try { text = atob(m[2]); look = (JSON.parse(text) as { look?: Partial<Look> }).look ?? {}; } catch { return null; }
    const s = read(text); this.xp = s.xp; this.cash = s.cash; this.wins = new Set(s.wins); this.tunes = s.tunes; this.lost = s.lost; this.best = s.best; this.save();
    return { car: Number.isInteger(look.car) && look.car! in GARAGE && this.open(look.car!) ? look.car! : 0, color: Number.isInteger(look.color) && look.color! >= 0 && look.color! < LOOKS ? look.color! : 0 };
  },
  save() { localStorage.setItem("career", JSON.stringify({ xp: Math.round(this.xp), wins: [...this.wins], cash: Math.round(this.cash), tunes: this.tunes, lost: this.lost, best: this.best })); },
};
