// Everything that moves besides the players: everyday traffic, police and race rivals.
import * as THREE from "three";
import { ground, HALF_X, HALF_Z, touch, traffic, trafficAt } from "../../shared/city.ts";
import { GARAGE } from "../../shared/garage.ts";
import { around, closest, nodes, route, type Way } from "../../shared/nav.ts";
import { type Body, type CarPhysics } from "../car-physics.ts";
import type { SharedRace } from "../../shared/protocol.ts";
import { career } from "./career.ts";
import { CityCar } from "./cars.ts";
import type { Moving } from "./crowd.ts";
import { line, Pilot, type Line } from "./pilot.ts";


interface Loose { x: number; y: number; z: number; h: number; vx: number; vz: number; spin: number; age: number }
interface Unit { k: number; pilot: Pilot; model: CityCar; chasing: boolean; plan: number; goal: number; y: number }
interface Rival { pilot: Pilot; model: CityCar; skill: number; done: number; name: string }
export interface Race { id: number; name: string; laps: string; x: number; z: number; h: number; line: Line; gates: number[]; rivals: number }
export interface Notice { text: string; ms: number }

// ---------- the nine races, each longer and against faster cars ----------
const NAMES = ["Ampang Sprint", "Kampung Dash", "Twin Towers Run", "Bukit Bintang Night", "Sultan Ismail Charge", "Chinatown Chase", "Tun Razak Express", "Golden Triangle", "King of KL"];
function plan(): Race[] {
  const out: Race[] = []; let seed = 77; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, flat = (n: number) => nodes[n].y < 0.4 && nodes[n].c <= 3 && nodes[n].w > 7;
  const clear = (l: Line) => l.x.every((x, i) => !touch(x, l.z[i], 2, ground(x, l.z[i], 0).y));
  for (let i = 0; i < NAMES.length; i++) for (let tries = 0; tries < 90; tries++) {
    const cx = i ? (rnd() - 0.5) * HALF_X * 1.3 : 330, cz = i ? (rnd() - 0.5) * HALF_Z * 1.3 : -800, pick = (x: number, z: number, r: number) => { const l = around(x, z, r).filter(flat); return l.length ? l[Math.floor(rnd() * l.length)] : -1; };
    const start = pick(cx, cz, i ? 260 : 170); if (start < 0 || out.some((r) => Math.hypot(r.x - nodes[start].x, r.z - nodes[start].z) < 220)) continue;
    const far = 620 + i * 90, a = rnd() * 6.283, mid = pick(nodes[start].x + Math.cos(a) * far, nodes[start].z + Math.sin(a) * far, 260), b = a + 1.2 + rnd(), end = mid < 0 ? -1 : pick(nodes[mid].x + Math.cos(b) * far, nodes[mid].z + Math.sin(b) * far, 260); if (end < 0) continue;
    const p = route(start, mid), q = route(mid, end); if (!p || !q) continue; const way: Way[] = [...p, ...q.slice(1)]; if (new Set(way.map((w) => `${w[0]},${w[1]}`)).size < way.length || way.some((w) => w[2] > 0.6)) continue; // no doubling back, no flyovers
    const l = line(way); if (l.length < 1100 + i * 160 || l.length > 2300 + i * 320 || !clear(l)) continue;
    const gates: number[] = []; for (let s = 170; s < l.length - 90; s += 170) gates.push(l.s.findIndex((v) => v >= s)); gates.push(l.x.length - 1);
    out.push({ id: i, name: NAMES[i], laps: `${(l.length / 1000).toFixed(1)} km`, x: l.x[1], z: l.z[1], h: Math.atan2(l.x[3] - l.x[1], l.z[3] - l.z[1]), line: l, gates, rivals: i < 3 ? 2 : 3 }); break;
  }
  return out;
}
export const races = plan();
const DRIVERS = ["Zara", "Hakim", "Mei Ling", "Arjun", "Farid", "Siti", "Kelvin", "Priya", "Danial", "Wei"];

