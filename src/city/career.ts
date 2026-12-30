// The driver's level, race wins and unlocked cars, kept in this browser.
import { GARAGE } from "../../shared/garage.ts";

/** Driver level that opens each car, for people who would rather drive than race. */
export const LEVELS = [1, 3, 5, 8, 11, 14, 18, 22, 27, 32];
export const xpFor = (level: number) => Math.round(220 * (level - 1) ** 1.45);
const saved = (() => { try { const s = JSON.parse(localStorage.getItem("career") ?? "{}") as { xp?: unknown; wins?: unknown }; return { xp: typeof s.xp === "number" && s.xp >= 0 ? s.xp : 0, wins: Array.isArray(s.wins) ? s.wins.filter((n): n is number => Number.isInteger(n)) : [] }; } catch { return { xp: 0, wins: [] as number[] }; } })();
export const career = {
  xp: saved.xp, wins: new Set<number>(saved.wins),
  get level() { let l = 1; while (this.xp >= xpFor(l + 1)) l++; return l; },
  /** share of the way to the next level */
  get part() { const l = this.level; return (this.xp - xpFor(l)) / (xpFor(l + 1) - xpFor(l)); },
  /** Winning race n opens car n + 1. */
  open(car: number) { return car === 0 || this.level >= LEVELS[car] || this.wins.has(car - 1); },
  /** Adds experience. Gives back what it opened, to tell the driver. */
  earn(xp: number, win = -1) {
    const level = this.level, had = GARAGE.map((_, i) => this.open(i)); this.xp += xp; if (win >= 0) this.wins.add(win); this.save();
    return { level: this.level > level ? this.level : 0, cars: GARAGE.filter((_, i) => !had[i] && this.open(i)).map((c) => c.name) };
  },
  save() { localStorage.setItem("career", JSON.stringify({ xp: Math.round(this.xp), wins: [...this.wins] })); },
};
