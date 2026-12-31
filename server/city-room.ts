import type { WebSocket } from "ws";
import { CITY_SPEED, FINISHES, GARAGE, PAINTS } from "../shared/garage.ts";
import { ground, spawn, touch } from "../shared/city.ts";
import { copId, JOIN_MS, MAX_PLAYERS, SIREN, type CarState, type ClientMsg, type Phase, type RoomInfo, type ServerMsg, type SharedRace } from "../shared/protocol.ts";

interface Driver { id: number; ws: WebSocket; name: string; color: number; car: number; slot: number; x: number; y: number; z: number; h: number; v: number; st: number; f: number; budget: number; heard: number; dents: number; cops: CarState[]; passed: number; told: number }
const WAIT = Number(process.env.JOIN_MS ?? JOIN_MS), LONGEST = 8 * 60_000, GRACE = 45_000;

/** Free roam: people drive round the city together with no start or finish. */
export class CityRoom {
  readonly roam = true;
  code: string; open: boolean;
  phase: Phase = "racing";
  humans: Driver[] = [];
  private nextId = 1; private host = 0; private skip = 0;
  private race: SharedRace | null = null; private gates = 0; private ends = 0;

  constructor(code: string, open: boolean) { this.code = code; this.open = open; }
  get full() { return this.humans.length >= MAX_PLAYERS; }

  info(): RoomInfo {
    return {
      code: this.code, open: this.open, phase: this.phase, host: this.host, until: null, startAt: 0, rain: false, skip: this.skip, race: this.race,
      players: this.humans.map(({ id, name, color, car, slot }) => ({ id, name, color, car, slot, bot: false, waiting: false, finish: null, best: null })),
    };
  }
  private send(d: Driver, m: ServerMsg) { if (d.ws.readyState === 1) d.ws.send(JSON.stringify(m)); }
  private all(m: ServerMsg) {
    const text = JSON.stringify(m);
    for (const d of this.humans) if (d.ws.readyState === 1 && (m.t !== "w" || d.ws.bufferedAmount < 65536)) d.ws.send(text);
  }

  join(ws: WebSocket, name: string, color?: number, car?: number) {
    let slot = 0; while (this.humans.some((d) => d.slot === slot)) slot++;
    const d: Driver = {
      id: this.nextId++, ws, name, slot, ...spawn(slot), y: 0, v: 0, st: 0, f: 0, budget: 10, heard: Date.now(), dents: 0, cops: [], passed: 0, told: 0,
      color: Number.isInteger(color) && color! >= 0 && color! < PAINTS.length * FINISHES.length ? color! : 0, car: Number.isInteger(car) && car! in GARAGE ? car! : 0,
    };
    this.humans.push(d);
    this.host ||= d.id;
    this.send(d, { t: "welcome", id: d.id, now: Date.now(), room: this.info() });
    this.all({ t: "room", room: this.info() });
    return d.id;
  }
  leave(id: number) {
    this.humans = this.humans.filter((d) => d.id !== id);
    if (this.host === id) this.host = this.humans[0]?.id ?? 0;
    this.quit(id);
    this.all({ t: "room", room: this.info() });
  }

  message(id: number, m: ClientMsg) {
    const d = this.humans.find((p) => p.id === id);
    if (!d) return;
    if (m.t === "ping" && Number.isFinite(m.c)) this.send(d, { t: "pong", c: m.c, n: Date.now() });
    else if (m.t === "later" && id === this.host) { this.skip = (this.skip + 3) % 24; this.all({ t: "room", room: this.info() }); }
    else if (m.t === "race") this.setUp(d, m.id, m.gates);
    else if (m.t === "enter") this.enter(d);
    else if (m.t === "quit") { if (this.quit(id)) this.all({ t: "room", room: this.info() }); }
    else if (m.t === "gate") this.gate(d, m.g);
    else if (m.t === "cops") this.cops(d, m.u);
    else if (m.t === "cars") this.cars(d, m.c);
    else if (m.t === "home") { if (this.quit(id)) this.all({ t: "room", room: this.info() }); const s = spawn(d.slot); Object.assign(d, s, { y: 0, v: 0, budget: 10 }); this.send(d, { t: "fix", ...s }); }
    else if (m.t === "s") this.move(d, m);
  }
  /** The browser drives its own car, so check each move could really have happened. */
  private move(d: Driver, m: Extract<ClientMsg, { t: "s" }>) {
    if (![m.x, m.z, m.h, m.v, m.st, m.f].every(Number.isFinite)) return;
    const now = Date.now();
    d.budget = Math.min(d.budget + ((now - d.heard) / 1000) * CITY_SPEED * 1.15, CITY_SPEED * 1.5); d.heard = now;
    const moved = Math.hypot(m.x - d.x, m.z - d.z);
    const y = ground(m.x, m.z, d.y).y;
    if (moved > d.budget || (touch(m.x, m.z, 0.5, y)?.depth ?? 0) > 0.8) { this.send(d, { t: "fix", x: d.x, z: d.z, h: d.h }); return; }
    d.budget -= moved; d.y = y;
    d.x = m.x; d.z = m.z; d.h = m.h % (Math.PI * 2);
    d.v = Math.max(-20, Math.min(CITY_SPEED * 1.1, m.v)); d.st = Math.max(-1, Math.min(1, m.st)); d.f = m.f & 7; d.dents = Number.isInteger(m.d) ? m.d! & 0xffff : 0;
  }

