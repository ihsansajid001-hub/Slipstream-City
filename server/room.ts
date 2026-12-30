import type { WebSocket } from "ws";
import { at, deltaS, gridSlot, LENGTH, nearest, WALL } from "../shared/track.ts";
import { CARS, carAt, drag, engine, G } from "../shared/cars.ts";
import {
  BOOST_SPEED, COLORS, LAPS, MAX_PLAYERS, MIN_CARS,
  type CarState, type ClientMsg, type Phase, type PlayerInfo, type RoomInfo, type ServerMsg,
} from "../shared/protocol.ts";

const RACE_LAPS = Number(process.env.RACE_LAPS ?? LAPS);
const LOBBY_MS = Number(process.env.LOBBY_MS ?? 12_000);
const COUNTDOWN_MS = 4_500;
const GRACE_MS = 45_000; // time left for the rest once the first person finishes
const RESULTS_MS = 12_000;
const MAX_RACE_MS = 10 * 60_000;
const BOT_NAMES = ["Marlin", "Petrel", "Kestrel", "Sable", "Onyx", "Juno", "Vesper"];
/** About two races in five are wet. RAIN=1 or RAIN=0 fixes it for testing. */
const forecast = () => (process.env.RAIN ? process.env.RAIN === "1" : Math.random() < 0.4);

interface Car extends PlayerInfo {
  ws: WebSocket | null;
  x: number; z: number; h: number; v: number; st: number; f: number;
  hint: number; progress: number; lapAt: number; lapsDone: number;
  budget: number; heard: number; skill: number; lat: number;
}

export class Room {
  code: string; open: boolean;
  phase: Phase = "lobby";
  cars: Car[] = [];
  host = 0;
  until: number | null = null;
  startAt = 0;
  rain = forecast();
  private nextId = 1;

  constructor(code: string, open: boolean) { this.code = code; this.open = open; }

  get humans() { return this.cars.filter((c) => !c.bot); }
  get full() { return this.humans.length >= MAX_PLAYERS; }

  info(): RoomInfo {
    return {
      code: this.code, open: this.open, phase: this.phase, host: this.host, until: this.until, startAt: this.startAt, rain: this.rain,
      players: this.cars.map(({ id, name, color, car, slot, bot, waiting, finish, best }) => ({ id, name, color, car, slot, bot, waiting, finish, best })),
    };
  }

  private send(c: Car, m: ServerMsg) { if (c.ws?.readyState === 1) c.ws.send(JSON.stringify(m)); }
  private all(m: ServerMsg) {
    const text = JSON.stringify(m);
    // skip a stalled connection rather than queueing for it without limit
    for (const c of this.cars) if (c.ws?.readyState === 1 && (m.t !== "w" || c.ws.bufferedAmount < 65536)) c.ws.send(text);
  }
  private announce() { this.all({ t: "room", room: this.info() }); }

  /** Gives the colour asked for if nobody has it, otherwise the first free one. */
  private add(ws: WebSocket | null, name: string, wanted = -1, model = Math.floor(Math.random() * CARS.length)) {
    const used = new Set(this.cars.map((c) => c.color));
    const color = COLORS.findIndex((_, i) => (i === wanted || !(wanted in COLORS) || used.has(wanted)) && !used.has(i));
    const car: Car = {
      id: this.nextId++, name, color: Math.max(0, color), car: model, slot: this.cars.length, bot: !ws, waiting: false, finish: null, best: null,
      ws, x: 0, z: 0, h: 0, v: 0, st: 0, f: 0, hint: 0, progress: 0, lapAt: 0, lapsDone: 0, budget: 0, heard: 0, lat: 0,
      skill: 0.9 + Math.random() * 0.1,
    };
    this.cars.push(car);
    this.place(car);
    return car;
  }

  private place(c: Car) {
    const g = gridSlot(c.slot);
    Object.assign(c, { x: g.x, z: g.z, h: Math.atan2(g.tx, g.tz), v: 0, st: 0, f: 0, hint: g.i, progress: g.progress, lapsDone: 0, lapAt: 0, finish: null, best: null, budget: 10, lat: c.slot % 2 ? 3.4 : -3.4 });
  }

