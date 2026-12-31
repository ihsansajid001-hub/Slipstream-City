import type { CarState, ClientMsg, RoomInfo, ServerMsg } from "../shared/protocol.ts";

const DELAY = 120; // show other cars slightly in the past, so there is always a next position to move to

export interface Remote { x: number; z: number; h: number; v: number; st: number; f: number; progress: number }

export class Net {
  room: RoomInfo | null = null;
  id = 0; ping = 0;
  onRoom = (_: RoomInfo) => {};
  onFix = (_x: number, _z: number, _h: number) => {};
  onCars = (_id: number, _c: number[][]) => {};
  onClose = (_: string) => {};
  private ws: WebSocket | null = null;
  private offset = 0; private bestPing = Infinity; private timer = 0;
  private snaps: { n: number; c: Map<number, CarState> }[] = [];

  /** The server's clock, estimated from the quickest ping. */
  now() { return Date.now() + this.offset; }

  connect(name: string, opts: { color?: number; car?: number; room?: string; create?: boolean; roam?: boolean }) {
    this.leave();
    this.room = null; this.snaps = []; this.bestPing = Infinity;
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
    this.ws = ws;
    let reason = "";
    ws.onopen = () => { this.send({ t: "join", name, ...opts }); };
    ws.onmessage = (e) => {
      const m: ServerMsg = JSON.parse(e.data);
      if (m.t === "welcome") {
        this.id = m.id; this.offset = m.now - Date.now();
        this.room = m.room; this.onRoom(m.room);
        const ping = () => this.send({ t: "ping", c: performance.now() });
        ping(); clearInterval(this.timer); this.timer = window.setInterval(ping, 2000);
      } else if (m.t === "room") {
        if (m.room.phase === "countdown" && this.room?.phase !== "countdown") this.snaps = [];
        this.room = m.room; this.onRoom(m.room);
      } else if (m.t === "w") {
        this.snaps.push({ n: m.n, c: new Map(m.c.map((c) => [c[0], c])) });
        if (this.snaps.length > 30) this.snaps.shift();
      } else if (m.t === "cars") this.onCars(m.id, m.c);
      else if (m.t === "fix") this.onFix(m.x, m.z, m.h);
      else if (m.t === "pong") {
        this.ping = performance.now() - m.c;
        if (this.ping < this.bestPing) { this.bestPing = this.ping; this.offset = m.n + this.ping / 2 - Date.now(); }
      } else if (m.t === "error") reason = m.msg;
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      clearInterval(this.timer); this.ws = null; this.room = null;
      this.onClose(reason || "Lost the connection to the race server. Check your internet and join again.");
    };
  }

  leave() { const ws = this.ws; this.ws = null; this.room = null; clearInterval(this.timer); ws?.close(); }
  send(m: ClientMsg) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }

  /** Latest progress the server has for each car. */
  latest() { return this.snaps.at(-1)?.c; }

  remote(id: number): Remote | null {
    const t = this.now() - DELAY;
    let i = this.snaps.length - 1;
    while (i > 0 && this.snaps[i].n > t) i--;
    const a = this.snaps[i]?.c.get(id), next = this.snaps[i + 1], b = next?.c.get(id);
    if (!a) return b ? { x: b[1], z: b[2], h: b[3], v: b[4], st: b[5], f: b[6], progress: b[7] } : null;
    if (!b) {
      // packets are late: carry on straight for a moment
      const dt = Math.max(0, Math.min(0.25, (t - this.snaps[i].n) / 1000));
      return { x: a[1] + Math.sin(a[3]) * a[4] * dt, z: a[2] + Math.cos(a[3]) * a[4] * dt, h: a[3], v: a[4], st: a[5], f: a[6], progress: a[7] };
    }
    const k = Math.max(0, Math.min(1, (t - this.snaps[i].n) / (next.n - this.snaps[i].n)));
    const mix = (j: number) => a[j] + (b[j] - a[j]) * k;
    const dh = Math.atan2(Math.sin(b[3] - a[3]), Math.cos(b[3] - a[3]));
    return { x: mix(1), z: mix(2), h: a[3] + dh * k, v: mix(4), st: mix(5), f: b[6], progress: this.room?.skip !== undefined ? b[7] : mix(7) };
  }
}
