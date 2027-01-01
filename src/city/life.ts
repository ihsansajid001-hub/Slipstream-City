// Everything that moves besides the players: everyday traffic, police and race rivals.
import * as THREE from "three";
import { ground, HALF_X, HALF_Z, touch } from "../../shared/city.ts";
import { GARAGE, tuned, type Tune } from "../../shared/garage.ts";
import { around, closest, nodes, route, type Way } from "../../shared/nav.ts";
import type { Body, Solid } from "../bodies.ts";
import { type CarPhysics } from "../car-physics.ts";
import type { SharedRace } from "../../shared/protocol.ts";
import { career, LEVELS } from "./career.ts";
import { Chopper } from "./chopper.ts";
import { CityCar } from "./cars.ts";
import { line, Pilot, type Line } from "./pilot.ts";
import { TrafficBrain } from "./traffic.ts";

interface Unit { k: number; pilot: Pilot; model: CityCar; chasing: boolean; plan: number; goal: number; body: Solid; /** seconds since it was wrecked, or 0 */ out: number }
interface Rival { body: Solid; pilot: Pilot; model: CityCar; skill: number; done: number; name: string }
/** A ring on the road. Races and duels have a route; a getaway is a police chase against the clock. */
export interface Spot { id: number; kind: "race" | "duel" | "getaway"; name: string; about: string; x: number; z: number; /** how hard and how well paid, from 0 */ tier: number }
export interface Race extends Spot { id: number; name: string; laps: string; h: number; line: Line; gates: number[]; rivals: number }
/** Police cars parked across the road, with a strip of spikes in front at high heat. */
export interface Block { x: number; z: number; h: number; cars: { body: Solid; model: CityCar }[]; spikes: THREE.Mesh | null; w: number; age: number; done: boolean; side: number }
/** A police camera beside the road, out only during a chase. */
export interface Trap { x: number; z: number; h: number; w: number; side: number; model: THREE.Group; age: number }
export interface Notice { text: string; ms: number }

// ---------- the nine races, each longer and against faster cars ----------
const NAMES = ["Ampang Sprint", "Kampung Dash", "Twin Towers Run", "Bukit Bintang Night", "Sultan Ismail Charge", "Chinatown Chase", "Tun Razak Express", "Golden Triangle", "King of KL"];
function plan(names: string[], seed: number, first: number, kind: "race" | "duel", taken: Spot[] = []): Race[] {
  const out: Race[] = []; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, flat = (n: number) => nodes[n].y < 0.4 && nodes[n].c <= 3 && nodes[n].w > 7;
  const clear = (l: Line) => l.x.every((x, i) => !touch(x, l.z[i], 2, ground(x, l.z[i], 0).y));
  for (let i = 0; i < names.length; i++) for (let tries = 0; tries < 90; tries++) {
    const cx = i || kind === "duel" ? (rnd() - 0.5) * HALF_X * 1.3 : 330, cz = i || kind === "duel" ? (rnd() - 0.5) * HALF_Z * 1.3 : -800, pick = (x: number, z: number, r: number) => { const l = around(x, z, r).filter(flat); return l.length ? l[Math.floor(rnd() * l.length)] : -1; };
    const start = pick(cx, cz, i ? 260 : 170); if (start < 0 || out.some((r) => Math.hypot(r.x - nodes[start].x, r.z - nodes[start].z) < 220) || taken.some((r) => Math.hypot(r.x - nodes[start].x, r.z - nodes[start].z) < 110)) continue;
    const far = 620 + i * 90, a = rnd() * 6.283, mid = pick(nodes[start].x + Math.cos(a) * far, nodes[start].z + Math.sin(a) * far, 260), b = a + 1.2 + rnd(), end = mid < 0 ? -1 : pick(nodes[mid].x + Math.cos(b) * far, nodes[mid].z + Math.sin(b) * far, 260); if (end < 0) continue;
    const p = route(start, mid), q = route(mid, end); if (!p || !q) continue; const way: Way[] = [...p, ...q.slice(1)]; if (new Set(way.map((w) => `${w[0]},${w[1]}`)).size < way.length || way.some((w) => w[2] > 0.6)) continue; // no doubling back, no flyovers
    const l = line(way); if (l.length < 1100 + i * 160 || l.length > 2300 + i * 320 || !clear(l)) continue;
    const gates: number[] = []; for (let s = 170; s < l.length - 90; s += 170) gates.push(l.s.findIndex((v) => v >= s)); gates.push(l.x.length - 1);
    out.push({ id: first + i, kind, tier: i, about: "", name: names[i], laps: `${(l.length / 1000).toFixed(1)} km`, x: l.x[1], z: l.z[1], h: Math.atan2(l.x[3] - l.x[1], l.z[3] - l.z[1]), line: l, gates, rivals: kind === "duel" ? 1 : i < 3 ? 2 : 3 }); break;
  }
  return out;
}
export const races = plan(NAMES, 77, 0, "race");