  join(ws: WebSocket, name: string, color?: number, model?: number) {
    const lobby = this.phase === "lobby";
    // people come before computer drivers when the grid is full
    if (this.cars.length >= MAX_PLAYERS) this.cars.splice(this.cars.findIndex((c) => c.bot), 1);
    const car = this.add(ws, name, Number.isInteger(color) ? color : -1, Number.isInteger(model) && model! in CARS ? model : 0);
    car.waiting = !lobby;
    if (!this.host) this.host = car.id;
    if (lobby && this.open && !this.until) this.until = Date.now() + LOBBY_MS;
    this.send(car, { t: "welcome", id: car.id, now: Date.now(), room: this.info() });
    this.announce();
    return car.id;
  }

  leave(id: number) {
    this.cars = this.cars.filter((c) => c.id !== id);
    if (this.host === id) this.host = this.humans[0]?.id ?? 0;
    this.announce();
  }

  start(id: number) { if (id === this.host && this.phase === "lobby") this.countdown(); }

  private countdown() {
    this.cars = this.humans;
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    while (this.cars.length < MIN_CARS) this.add(null, names.pop()!);
    // shuffle the grid
    const slots = this.cars.map((_, i) => i).sort(() => Math.random() - 0.5);
    this.cars.forEach((c, i) => { c.slot = slots[i]; c.waiting = false; this.place(c); });
    this.phase = "countdown";
    this.startAt = Date.now() + COUNTDOWN_MS;
    this.until = this.startAt;
    this.announce();
  }

  message(id: number, m: ClientMsg) {
    const c = this.cars.find((p) => p.id === id);
    if (!c) return;
    if (m.t === "start") this.start(id);
    else if (m.t === "ping" && Number.isFinite(m.c)) this.send(c, { t: "pong", c: m.c, n: Date.now() });
    else if (m.t === "s") this.move(c, m);
  }

  /** The browser drives its own car, so check each move could really have happened. */
  private move(c: Car, m: Extract<ClientMsg, { t: "s" }>) {
    if (this.phase !== "racing" || c.waiting) return;
    if (![m.x, m.z, m.h, m.v, m.st, m.f].every(Number.isFinite)) return;
    const now = Date.now();
    c.budget = Math.min(c.budget + ((now - c.heard) / 1000) * BOOST_SPEED * 1.15, BOOST_SPEED * 1.5);
    c.heard = now;
    const moved = Math.hypot(m.x - c.x, m.z - c.z);
    const n = nearest(m.x, m.z, c.hint, 80);
    if (moved > c.budget || Math.abs(n.lat) > WALL + 1.5 || n.dist > WALL + 1.5) {
      this.send(c, { t: "fix", x: c.x, z: c.z, h: c.h });
      return;
    }
    c.budget -= moved;
    this.advance(c, n.i, n.s);
    c.lat = n.lat; c.x = m.x; c.z = m.z; c.h = m.h % (Math.PI * 2);
    c.v = Math.max(-20, Math.min(BOOST_SPEED * 1.1, m.v)); c.st = Math.max(-1, Math.min(1, m.st)); c.f = m.f & 7;
  }

  private advance(c: Car, hint: number, s: number) {
    c.progress += deltaS(c.progress, s);
    c.hint = hint;
    const laps = Math.floor(c.progress / LENGTH);
    if (laps > c.lapsDone && c.finish === null) {
      const now = Date.now() - this.startAt, lap = now - c.lapAt;
      c.lapsDone = laps; c.lapAt = now;
      c.best = c.best === null ? lap : Math.min(c.best, lap);
      if (laps >= RACE_LAPS) {
        c.finish = now;
        if (!c.bot && (!this.until || this.until > Date.now() + GRACE_MS)) this.until = Date.now() + GRACE_MS;
      }
      this.announce();
    }
  }

  /** Keeps races close: a little quicker when behind the leading person, a little slower when ahead. */
  private chase(c: Car) {
    const lead = Math.max(...this.humans.filter((h) => !h.waiting && h.finish === null).map((h) => h.progress));
    return Number.isFinite(lead) ? 1 + Math.max(-0.22, Math.min(0.18, (lead - c.progress) / 900)) : 1;
  }