export class Life extends THREE.Group {
  moving: Moving[] = []; bodies: (Body & { traffic?: number; unit?: Unit })[] = [];
  // police
  heat = 0; private units: Unit[] = []; private chase = 0; private hidden = 0; private held = 0; private patrol = 4; private peace = 0; private lost = 0; /** 0 to 1 while nearly caught, and while nearly away */ caught = 0; away = 0;
  // race
  race: Race | null = null; count = 0; clock = 0; gate = 0; place = 1; private field: Rival[] = []; private over = 0;
  near: Race | null = null; /** set while racing other people */ shared: SharedRace | null = null; private mine = 0; private told = 0; private ask = 0;
  /** says to the server that a gate is passed */ onGate = (_: number) => {}; notices: Notice[] = [];
  private loose = new Map<number, Loose>(); private close: number[] = []; private scan = 0; private meter = 0; private marks: THREE.Mesh[] = []; private gateMesh: THREE.Mesh;
  private blue!: THREE.ShaderMaterial;
  constructor() {
    super();
    const glow = (r: number, g: number, b: number) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(r, g, b) } }, vertexShader: "varying float vY,vFar; void main(){ vY=uv.y; vec4 p=modelViewMatrix*vec4(position,1.); vFar=length((modelViewMatrix*vec4(0.,2.,0.,1.)).xyz); gl_Position=projectionMatrix*p; }", fragmentShader: "uniform vec3 c; varying float vY,vFar; void main(){ gl_FragColor=vec4(c*pow(1.-vY,2.2)*smoothstep(9.,24.,vFar),1.); }" });
    const ring = new THREE.CylinderGeometry(4.6, 4.6, 5, 40, 1, true).translate(0, 2.5, 0), blue = glow(0.1, 0.75, 0.9), gold = glow(0.9, 0.55, 0.08);
    this.blue = blue; for (const r of races) { const m = new THREE.Mesh(ring, career.wins.has(r.id) ? blue : gold); m.position.set(r.x, 0.05, r.z); this.marks.push(m); this.add(m); }
    this.gateMesh = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 9, 40, 1, true).translate(0, 4.5, 0), glow(0.1, 0.9, 0.55)); this.gateMesh.visible = false; this.add(this.gateMesh);
  }
  private say(text: string, ms = 2200) { this.notices.push({ text, ms }); }
  private earn(xp: number, win = -1, cash = 0) { const r = career.earn(xp, win, cash); if (cash) this.say(`RM ${cash} earned`, 1800); if (r.level) this.say(`Driver level ${r.level}`, 2600); for (const c of r.cars) this.say(`New car: ${c}`, 3600); }

  /** Everything solid that moves, for the player's car to bump into. Call once a frame before the player drives. */
  begin(x: number, z: number, seconds: number, dt: number, night: number) {
    if ((this.scan -= dt) < 0) { this.scan = 0.4; this.close = []; traffic.forEach((c, i) => { const p = this.loose.get(i) ?? trafficAt(c, seconds); if (Math.abs(p.x - x) < 330 && Math.abs(p.z - z) < 330) this.close.push(i); else this.loose.delete(i); }); }
    this.moving.length = 0; this.bodies.length = 0;
    for (const i of this.close) {
      const c = traffic[i], l = this.loose.get(i); let p: { x: number; y: number; z: number; h: number };
      if (l) {
        // knocked out of its lane: it slides to a stop, then drives on once you have left
        l.age += dt; const drag = Math.exp(-dt * 1.6); l.vx *= drag; l.vz *= drag; l.spin *= Math.exp(-dt * 2.2); const nx = l.x + l.vx * dt, nz = l.z + l.vz * dt, wall = touch(nx, nz, 1, l.y); if (wall) { l.vx *= -0.3; l.vz *= -0.3; } else { l.x = nx; l.z = nz; } l.h += l.spin * dt; p = l;
        if (Math.hypot(l.x - x, l.z - z) > 170 || l.age > 45) this.loose.delete(i); this.bodies.push({ x: l.x, z: l.z, vx: l.vx, vz: l.vz, traffic: i });
      } else {
        const q = trafficAt(c, seconds); p = q; const s = Math.sin(q.h), k = Math.cos(q.h); if (Math.abs(q.x - x) < 60 && Math.abs(q.z - z) < 60) { p = { ...q, y: ground(q.x, q.z, q.y).y }; this.bodies.push({ x: q.x, z: q.z, vx: s * q.v, vz: k * q.v, traffic: i }); }
      }
      this.moving.push({ x: p.x, y: p.y, z: p.z, h: p.h, model: c.model + i % 5, color: c.color, on: Math.min(1, night * 1.5) });
    }
    for (const u of this.units) this.bodies.push({ x: u.pilot.car.x, z: u.pilot.car.z, ...speedOf(u.pilot.car), unit: u });
    for (const r of this.field) this.bodies.push({ x: r.pilot.car.x, z: r.pilot.car.z, ...speedOf(r.pilot.car) });
    return this.bodies;
  }

  /** Police, rivals and rewards. Call once a frame after the player has driven. */
  update(me: CarPhysics, dt: number, look: THREE.Vector3) {
    const v = speedOf(me), speed = Math.hypot(v.vx, v.vz); let hitCop = false, hitCar = false;
    for (const b of this.bodies) {
      const d = Math.hypot(b.x - me.x, b.z - me.z); if (d > 2.75) continue; const rx = v.vx - (b.vx ?? 0), rz = v.vz - (b.vz ?? 0), rel = Math.hypot(rx, rz);
      if (b.unit && rel > 4) hitCop = true;
      if (b.traffic !== undefined && !this.loose.has(b.traffic)) { const p = this.moving.find((_, k) => this.close[k] === b.traffic)!, side = (b.z - me.z) * Math.sin(me.h) - (b.x - me.x) * Math.cos(me.h); this.loose.set(b.traffic, { x: b.x, y: p.y, z: b.z, h: p.h, vx: (b.vx ?? 0) * 0.5 + rx * 0.55, vz: (b.vz ?? 0) * 0.5 + rz * 0.55, spin: Math.max(-3, Math.min(3, side * rel * 0.06)), age: 0 }); if (rel > 5) hitCar = true; }
    }
    // miles on the clock, and more for driving fast
    this.meter += speed * dt * (speed > 27 ? 2 : 1); if (this.meter > 400) { this.meter -= 400; this.earn(8); }
    this.police(me, v, speed, dt, look, hitCop, hitCar); this.racing(me, dt);
    this.near = this.race ? null : races.find((r) => Math.hypot(r.x - me.x, r.z - me.z) < 7) ?? null;
    this.marks.forEach((m, i) => { m.visible = !this.race && Math.hypot(races[i].x - me.x, races[i].z - me.z) < 420; });
  }

  // ---------- police ----------
  private spawnUnit(me: CarPhysics, look: THREE.Vector3, chasing: boolean) {
    const near = chasing ? 90 : 130, far = chasing ? 210 : 260, list = around(me.x, me.z, far).filter((n) => { const q = nodes[n], dx = q.x - me.x, dz = q.z - me.z, d = Math.hypot(dx, dz); return d > near && q.c <= 4 && q.w > 6 && q.y < 0.5 && (d > 190 || (dx * look.x + dz * look.z) / d < 0.35) && !this.units.some((u) => Math.hypot(u.pilot.car.x - q.x, u.pilot.car.z - q.z) < 12); });
    if (!list.length) return; const n = nodes[list[Math.floor(Math.random() * list.length)]], to = nodes[n.e[0]?.to ?? 0], pilot = new Pilot(GARAGE[[2, 3, 4, 6, 7, 9][this.heat]]);
    pilot.car.set(n.x, n.z, Math.atan2(to.x - n.x, to.z - n.z), n.y); const model = new CityCar(0, "polis", "", true); this.add(model); let k = 0; while (this.units.some((u) => u.k === k)) k++; this.units.push({ k, pilot, model, chasing, plan: 0, goal: -1, y: n.y });
  }
  private drop(u: Unit) { u.model.dispose(); this.units.splice(this.units.indexOf(u), 1); }
  private police(me: CarPhysics, v: { vx: number; vz: number }, speed: number, dt: number, look: THREE.Vector3, hitCop: boolean, hitCar: boolean) {
    const cars = this.units.map((u) => ({ u, d: Math.hypot(u.pilot.car.x - me.x, u.pilot.car.z - me.z) })), first = cars.reduce((m, c) => Math.min(m, c.d), Infinity);
    if (!this.heat) {
      this.peace -= dt;
      if ((this.patrol -= dt) < 0) { this.patrol = 9; if (!this.units.length && !this.race) this.spawnUnit(me, look, false); }
      if (!this.race && this.peace <= 0 && (hitCop || (first < 65 && (speed > 95 / 3.6 || hitCar)))) { this.heat = 1; this.chase = this.hidden = this.held = this.lost = 0; for (const u of this.units) { u.chasing = true; u.plan = 0; } this.say(hitCop ? "You hit a police car. Get away!" : hitCar ? "The police saw that crash. Get away!" : "Speeding! The police are after you", 2600); }
    } else {
      this.chase += dt; const want = Math.min(4, 1 + this.heat); if (this.units.length < want && (this.lost -= dt) < 0) { this.lost = 2.5; this.spawnUnit(me, look, true); }
      const up = Math.min(5, 1 + Math.floor(this.chase / 38)); if (up > this.heat) { this.heat = up; this.say(`Heat ${up}`, 1400); }
      this.hidden = first > 110 ? this.hidden + dt : Math.max(0, this.hidden - dt * 3); this.held = speed < 3 && first < 9 ? this.held + dt : Math.max(0, this.held - dt * 1.5); this.away = this.hidden / (10 + this.heat * 3); this.caught = this.held / 3;
      if (this.caught >= 1) { const fine = career.fine(100 + this.heat * 80); this.say(fine ? `Busted. RM ${fine} fine` : "Busted", 3600); this.calm(); } else if (this.away >= 1) { this.say("You lost them", 2800); this.earn(60 + this.heat * 70, -1, 50 + this.heat * 90); this.calm(); }
    }
    for (const { u, d } of cars) {
      if (!this.units.includes(u)) continue; const c = u.pilot.car; u.plan -= dt;
      if (d > (u.chasing ? 330 : 380) || (u.pilot.stuck > 1.2 && d > 60 && look.x * (c.x - me.x) + look.z * (c.z - me.z) < 0)) { this.drop(u); continue; }
      const others: Body[] = [{ x: me.x, z: me.z, ...v }, ...this.bodies.filter((b) => b.unit !== u && Math.abs(b.x - c.x) < 45 && Math.abs(b.z - c.z) < 45)];
      if (u.chasing) {
        // straight at the driver when nothing is in between, otherwise through the streets
        const seen = d < 70 && Math.abs(c.y - me.y) < 2.5 && ![0.2, 0.4, 0.6, 0.8].some((f) => touch(c.x + (me.x - c.x) * f, c.z + (me.z - c.z) * f, 0.6, c.y)), lead = Math.min(0.8, d / 40);
        if (!seen && u.plan < 0) { u.plan = 1.4; const w = route(closest(c.x, c.z, c.y), closest(me.x + v.vx, me.z + v.vz, me.y)); if (w && w.length > 1) { const l = line(w, 2.8, 0.6); u.pilot.follow(l, start(l, c.x, c.z)); } }
        u.pilot.drive(dt, others, seen ? { aim: { x: me.x + v.vx * lead, z: me.z + v.vz * lead, v: d < 9 && speed < 4 ? 2 : speed + 4 + d * 0.45 }, boost: d > 25 } : { push: 1.1, boost: true });
      } else {
        if (u.plan < 0 || !u.pilot.line || u.pilot.line.length - u.pilot.s < 20) { u.plan = 60; const l2 = around(c.x, c.z, 700).filter((n) => nodes[n].c <= 3 && Math.hypot(nodes[n].x - c.x, nodes[n].z - c.z) > 300), w = l2.length ? route(closest(c.x, c.z, c.y), l2[Math.floor(Math.random() * l2.length)]) : null; if (w && w.length > 1) { const l = line(w); u.pilot.follow(l, start(l, c.x, c.z)); } }
        u.pilot.drive(dt, others, { limit: 12.5 });
      }
      show(u.pilot, u.model, dt, u.chasing); u.model.visible = d < 260;
    }
  }
  private calm() { this.heat = 0; this.caught = this.away = this.held = this.hidden = 0; this.patrol = 25; this.peace = 14; for (const u of [...this.units]) { u.chasing = false; u.plan = 0; } }

  // ---------- races ----------
  /** Starts the race whose marker the car is on. */
  startRace(me: CarPhysics, r = this.near) {
    if (!r || this.race) return; if (this.heat) { this.say("Lose the police first"); return; } this.race = r; this.count = 3.6; this.clock = 0; this.gate = 0; this.over = 0; this.place = r.rivals + 1; for (const u of [...this.units]) this.drop(u);
    for (let i = 0; i < r.rivals; i++) {
      // the grid is ahead of the marker, two by two
      const k = Math.min(r.line.x.length - 2, 2 + Math.floor(i / 2) * 2), hx = r.line.x[k + 1] - r.line.x[k], hz = r.line.z[k + 1] - r.line.z[k], l = Math.hypot(hx, hz) || 1, side = i % 2 ? 1.9 : -1.9, x = r.line.x[k] - (hz / l) * side, z = r.line.z[k] + (hx / l) * side, car = Math.min(9, Math.max(0, r.id + (i === 0 ? 1 : i === 1 ? 0 : 1)));
      const pilot = new Pilot(GARAGE[car]); pilot.car.set(x, z, Math.atan2(hx, hz), ground(x, z, 0).y); pilot.follow(r.line, k); const name = DRIVERS[(r.id * 3 + i) % DRIVERS.length], model = new CityCar((r.id + i * 3 + 1) % 8, GARAGE[car].id, name); this.add(model); this.field.push({ pilot, model, name, done: 0, skill: 0.86 + r.id * 0.018 - i * 0.05 }); show(pilot, model, 0, false);
    }
    me.vf = me.vl = 0; this.say(`${r.name}, ${r.laps}`, 1500);
  }
  /** Lines up for, follows and ends a race against other people, as the server tells it. */
  sync(s: SharedRace | null, id: number, me: CarPhysics, now: number) {
    const mine = s?.racers.find((p) => p.id === id);
    if (s && mine) {
      if (!this.shared) { this.stopRace(); for (const u of [...this.units]) this.drop(u); this.calm(); this.race = races[s.id] ?? null; if (!this.race) return; this.count = Math.max(0.01, (s.startAt - now) / 1000); this.clock = this.gate = this.over = 0; this.told = 0; this.say(`${this.race.name}, ${this.race.laps}`, 1500); }
      this.shared = s; this.mine = id;
      if (mine.finish !== null && !this.told && this.race) { this.told = 1; const place = s.racers.filter((p) => p.finish !== null && p.finish <= mine.finish!).length, r = this.race; this.place = place; if (place === 1) this.won(r); else { this.say(`Finished ${place} of ${s.racers.length}`, 3000); this.earn(90 + r.id * 25, -1, 120 + r.id * 50); } }
    } else if (this.shared) {
      // nobody joined: race the computer drivers instead
      const r = this.race, alone = this.shared.racers.length < 2 && this.count > 0; this.shared = null; if (r && alone) { this.stopRace(); this.startRace(me, r); } else if (this.told) this.over = 3; else this.stopRace(this.clock > 5 ? "Race over" : "The race was called off");
    }
  }
  get racers() { return this.shared ? this.shared.racers.length : (this.race?.rivals ?? 0) + 1; }
  /** The police cars, for the server to show to everyone. */
  copList() { return this.units.map((u) => { const c = u.pilot.car; return [u.k, +c.x.toFixed(2), +c.z.toFixed(2), +(c.h % 6.2832).toFixed(3), +c.vf.toFixed(1), u.chasing ? 1 : 0]; }); }
  /** `where` gives the place of another player, to rank people between two gates. */
  where = (_: number): { x: number; z: number } | null => null;
  private won(r: Race) { const again = career.wins.has(r.id); this.say(`You won ${r.name}`, 3200); this.earn(again ? 120 + r.id * 40 : 300 + r.id * 130, r.id, again ? 200 + r.id * 90 : 500 + r.id * 300); this.marks[r.id].material = this.blue; }
  stopRace(why = "") { this.shared = null; if (!this.race) return; for (const r of this.field) r.model.dispose(); this.field = []; this.race = null; this.count = 0; this.gateMesh.visible = false; if (why) this.say(why); }
  get waiting() { return !!this.race && this.count > 0; }
  private racing(me: CarPhysics, dt: number) {
    const r = this.race; if (!r) return; const l = r.line;
    if (this.count > 0) { const was = Math.ceil(this.count); this.count -= dt; const now = Math.ceil(this.count); if (now !== was && now < 4) this.say(now > 0 ? String(now) : "Go", now > 0 ? 850 : 900); for (const f of this.field) show(f.pilot, f.model, dt, false); return; }
    if (!this.over) this.clock += dt;
    // how far along the player is: the last gate, plus the way towards the next one
    const g = r.gates[Math.min(this.gate, r.gates.length - 1)], gx = l.x[g], gz = l.z[g], left = Math.hypot(gx - me.x, gz - me.z), mine = l.s[g] - left;
    if (!this.over && left < 13) { this.gate++; if (this.shared) { if (this.gate >= r.gates.length) this.over = 60; } else if (this.gate >= r.gates.length) this.finish(r); }
    this.gateMesh.visible = !this.over; const show1 = r.gates[Math.min(this.gate, r.gates.length - 1)]; this.gateMesh.position.set(l.x[show1], 0.05, l.z[show1]);
    // tell the server about each gate until it agrees, so a lost message never costs anyone the race
    const known = this.shared?.racers.find((p) => p.id === this.mine)?.gate ?? 0; if (this.shared && known < this.gate && (this.ask -= dt) < 0) { this.ask = 0.25; this.onGate(known + 1); }
    let ahead = 0;
    if (this.shared && !this.told) for (const p of this.shared.racers) if (p.id !== this.mine) { const g2 = r.gates[Math.min(p.gate, r.gates.length - 1)], w = this.where(p.id), at = l.s[g2] - (w ? Math.hypot(l.x[g2] - w.x, l.z[g2] - w.z) : 0); if (p.finish !== null || (!this.over && at > mine)) ahead++; }
    for (const f of this.field) {
      const c = f.pilot.car, gap = f.pilot.s - mine, others: Body[] = [{ x: me.x, z: me.z, ...speedOf(me) }, ...this.bodies.filter((b) => Math.hypot(b.x - c.x, b.z - c.z) > 0.6 && Math.abs(b.x - c.x) < 45 && Math.abs(b.z - c.z) < 45)];
      // rivals ease off a little when far in front and push when behind, so the race stays close
      const push = f.skill * (gap > 60 ? 0.9 : gap < -60 ? 1.1 : 1); if (l.length - f.pilot.s < 14) { if (!f.done) f.done = this.clock || 1; f.pilot.drive(dt, others, { limit: 0 }); } else f.pilot.drive(dt, others, { push, boost: gap < -25 });
      // a car wedged somewhere is put back on the road once nobody is watching it
      if (!f.done && (f.pilot.lost > 25 || f.pilot.stuck > 1.5) && Math.hypot(c.x - me.x, c.z - me.z) > 35) { const k = Math.min(l.x.length - 3, f.pilot.at + 3); c.set(l.x[k], l.z[k], Math.atan2(l.x[k + 1] - l.x[k], l.z[k + 1] - l.z[k]), 0); c.vf = 8; f.pilot.stuck = 0; f.pilot.at = k; }
      if (f.done || f.pilot.s > mine) ahead++; show(f.pilot, f.model, dt, false); f.model.visible = Math.hypot(c.x - me.x, c.z - me.z) < 280;
    }
    if (this.shared && this.over) { if (!this.told) this.place = ahead + 1; } else if (!this.over) this.place = ahead + 1; else if ((this.over -= dt) <= 0) this.stopRace();
  }
  private finish(r: Race) {
    this.place = this.field.filter((f) => f.done).length + 1; this.over = 5;
    if (this.place === 1) this.won(r);
    else { this.say(`Finished ${this.place} of ${r.rivals + 1}. Win to unlock the next car`, 3400); this.earn(60 + r.id * 20, -1, 80 + r.id * 40); }
  }
  /** Police and rivals for the map. */
  dots() { return [...this.units.filter((u) => u.chasing).map((u) => ({ x: u.pilot.car.x, z: u.pilot.car.z, color: Math.floor(performance.now() / 260) % 2 ? "#ff3b3b" : "#3b7bff" })), ...this.field.map((f) => ({ x: f.pilot.car.x, z: f.pilot.car.z, color: "#ffb020" }))]; }
  /** How close the nearest siren is, 0 to 1. */
  siren(x: number, z: number) { let k = 0; for (const u of this.units) if (u.chasing) k = Math.max(k, 1 - Math.hypot(u.pilot.car.x - x, u.pilot.car.z - z) / 160); return k; }
  reset() { this.stopRace(); for (const u of [...this.units]) this.drop(u); this.calm(); this.notices.length = 0; }
}
const speedOf = (c: CarPhysics) => ({ vx: Math.sin(c.h) * c.vf - Math.cos(c.h) * c.vl, vz: Math.cos(c.h) * c.vf + Math.sin(c.h) * c.vl });
const start = (l: Line, x: number, z: number) => { let k = 0, best = Infinity; for (let i = 0; i < Math.min(30, l.x.length); i++) { const d = Math.hypot(l.x[i] - x, l.z[i] - z); if (d < best) { best = d; k = i; } } return k; };
function show(p: Pilot, m: CityCar, dt: number, siren: boolean) {
  const c = p.car; if (c.crash.speed > 5) m.hit(c.crash.x, c.crash.z, Math.min(0.5, (c.crash.speed - 4) * 0.03)); c.crash.speed = 0; c.bump = 0; m.pose(c.x, c.y, c.z, c.h, c.climb, c.vf, c.steer, c.flags, c.vl, dt, c.wheel, siren);
}