// ---------- the ten most wanted: beat them one by one to reach the top of the list ----------
export interface Wanted { name: string; car: number; color: number; tune: Tune; about: string }
/** From number ten to number one. */
export const WANTED: Wanted[] = [
  { name: "Budak Laju", car: 1, color: 11 + 432, tune: [0, 0, 0], about: "New on the list and very loud about it" }, { name: "Kak Long", car: 2, color: 2 + 864, tune: [0, 1, 0], about: "Knows every lane in Kampung Baru" },
  { name: "Ah Boon", car: 3, color: 12 + 144, tune: [1, 0, 0], about: "Runs a garage by day" }, { name: "Raja Drift", car: 4, color: 14 + 48 + 288, tune: [1, 1, 0], about: "Goes through corners sideways" },
  { name: "Cikgu Lim", car: 5, color: 9 + 16 + 432, tune: [1, 1, 1], about: "Teaches physics and uses it" }, { name: "Si Kembar", car: 5, color: 8 + 32 + 864, tune: [2, 1, 1], about: "Two brothers, one car" },
  { name: "Puteri", car: 6, color: 6 + 48 + 288, tune: [2, 2, 1], about: "Never been caught by the police" }, { name: "Hantu Raya", car: 7, color: 15 + 16 + 96, tune: [2, 2, 2], about: "Only seen after midnight" },
  { name: "Datuk Vee", car: 8, color: 10 + 16 + 1296, tune: [3, 2, 2], about: "Owns half the towers you race past" }, { name: "Raja Malam", car: 9, color: 8 + 96 + 288, tune: [3, 3, 3], about: "Number one for five years" },
];
export const duels = plan(WANTED.map((w) => `Duel with ${w.name}`), 4242, 20, "duel", races); duels.forEach((d) => { d.about = WANTED[d.tier].about; });
/** The next rival: the first on the list who has not been beaten. */
export const nextRival = () => WANTED.findIndex((_, k) => !career.wins.has(20 + k));
/** Rivals only race people who have made a name: one race won for every place, or a high enough level. */
export const accepts = (k: number) => nextRival() === k && ([...career.wins].filter((w) => w < 9).length >= Math.min(8, k + 1) || career.level >= LEVELS[k] + 2);

// ---------- getaways: the police are already on you, lose them in time ----------
export interface Getaway extends Spot { heat: number; time: number }
export const getaways: Getaway[] = (() => {
  const out: Getaway[] = []; let seed = 991; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, names = ["Pudu Getaway", "Chow Kit Getaway", "Midnight Getaway"];
  for (let i = 0; i < names.length; i++) for (let k = 0; k < 200; k++) { const l = around((rnd() - 0.5) * HALF_X * 1.2, (rnd() - 0.5) * HALF_Z * 1.2, 240).filter((n) => nodes[n].y < 0.4 && nodes[n].c <= 3 && nodes[n].w > 8), n = nodes[l[Math.floor(rnd() * l.length)] ?? -1]; if (!n || [...races, ...duels, ...out].some((o) => Math.hypot(o.x - n.x, o.z - n.z) < 130) || touch(n.x, n.z, 3, 0)) continue; const time = [150, 180, 210][i], heat = 2 + i; out.push({ id: 40 + i, kind: "getaway", tier: i * 2 + 1, name: names[i], about: `Lose heat ${heat} in ${time / 60} minutes`, x: n.x, z: n.z, heat, time }); break; }
  return out;
})();
export const spots: Spot[] = [...races, ...duels, ...getaways];
/** Whether a ring is on the streets for this driver. */
export const shown = (s: Spot) => s.kind !== "duel" || career.wins.has(s.id) || accepts(s.tier);

const DRIVERS = ["Zara", "Hakim", "Mei Ling", "Arjun", "Farid", "Siti", "Kelvin", "Priya", "Danial", "Wei"];

