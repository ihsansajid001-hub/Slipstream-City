import type { WebSocket } from "ws";
import { CITY_SPEED, GARAGE } from "../shared/garage.ts";
import { ground, spawn, touch } from "../shared/city.ts";
import { COLORS, MAX_PLAYERS, type CarState, type ClientMsg, type Phase, type RoomInfo, type ServerMsg } from "../shared/protocol.ts";

interface Driver { id: number; ws: WebSocket; name: string; color: number; car: number; slot: number; x: number; y: number; z: number; h: number; v: number; st: number; f: number; budget: number; heard: number; dents: number }

/** Free roam: people drive round the city together with no start or finish. */
export class CityRoom {
  readonly roam = true;
  code: string; open: boolean;
  phase: Phase = "racing";
  humans: Driver[] = [];
  private nextId = 1; private host = 0; private skip = 0;

  constructor(code: string, open: boolean) { this.code = code; this.open = open; }
  get full() { return this.humans.length >= MAX_PLAYERS; }

  info(): RoomInfo {
    return {
      code: this.code, open: this.open, phase: this.phase, host: this.host, until: null, startAt: 0, rain: false, skip: this.skip,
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
      id: this.nextId++, ws, name, slot, ...spawn(slot), y: 0, v: 0, st: 0, f: 0, budget: 10, heard: Date.now(), dents: 0,
      color: Number.isInteger(color) && color! in COLORS ? color! : 0, car: Number.isInteger(car) && car! in GARAGE ? car! : 0,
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
    this.all({ t: "room", room: this.info() });
  }

  message(id: number, m: ClientMsg) {
    const d = this.humans.find((p) => p.id === id);
    if (!d) return;
    if (m.t === "ping" && Number.isFinite(m.c)) this.send(d, { t: "pong", c: m.c, n: Date.now() });
    else if (m.t === "later" && id === this.host) { this.skip = (this.skip + 3) % 24; this.all({ t: "room", room: this.info() }); }
    else if (m.t === "home") { const s = spawn(d.slot); Object.assign(d, s, { y: 0, v: 0, budget: 10 }); this.send(d, { t: "fix", ...s }); }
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

  tick() {
    const r = (v: number, k = 100) => Math.round(v * k) / k;
    this.all({ t: "w", n: Date.now(), c: this.humans.map((d): CarState => [d.id, r(d.x), r(d.z), r(d.h, 1000), r(d.v), r(d.st), d.f, d.dents]) });
  }
}