  private drive(c: Car, dt: number) {
    // the same grip, power and braking as a person in this car
    const spec = carAt(c.car), grip = spec.grip * (this.rain && !at(c.progress).tunnel ? spec.wet : 1), chase = this.chase(c);
    let limit = 99;
    for (let d = 0; d < 130; d += 5) limit = Math.min(limit, Math.sqrt((grip * G * 0.85) / Math.max(1e-4, Math.abs(at(c.progress + d).curv)) + 2 * grip * G * 0.6 * d));
    const target = c.finish !== null ? 18 : Math.min(BOOST_SPEED * 0.95, limit * c.skill * Math.min(1.12, chase));
    // when behind the leader, use some boost
    const pull = (engine(spec, c.v, grip) - drag(spec, c.v)) / spec.mass + Math.max(0, chase - 1) * 45;
    c.v += Math.max(-grip * G * 0.75 * dt, Math.min(pull * c.skill * Math.min(1, chase) * dt, target - c.v));
    const here = at(c.progress);
    let line = c.progress < 40 ? c.lat : Math.max(-5, Math.min(5, here.curv * 260 + Math.sin(c.progress / 90 + c.id * 2.1) * 2.2));
    for (const o of this.cars) {
      if (o === c || o.waiting) continue;
      const gap = deltaS(c.progress, o.progress), beside = c.lat - o.lat;
      // pull out to pass a slower car, and leave room when side by side
      if (gap > -5 && gap < 9 + Math.max(0, c.v - o.v) * 1.2 && Math.abs(line - o.lat) < 2.8) {
        const side = Math.abs(beside) > 0.4 ? Math.sign(beside) : o.lat > 0 ? -1 : 1;
        line = o.lat + side * 2.9;
        if (Math.abs(line) > 6) line = Math.abs(gap) < 5 ? Math.sign(line) * 6 : o.lat - side * 2.9;
      }
    }
    const shift = 4.5 * dt * Math.min(1, c.v / 12);
    c.lat += Math.max(-shift, Math.min(shift, line - c.lat));
    const p = at(c.progress + c.v * dt, c.lat);
    if (c.v > 0.5) {
      const h = Math.atan2(p.x - c.x, p.z - c.z);
      c.h += Math.atan2(Math.sin(h - c.h), Math.cos(h - c.h)) * Math.min(1, dt * 12);
    }
    c.st = Math.max(-1, Math.min(1, here.curv * 40));
    c.x = p.x; c.z = p.z; c.f = target < c.v - 2 ? 4 : 0;
    this.advance(c, p.i, p.s);
  }

  tick(dt: number) {
    const now = Date.now();
    if (this.phase === "lobby") {
      if (this.until && now >= this.until) this.countdown();
      return;
    }
    if (this.phase === "countdown" && now >= this.startAt) {
      this.phase = "racing";
      this.until = this.startAt + MAX_RACE_MS;
      for (const c of this.cars) { c.heard = now; }
      this.announce();
    }
    if (this.phase === "racing") {
      for (const c of this.cars) if (c.bot) this.drive(c, dt);
      const racing = this.humans.filter((c) => !c.waiting);
      if (!racing.length || racing.every((c) => c.finish !== null) || now >= this.until!) {
        this.phase = "results";
        this.until = now + RESULTS_MS;
        this.announce();
      }
    } else if (this.phase === "results") {
      for (const c of this.cars) if (c.bot) this.drive(c, dt);
      if (now >= this.until!) {
        this.phase = "lobby";
        this.rain = forecast();
        this.cars = this.humans;
        this.cars.forEach((c, i) => { c.slot = i; c.waiting = false; this.place(c); });
        this.until = this.open ? now + LOBBY_MS : null;
        this.announce();
        return;
      }
    }
    const r = (v: number, k = 100) => Math.round(v * k) / k;
    this.all({
      t: "w", n: now,
      c: this.cars.filter((c) => !c.waiting).map((c): CarState => [c.id, r(c.x), r(c.z), r(c.h, 1000), r(c.v), r(c.st), c.f, r(c.progress, 10)]),
    });
  }
}