export class Life extends THREE.Group {
  brain = new TrafficBrain(); bodies: Solid[] = []; blocks: Block[] = []; private nextBlock = 12; /** where the police last saw the driver, and how wide they search */ lastSeen = { x: 0, z: 0, r: 0 }; private seenNow = true;
  get moving() { return this.brain.moving; }
  // police
  heat = 0; private units: Unit[] = []; private chase = 0; private hidden = 0; private held = 0; private patrol = 4; private peace = 0; private lost = 0; /** 0 to 1 while nearly caught, and while nearly away */ caught = 0; away = 0;
  /** money for this chase, paid only if the driver gets away */ bounty = 0; traps: Trap[] = []; private nextTrap = 6; private lasted = 0; /** a camera flash, fading */ flash = 0; chopper = new Chopper();
  /** a getaway being driven, with the seconds left */ getaway: { g: Getaway; left: number } | null = null; /** wrecked police cars that smoke */ smoking: { x: number; y: number; z: number }[] = [];
  // race
  race: Race | null = null; count = 0; clock = 0; gate = 0; place = 1; private field: Rival[] = []; private over = 0;
  near: Spot | null = null; /** set while racing other people */ shared: SharedRace | null = null; private mine = 0; private told = 0; private ask = 0;
  /** says to the server that a gate is passed */ onGate = (_: number) => {}; notices: Notice[] = [];
  private meter = 0; private marks: THREE.Mesh[] = []; private gateMesh: THREE.Mesh;
  private blue!: THREE.ShaderMaterial;
  constructor() {
    super();
    const glow = (r: number, g: number, b: number) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(r, g, b) } }, vertexShader: "varying float vY,vFar; void main(){ vY=uv.y; vec4 p=modelViewMatrix*vec4(position,1.); vFar=length((modelViewMatrix*vec4(0.,2.,0.,1.)).xyz); gl_Position=projectionMatrix*p; }", fragmentShader: "uniform vec3 c; varying float vY,vFar; void main(){ gl_FragColor=vec4(c*pow(1.-vY,2.2)*smoothstep(9.,24.,vFar),1.); }" });
    const ring = new THREE.CylinderGeometry(4.4, 4.4, 1.5, 48, 1, true).translate(0, 0.75, 0), blue = glow(0.1, 0.75, 0.9), gold = glow(1.1, 0.6, 0.08);
    this.add(this.chopper, ...this.chopper.extras); this.blue = blue; const kinds = { race: gold, duel: glow(1.3, 0.1, 0.06), getaway: glow(0.5, 0.45, 1.5) };
    for (const r of spots) { const m = new THREE.Mesh(ring, career.wins.has(r.id) ? blue : kinds[r.kind]); m.position.set(r.x, 0.05, r.z); this.marks.push(m); this.add(m); }
    this.gateMesh = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 3, 56, 1, true).translate(0, 1.5, 0), glow(0.1, 0.9, 0.55)); this.gateMesh.visible = false; this.add(this.gateMesh);
  }
  private say(text: string, ms = 2200) { this.notices.push({ text, ms }); }
  private earn(xp: number, win = -1, cash = 0) { const r = career.earn(xp, win, cash); if (cash) this.say(`RM ${cash} earned`, 1800); if (r.level) this.say(`Driver level ${r.level}`, 2600); if (r.nitro) this.say("Nitro unlocked. Hold Shift", 4200); for (const c of r.cars) this.say(`New car: ${c}`, 3600); }

  /** Everything solid that moves, for the player's car to bump into. Call once a frame before the player drives. */
  begin(me: CarPhysics, seconds: number, dt: number, night: number, people: Solid[]) {
    for (const u of this.units) sync(u.body, u.pilot.car); for (const r of this.field) sync(r.body, r.pilot.car);
    const cars = [...this.units.map((u) => u.body), ...this.field.map((r) => r.body), ...this.blocks.flatMap((b) => b.cars.map((c) => c.body))];
    this.brain.update(me.x, me.z, seconds, dt, night, [me.body, ...people, ...cars], this.units.filter((u) => u.chasing).map((u) => u.body));
    this.bodies = [...people, ...cars, ...this.brain.bodies]; return this.bodies;
  }

  /** Police, rivals and rewards. Call once a frame after the player has driven. */
  update(me: CarPhysics, dt: number, look: THREE.Vector3) {
    const v = speedOf(me), speed = Math.hypot(v.vx, v.vz); let hitCop = false;
    for (const u of this.units) { if ((u.body.hit ?? 0) > 2) hitCop = true; u.pilot.car.absorb(u.body); sync(u.body, u.pilot.car); } for (const f of this.field) { f.pilot.car.absorb(f.body); sync(f.body, f.pilot.car); }
    const hitCar = this.brain.settle() > 3; this.mine2 = me.body; this.barricade(me, v, speed, dt); this.cameras(me, v, speed, dt);
    // miles on the clock, and more for driving fast
    this.meter += speed * dt * (speed > 27 ? 2 : 1); if (this.meter > 400) { this.meter -= 400; this.earn(8); }
    this.police(me, v, speed, dt, look, hitCop, hitCar); this.racing(me, dt);
    // police and rivals may have hit each other, the traffic, or the player
    for (const u of this.units) u.pilot.car.absorb(u.body); for (const f of this.field) f.pilot.car.absorb(f.body); this.brain.settle(); me.absorb(this.mine2);
    this.near = this.race || this.getaway ? null : spots.find((r) => Math.hypot(r.x - me.x, r.z - me.z) < 7 && shown(r)) ?? null; this.flash *= Math.exp(-dt * 9);
    this.marks.forEach((m, i) => { m.visible = !this.race && !this.getaway && Math.hypot(spots[i].x - me.x, spots[i].z - me.z) < 420 && shown(spots[i]); });
  }

  private mine2!: Solid;

  // ---------- police ----------
  /** Knocked road-block cars slide; spikes burst tyres; the block goes once it is far behind. */
  private barricade(me: CarPhysics, v: { vx: number; vz: number }, speed: number, dt: number) {
    for (const b of [...this.blocks]) {
      b.age += dt; for (const { body: o, model } of b.cars) { const l = Math.hypot(o.vx, o.vz), k = Math.max(0, 1 - (7 * dt) / Math.max(l, 0.01)); o.vx *= k; o.vz *= k; o.w *= Math.exp(-dt * 3); if (o.hit! > 3) model.hit(-o.hx!, o.hz!, Math.min(0.8, (o.hit! - 2) * 0.05)); o.hit = 0; const t = touch(o.x + o.vx * dt, o.z + o.vz * dt, 1, 0); if (t) o.vx = o.vz = 0; o.x += o.vx * dt; o.z += o.vz * dt; o.h += o.w * dt; model.pose(o.x, o.y ?? 0, o.z, o.h, 0, 0, 0, 0, 0, dt, 0, this.heat > 0); }
      if (b.spikes && !me.flat) { const dx = me.x - b.spikes.position.x, dz = me.z - b.spikes.position.z, a = dx * Math.sin(b.h) + dz * Math.cos(b.h), l = dz * Math.sin(b.h) - dx * Math.cos(b.h); if (Math.abs(a) < 1.6 && Math.abs(l) < b.w / 2 + 0.6 && speed > 2) { me.flat = 1; this.say("Tyres burst. Find a repair shop", 2800); } }
      const d = Math.hypot(b.x - me.x, b.z - me.z), past = Math.sign((me.x - b.x) * Math.sin(b.h) + (me.z - b.z) * Math.cos(b.h)); if (!b.done && b.side && past !== b.side && d < b.w + 14 && this.heat) { b.done = true; this.gain(120 * this.heat, "Road block beaten"); } b.side = past;
      // blocks and spikes belong to the chase: when it ends the spikes are pulled in and the cars go
      if (!this.heat && b.spikes) { b.spikes.removeFromParent(); b.spikes = null; } if (d > 330 || (!this.heat && d > 35) || b.age > 70) this.unblock(b);
    }
    if (this.heat < 2 || this.blocks.length || speed < 9 || (this.nextBlock -= dt) > 0) return; this.nextBlock = 4;
    // across a street the driver is heading for, out of reach of a panic stop
    const sx = v.vx / speed, sz = v.vz / speed, spot = around(me.x + sx * 190, me.z + sz * 190, 70).filter((n) => { const q = nodes[n], dx = q.x - me.x, dz = q.z - me.z, d = Math.hypot(dx, dz); return q.c >= 1 && q.c <= 4 && q.w > 6 && q.y < 0.3 && q.e.length === 2 && (dx * sx + dz * sz) / d > 0.93; })[0]; if (spot === undefined) return;
    const q = nodes[spot], to = nodes[q.e[0].to], h0 = Math.atan2(to.x - q.x, to.z - q.z), h = Math.cos(h0) * sz + Math.sin(h0) * sx > 0 ? h0 : h0 + Math.PI, s = Math.sin(h), c = Math.cos(h), n = q.w > 11 ? 3 : 2, b: Block = { x: q.x, z: q.z, h, cars: [], spikes: null, w: q.w, age: 0, done: false, side: 0 };
    for (let i = 0; i < n; i++) { const l = (i - (n - 1) / 2) * Math.min(5.4, q.w / n + 1.2), x = q.x - c * l + s * (i % 2) * 1.2, z = q.z + s * l + c * (i % 2) * 1.2; if (touch(x, z, 1, 0) || this.brain.bodies.some((o) => Math.hypot(o.x - x, o.z - z) < 4.5)) continue; const model = new CityCar(0, "polis", "", true); this.add(model); b.cars.push({ model, body: { x, z, y: 0, h: h + Math.PI / 2 + (i % 2 ? 0.35 : -0.3), vx: 0, vz: 0, w: 0, m: 1700, hit: 0 } }); }
    if (!b.cars.length) return; if (this.heat >= 4) { b.spikes = new THREE.Mesh(STRIP, STEEL); b.spikes.scale.x = q.w; b.spikes.position.set(q.x - s * 13, 0.04, q.z - c * 13); b.spikes.rotation.y = h; this.add(b.spikes); }
    this.blocks.push(b); this.nextBlock = 22; this.say(b.spikes ? "Road block and spikes ahead" : "Road block ahead", 2000);
  }
  /** Adds to what this chase is worth. */
  private gain(rm: number, why: string) { this.bounty += rm; this.say(`${why}, RM ${rm}`, 1700); }
  /** Speed cameras: put up along the driver's way while the police are after them, and gone when the chase is over. */
  private cameras(me: CarPhysics, v: { vx: number; vz: number }, speed: number, dt: number) {
    for (const t of [...this.traps]) {
      t.age += dt; const s = Math.sin(t.h), c = Math.cos(t.h), a = (me.x - t.x) * s + (me.z - t.z) * c, l = Math.abs((me.z - t.z) * s - (me.x - t.x) * c), side = Math.sign(a) || 1, d = Math.hypot(t.x - me.x, t.z - me.z);
      if (t.side && side !== t.side && l < t.w / 2 + 4 && this.heat) { const kmh = Math.round(speed * 3.6), best = career.record("trap", kmh); if (kmh > 80) { this.flash = 1; this.gain(Math.round((kmh * this.heat) / 2 / 10) * 10, best ? `New speed trap record, ${kmh} km/h` : `Speed trap, ${kmh} km/h`); } else this.say(`Speed trap, only ${kmh} km/h`, 1400); this.untrap(t); continue; }
      t.side = side; if (!this.heat || d > 420 || t.age > 60) this.untrap(t);
    }
    if (!this.heat || this.race || this.traps.length > 1 || speed < 9 || (this.nextTrap -= dt) > 0) return; this.nextTrap = 3;
    const sx = v.vx / speed, sz = v.vz / speed, spot = around(me.x + sx * 230, me.z + sz * 230, 90).filter((n) => { const q = nodes[n], dx = q.x - me.x, dz = q.z - me.z, d = Math.hypot(dx, dz); return q.c <= 4 && q.w > 6 && q.y < 0.3 && q.e.length === 2 && (dx * sx + dz * sz) / d > 0.9 && ![...this.traps, ...this.blocks].some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 90); })[0]; if (spot === undefined) return;
    const q = nodes[spot], to = nodes[q.e[0].to], h = Math.atan2(to.x - q.x, to.z - q.z), model = trapModel(q.w); model.position.set(q.x, 0, q.z); model.rotation.y = h; this.add(model); this.traps.push({ x: q.x, z: q.z, h, w: q.w, side: 0, model, age: 0 }); this.nextTrap = 9;
  }
  private untrap(t: Trap) { t.model.removeFromParent(); this.traps.splice(this.traps.indexOf(t), 1); }
  private unblock(b: Block) { for (const c of b.cars) c.model.dispose(); b.spikes?.removeFromParent(); this.blocks.splice(this.blocks.indexOf(b), 1); }
  private spawnUnit(me: CarPhysics, look: THREE.Vector3, chasing: boolean) {
    const near = chasing ? 80 : 130, far = chasing ? 240 : 260, list = around(me.x, me.z, far).filter((n) => { const q = nodes[n], dx = q.x - me.x, dz = q.z - me.z, d = Math.hypot(dx, dz); return d > near && q.c <= 4 && q.w > 6 && q.y < 0.5 && (d > 190 || (dx * look.x + dz * look.z) / d < 0.35) && !this.units.some((u) => Math.hypot(u.pilot.car.x - q.x, u.pilot.car.z - q.z) < 12); });
    if (!list.length) return; const n = nodes[list[Math.floor(Math.random() * list.length)]], to = nodes[n.e[0]?.to ?? 0], pilot = new Pilot(GARAGE[[2, 3, 4, 6, 7, 9][this.heat]]);
    pilot.car.set(n.x, n.z, Math.atan2(to.x - n.x, to.z - n.z), n.y); const model = new CityCar(0, "polis", "", true); this.add(model); let k = 0; while (this.units.some((u) => u.k === k)) k++; this.units.push({ k, pilot, model, chasing, plan: 0, goal: -1, body: pilot.car.body, out: 0 });
  }
  private drop(u: Unit) { u.model.dispose(); this.units.splice(this.units.indexOf(u), 1); }
  private police(me: CarPhysics, v: { vx: number; vz: number }, speed: number, dt: number, look: THREE.Vector3, hitCop: boolean, hitCar: boolean) {
    const cars = this.units.map((u) => ({ u, d: Math.hypot(u.pilot.car.x - me.x, u.pilot.car.z - me.z) })), first = cars.reduce((m, c) => (c.u.out ? m : Math.min(m, c.d)), Infinity), able = this.units.filter((u) => !u.out).length;
    const news = this.chopper.update(this.heat, me, dt); if (news > 0) this.say("Police helicopter overhead", 2200); else if (news < 0 && this.heat) this.say("The helicopter is going to refuel", 2200); if (this.heat && this.chopper.sees(me)) this.seenNow = true;
    if (!this.heat) {
      this.peace -= dt;
      if ((this.patrol -= dt) < 0) { this.patrol = 9; if (!this.units.length && !this.race) this.spawnUnit(me, look, false); }
      if (!this.race && this.peace <= 0 && (hitCop || (first < 65 && (speed > 95 / 3.6 || hitCar)))) { this.alarm(1); this.say(hitCop ? "You hit a police car. Get away!" : hitCar ? "The police saw that crash. Get away!" : "Speeding! The police are after you", 2600); }
    } else {
      this.chase += dt; const want = Math.min(4, 1 + this.heat); this.lasted += dt; if (able < want && this.units.length < 6 && (this.lost -= dt) < 0) { const n = this.units.length; this.spawnUnit(me, look, true); this.lost = this.units.length > n ? 2 : 0.3; }
      this.bounty += dt * this.heat * 2; const up = Math.min(5, 1 + Math.floor(this.chase / 38)); if (up > this.heat) { this.heat = up; this.say(`Heat ${up}${["", "", ": road blocks", ": helicopter", ": spikes", ": everyone is after you"][up]}`, 1800); }
      if (this.seenNow) { this.lastSeen = { x: me.x, z: me.z, r: 60 }; this.hidden = Math.max(0, this.hidden - dt * 3); } else { this.lastSeen.r = Math.min(170, this.lastSeen.r + dt * 9); this.hidden += dt * (speed < 0.6 ? 2 : 1) * (Math.hypot(me.x - this.lastSeen.x, me.z - this.lastSeen.z) > this.lastSeen.r ? 1.5 : 1); } this.seenNow = false; this.held = speed < 3 && first < 9 ? this.held + dt : Math.max(0, this.held - dt * 1.5); this.away = this.hidden / (10 + this.heat * 3); this.caught = this.held / 3;
      if (this.getaway && (this.getaway.left -= dt) <= 0) { this.getaway = null; this.say("Out of time. The chase goes on", 2800); }
      if (this.caught >= 1) { this.getaway = null; const fine = career.fine(100 + this.heat * 80); this.say("Busted", 2600); this.busted(fine); me.vf = me.vl = 0; this.calm(); } else if (this.away >= 1) { const paid = Math.round((50 + this.heat * 90 + this.bounty) / 10) * 10, g = this.getaway?.g; career.record("bounty", paid); career.record("chase", Math.round(this.lasted)); this.say(`You lost them. ${Math.floor(this.lasted / 60)} min ${Math.round(this.lasted % 60)} s`, 2800); this.earn(60 + this.heat * 70, -1, paid); this.getaway = null; if (g) this.won(g); this.calm(); }
    }
    this.smoking.length = 0; for (const { u, d } of cars) {
      if (!this.units.includes(u)) continue; const c = u.pilot.car; u.plan -= dt;
      // a police car that has taken too many hits gives up, smoking
      if (!u.out && u.chasing && u.model.harm > 0.42) { u.out = 0.01; if (d < 60) this.gain(150 * this.heat, "Police car wrecked"); }
      if (u.out) { u.out += dt; if (u.out > 9 && (d > 45 || look.x * (c.x - me.x) + look.z * (c.z - me.z) < 0)) { this.drop(u); continue; } u.pilot.drive(dt, [this.mine2], { limit: 0 }); this.smoking.push({ x: c.x + Math.sin(c.h) * 1.7, y: c.y + 0.9, z: c.z + Math.cos(c.h) * 1.7 }); sync(u.body, c); show(u.pilot, u.model, dt, false); u.model.visible = d < 260; continue; }
      if (d > (u.chasing ? 330 : 380) || (u.pilot.stuck > 1.2 && d > 60 && look.x * (c.x - me.x) + look.z * (c.z - me.z) < 0)) { this.drop(u); continue; }
      const others: Body[] = [this.mine2, ...this.bodies.filter((b) => b !== u.body && Math.abs(b.x - c.x) < 45 && Math.abs(b.z - c.z) < 45)];
      if (u.chasing) {
        // straight at the driver when nothing is in between, otherwise through the streets
        const clear = d < 120 && Math.abs(c.y - me.y) < 2.5 && ![0.2, 0.4, 0.6, 0.8].some((f) => touch(c.x + (me.x - c.x) * f, c.z + (me.z - c.z) * f, 0.6, c.y)), lead = Math.min(0.8, d / 40), seen = clear && d < 70; if (clear) this.seenNow = true; if (d < 14) this.seenNow = true;
        if (!seen && u.plan < 0) { u.plan = 1.4; const w = route(closest(c.x, c.z, c.y), this.hidden > 2 ? closest(this.lastSeen.x + (Math.random() - 0.5) * this.lastSeen.r, this.lastSeen.z + (Math.random() - 0.5) * this.lastSeen.r) : closest(me.x + v.vx, me.z + v.vz, me.y)); if (w && w.length > 1) { const l = line(w, 2.8, 0.6); u.pilot.follow(l, start(l, c.x, c.z)); } }
        u.pilot.drive(dt, others, seen ? { aim: { x: me.x + v.vx * lead, z: me.z + v.vz * lead, v: d < 9 && speed < 4 ? 2 : speed + 4 + d * 0.45 }, boost: d > 25 } : { push: 1.1, boost: true });
      } else {
        if (u.plan < 0 || !u.pilot.line || u.pilot.line.length - u.pilot.s < 20) { u.plan = 60; const l2 = around(c.x, c.z, 700).filter((n) => nodes[n].c <= 3 && Math.hypot(nodes[n].x - c.x, nodes[n].z - c.z) > 300), w = l2.length ? route(closest(c.x, c.z, c.y), l2[Math.floor(Math.random() * l2.length)]) : null; if (w && w.length > 1) { const l = line(w); u.pilot.follow(l, start(l, c.x, c.z)); } }
        u.pilot.drive(dt, others, { limit: 12.5 });
      }
      sync(u.body, c); show(u.pilot, u.model, dt, u.chasing); u.model.visible = d < 260;
    }
  }
  /** told when the police catch the driver, with the fine that was paid */ busted = (_: number) => {};
  /** The police start after the driver. */
  private alarm(heat: number) { this.heat = heat; this.chase = (heat - 1) * 38; this.hidden = this.held = this.lost = this.bounty = this.lasted = 0; this.nextTrap = 5; this.lastSeen.r = 60; for (const u of this.units) { u.chasing = true; u.plan = 0; } }
  /** Starts whatever the ring under the car stands for. */
  begin2(me: CarPhysics, look: THREE.Vector3) {
    const s = this.near; if (!s) return; if (s.kind !== "getaway") { this.startRace(me, s as Race); return; } if (this.heat) { this.say("Lose the police first"); return; }
    const g = s as Getaway; this.getaway = { g, left: g.time }; for (const u of [...this.units]) this.drop(u); this.alarm(g.heat); for (let i = 0; i < 2; i++) this.spawnUnit(me, look, true); this.nextBlock = 14; this.say(`${g.name}. ${g.about}`, 3000);
  }
  private calm() { this.nextBlock = 12; this.heat = 0; this.caught = this.away = this.held = this.hidden = 0; this.patrol = 25; this.peace = 14; for (const u of [...this.units]) { u.chasing = false; u.plan = 0; } }

  // ---------- races ----------
  /** Starts the race whose marker the car is on. */
  startRace(me: CarPhysics, r: Race | null) {
    if (!r || this.race) return; if (this.heat) { this.say("Lose the police first"); return; } this.race = r; this.count = 6.4; this.clock = 0; this.gate = 0; this.over = 0; this.place = r.rivals + 1; const foe = r.kind === "duel" ? WANTED[r.tier] : null; for (const u of [...this.units]) this.drop(u);
    for (let i = 0; i < r.rivals; i++) {
      // the grid is ahead of the marker, two by two
      const k = Math.min(r.line.x.length - 2, 2 + Math.floor(i / 2) * 2), hx = r.line.x[k + 1] - r.line.x[k], hz = r.line.z[k + 1] - r.line.z[k], l = Math.hypot(hx, hz) || 1, side = i % 2 ? 1.9 : -1.9, x = r.line.x[k] - (hz / l) * side, z = r.line.z[k] + (hx / l) * side, car = foe ? foe.car : Math.min(9, Math.max(0, r.id + (i === 0 ? 1 : i === 1 ? 0 : 1)));
      const pilot = new Pilot(foe ? tuned(car, foe.tune) : GARAGE[car]); pilot.car.set(x, z, Math.atan2(hx, hz), ground(x, z, 0).y); pilot.follow(r.line, k); const name = foe ? foe.name : DRIVERS[(r.id * 3 + i) % DRIVERS.length], model = new CityCar(foe ? foe.color : (r.id + i * 3 + 1) % 8, GARAGE[car].id, name); this.add(model); this.field.push({ pilot, model, name, done: 0, body: pilot.car.body, skill: foe ? 0.92 + r.tier * 0.012 : 0.86 + r.id * 0.018 - i * 0.05 }); show(pilot, model, 0, false);
    }
    me.vf = me.vl = 0; this.say(foe ? `Number ${10 - r.tier}: ${foe.name}` : `${r.name}, ${r.laps}`, foe ? 2600 : 1500);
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
  private won(r: Spot) {
    const again = career.wins.has(r.id), t = r.tier, rich = r.kind === "duel" ? 1.8 : 1; if (r.kind === "duel" && !again) { this.say(t < 9 ? `${WANTED[t].name} beaten. You are number ${10 - t}` : "You are the most wanted driver in Kuala Lumpur", 4200); } else this.say(`You won ${r.name}`, 3200);
    this.earn(again ? 120 + t * 40 : Math.round((300 + t * 130) * rich), r.id, again ? 200 + t * 90 : Math.round((500 + t * 300) * rich)); this.marks[spots.indexOf(r)].material = this.blue;
  }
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
      const c = f.pilot.car, gap = f.pilot.s - mine, others: Body[] = [this.mine2, ...this.bodies.filter((b) => b !== f.body && Math.abs(b.x - c.x) < 45 && Math.abs(b.z - c.z) < 45)];
      // rivals ease off a little when far in front and push when behind, so the race stays close
      const push = f.skill * (gap > 60 ? 0.9 : gap < -60 ? 1.1 : 1); if (l.length - f.pilot.s < 14) { if (!f.done) f.done = this.clock || 1; f.pilot.drive(dt, others, { limit: 0 }); } else f.pilot.drive(dt, others, { push, boost: gap < -25 });
      // a car wedged somewhere is put back on the road once nobody is watching it
      if (!f.done && (f.pilot.lost > 25 || f.pilot.stuck > 1.5) && Math.hypot(c.x - me.x, c.z - me.z) > 35) { const k = Math.min(l.x.length - 3, f.pilot.at + 3); c.set(l.x[k], l.z[k], Math.atan2(l.x[k + 1] - l.x[k], l.z[k + 1] - l.z[k]), 0); c.vf = 8; f.pilot.stuck = 0; f.pilot.at = k; }
      if (f.done || f.pilot.s > mine) ahead++; sync(f.body, c); show(f.pilot, f.model, dt, false); f.model.visible = Math.hypot(c.x - me.x, c.z - me.z) < 280;
    }
    if (this.shared && this.over) { if (!this.told) this.place = ahead + 1; } else if (!this.over) this.place = ahead + 1; else if ((this.over -= dt) <= 0) this.stopRace();
  }
  private finish(r: Race) {
    this.place = this.field.filter((f) => f.done).length + 1; this.over = 5;
    if (this.place === 1) this.won(r);
    else { this.say(r.kind === "duel" ? `${WANTED[r.tier].name} got there first. Try again` : `Finished ${this.place} of ${r.rivals + 1}. Win to unlock the next car`, 3400); this.earn(60 + r.tier * 20, -1, 80 + r.tier * 40); }
  }
  /** Police and rivals for the map. */
  marks2() { return { traps: this.traps.map((t) => ({ x: t.x, z: t.z })), chopper: this.chopper.visible ? { x: this.chopper.position.x, z: this.chopper.position.z } : null, police: this.units.filter((u) => !u.out).map((u) => ({ x: u.pilot.car.x, z: u.pilot.car.z, h: u.pilot.car.h, chasing: u.chasing })), blocks: this.blocks.map((b) => ({ x: b.x, z: b.z })), rivals: this.field.map((f) => ({ x: f.pilot.car.x, z: f.pilot.car.z })), search: this.heat && this.hidden > 0.6 ? this.lastSeen : null }; }
  /** How close the nearest siren is, 0 to 1. */
  siren(x: number, z: number) { let k = 0; for (const u of this.units) if (u.chasing && !u.out) k = Math.max(k, 1 - Math.hypot(u.pilot.car.x - x, u.pilot.car.z - z) / 160); return k; }
  reset() { this.stopRace(); this.getaway = null; this.chopper.leave(); for (const t of [...this.traps]) this.untrap(t); for (const u of [...this.units]) this.drop(u); for (const b of [...this.blocks]) this.unblock(b); this.calm(); this.notices.length = 0; }
}
const BLACK = new THREE.MeshStandardMaterial({ color: 0x15181b, roughness: 0.6 }), YELLOW = new THREE.MeshStandardMaterial({ color: 0xe8b400, roughness: 0.5 }), LENS = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.2, 0.15) }), LINE = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.35, 0.2), transparent: true, opacity: 0.55, depthWrite: false });
const BOXG = new THREE.BoxGeometry(1, 1, 1);
/** Two camera posts, one on each side, and a red line across the road between them. */
function trapModel(w: number) {
  const g = new THREE.Group(), box = (x: number, y: number, z: number, a: number, b: number, c: number, m: THREE.Material) => { const o = new THREE.Mesh(BOXG, m); o.position.set(x, y, z); o.scale.set(a, b, c); g.add(o); };
  for (const e of [-1, 1]) { const x = e * (w / 2 + 0.9); box(x, 1.3, 0, 0.12, 2.6, 0.12, BLACK); box(x, 2.8, 0, 0.5, 0.62, 0.7, YELLOW); for (const k of [-1, 1]) box(x - e * 0.1, 2.85, k * 0.36, 0.26, 0.26, 0.04, LENS); } box(0, 0.05, 0, w, 0.02, 0.3, LINE); return g;
}
/** One small piece of everything a chase can put on the road, to have its materials ready. */
export function chaseParts() { const g = new THREE.Group(); for (const m of [BLACK, YELLOW, LENS, LINE, STEEL]) g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), m)); return g; }
const STRIP = new THREE.BoxGeometry(1, 0.05, 0.45), STEEL = new THREE.MeshStandardMaterial({ color: 0x24272a, metalness: 0.7, roughness: 0.4 });
const sync = (b: Solid, c: CarPhysics) => { Object.assign(b, c.body); };
const speedOf = (c: CarPhysics) => ({ vx: Math.sin(c.h) * c.vf - Math.cos(c.h) * c.vl, vz: Math.cos(c.h) * c.vf + Math.sin(c.h) * c.vl });
const start = (l: Line, x: number, z: number) => { let k = 0, best = Infinity; for (let i = 0; i < Math.min(30, l.x.length); i++) { const d = Math.hypot(l.x[i] - x, l.z[i] - z); if (d < best) { best = d; k = i; } } return k; };
function show(p: Pilot, m: CityCar, dt: number, siren: boolean) {
  const c = p.car; if (c.crash.speed > 5) m.hit(c.crash.x, c.crash.z, Math.min(0.5, (c.crash.speed - 4) * 0.03)); c.crash.speed = 0; c.bump = 0; m.pose(c.x, c.y, c.z, c.h, c.climb, c.vf, c.steer, c.flags, c.vl, dt, c.wheel, siren);
}