  // ---------- racing together ----------
  private setUp(d: Driver, id: number, gates: number) {
    if (this.race || !Number.isInteger(id) || id < 0 || id > 99 || !Number.isInteger(gates) || gates < 3 || gates > 99) return;
    this.race = { id, by: d.id, startAt: Date.now() + WAIT, racers: [{ id: d.id, gate: 0, finish: null }] }; this.gates = gates; this.ends = this.race.startAt + LONGEST; d.passed = 0;
    this.all({ t: "room", room: this.info() });
  }
  /** Lines a driver up beside or behind the one who started the race. */
  private enter(d: Driver) {
    const r = this.race, lead = this.humans.find((h) => h.id === r?.by); if (!r || !lead || Date.now() > r.startAt - 500 || r.racers.some((p) => p.id === d.id)) return;
    const taken = this.humans.filter((h) => h !== d && r.racers.some((p) => p.id === h.id)), hx = Math.sin(lead.h), hz = Math.cos(lead.h); let spot = { x: lead.x - hx * 6, z: lead.z - hz * 6 };
    look: for (let row = 0; row < 6; row++) for (const side of [3.2, -3.2, 0]) { const x = lead.x - hx * row * 6 - hz * side, z = lead.z - hz * row * 6 + hx * side; if (touch(x, z, 1.3, ground(x, z, lead.y).y) || taken.some((h) => Math.hypot(h.x - x, h.z - z) < 3)) continue; spot = { x, z }; break look; }
    r.racers.push({ id: d.id, gate: 0, finish: null }); Object.assign(d, spot, { h: lead.h, y: lead.y, v: 0, budget: 10, passed: 0 });
    this.send(d, { t: "fix", x: spot.x, z: spot.z, h: lead.h }); this.all({ t: "room", room: this.info() });
  }
  private quit(id: number) {
    const r = this.race; if (!r?.racers.some((p) => p.id === id)) return false;
    r.racers = r.racers.filter((p) => p.id !== id); if (!r.racers.length || (r.by === id && Date.now() < r.startAt)) this.race = null; return true;
  }
  /** Gates count in order, and no faster than a car could reach them. */
  private gate(d: Driver, g: number) {
    const r = this.race, p = r?.racers.find((q) => q.id === d.id), now = Date.now(); if (!r || !p || p.finish !== null || now < r.startAt || g !== p.gate + 1 || now - Math.max(d.passed, r.startAt) < 700) return;
    p.gate = g; d.passed = now; if (g >= this.gates) { p.finish = now - r.startAt; this.ends = Math.min(this.ends, now + GRACE); }
    this.all({ t: "room", room: this.info() });
  }
  /** Passes on what the traffic near one driver is doing, so everybody sees the same jam and the same crash. */
  private cars(d: Driver, c: unknown) {
    const now = Date.now(); if (now - d.told < 150 || !Array.isArray(c) || c.length > 40 || !c.every((r) => Array.isArray(r) && r.length === 6 && r.every(Number.isFinite) && Number.isInteger(r[0]) && r[0] >= 0)) return;
    d.told = now; for (const o of this.humans) if (o !== d && o.ws.bufferedAmount < 65536 && Math.hypot(o.x - d.x, o.z - d.z) < 700) this.send(o, { t: "cars", id: d.id, c });
  }
  private cops(d: Driver, u: unknown) {
    if (!Array.isArray(u) || u.length > 5) return;
    d.cops = u.filter((c): c is number[] => Array.isArray(c) && c.length === 6 && c.every(Number.isFinite) && Number.isInteger(c[0]) && c[0] >= 0 && c[0] < 10 && Math.hypot(c[1] - d.x, c[2] - d.z) < 450).map((c) => [copId(d.id, c[0]), c[1], c[2], c[3] % (Math.PI * 2), Math.max(-20, Math.min(CITY_SPEED, c[4])), 0, c[5] ? SIREN : 0, 0]);
  }

  tick() {
    const race = this.race, now = Date.now();
    // over when everyone is in, when time is up, or when nobody joined and the starter races the computer instead
    if (race && (now > this.ends || race.racers.every((p) => p.finish !== null) || (now >= race.startAt - 400 && now < race.startAt && race.racers.length < 2))) { this.race = null; this.all({ t: "room", room: this.info() }); }
    const r = (v: number, k = 100) => Math.round(v * k) / k;
    this.all({ t: "w", n: Date.now(), c: this.humans.map((d): CarState => [d.id, r(d.x), r(d.z), r(d.h, 1000), r(d.v), r(d.st), d.f, d.dents]).concat(this.humans.flatMap((d) => d.cops)) });
  }
}
