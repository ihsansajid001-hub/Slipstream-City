import { deltaS, gridSlot, nearest, PADS, WALL, type Near } from "../shared/track.ts";
import { BOOST, BOOST_SPEED, BRAKE, DRIFT } from "../shared/protocol.ts";
import { CITY_SPEED } from "../shared/garage.ts";
import { collide, solid, type Body, type Solid } from "./bodies.ts";
import { CARS, drag, engine, G, type CarSpec } from "../shared/cars.ts";

export type { Body };
export interface Controls { steer: number; gas: number; brake: number; drift: boolean; boost: boolean }

/** An open place to drive in. Without one the car keeps to the race track. */
export interface World {
  touch(x: number, z: number, radius: number, y: number): { nx: number; nz: number; depth: number } | null;
  /** height and grip of the surface under a car at height y; grip is 1 on tarmac */
  ground(x: number, z: number, y: number): { y: number; grip: number };
}

const DEG = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Sideways tyre force, 0..1: rises to its peak at 8 degrees of slip, then falls gently, which makes slides catchable. */
const SHAPE = 1.5, STIFF = Math.tan(Math.PI / 2 / SHAPE) / (8 * DEG);
export const tyre = (slip: number) => Math.sin(SHAPE * Math.atan(STIFF * slip));

/**
 * The car on a flat plane with a front and a rear axle. Tyre forces come from each axle's slip and
 * the weight on it. While drifting, steering chooses the slide angle and how tightly the path bends.
 */
export class CarPhysics {
  x = 0; z = 0; h = 0;
  vf = 0; vl = 0; // forward and sideways speed
  spin = 0; // turning rate, positive to the right
  spec: CarSpec = CARS[0];
  world: World | null = null;
  y = 0; climb = 0; // height, and slope of the road along the car
  private hold = 1;
  wheel = 0; // angle of the front wheels, for drawing
  private side = 0; private slide = 0; private shift = 0;
  steer = 0; boost = 0.4; flags = 0;
  turbo = 0; // seconds of free boost left, from a drift, a pad or a perfect start
  charge = 0; // seconds of drifting banked towards the next turbo
  draft = 0; // 0..1, how well we are tucked in behind another car
  wet = 0; // 0 dry, 1 raining: less grip, so the car slides wider
  padHit = false; // consumed by sound
  bump = 0; // strength of the last hit, consumed by sound and camera
  crash = { speed: 0, x: 0, z: 0 }; // the hardest hit since it was last read, and where on the car
  harm = 0; pull = 0; // damage from 0 to 1, and which way bent steering drags the car
  flat = 0; // burst tyres: 1 after driving over spikes
  nitro = true; // false until the driver has earned it
  weak = 0; // share of the horsepower the police have taken
  near: Near = nearest(0, -30);

  place(slot: number) {
    const g = gridSlot(slot);
    this.set(g.x, g.z, Math.atan2(g.tx, g.tz));
    this.boost = 0.4;
  }
  set(x: number, z: number, h: number, y = 0) {
    this.y = y; this.climb = 0;
    Object.assign(this, { x, z, h, vf: 0, vl: 0, steer: 0, flags: 0, turbo: 0, charge: 0, draft: 0, spin: 0, wheel: 0, side: 0, slide: 0, shift: 0 });
    if (!this.world) this.near = nearest(x, z);
  }

  /** True when pointing against the race direction. */
  get wrongWay() { return Math.sin(this.h) * this.near.tx + Math.cos(this.h) * this.near.tz < -0.35 && this.vf > 4; }

  step(dt: number, c: Controls, others: Body[]) {
    const spec = this.spec, grip = spec.grip * (1 + (spec.wet - 1) * this.wet) * this.hold * (1 - 0.42 * this.flat);
    this.steer += clamp(clamp(c.steer + this.pull * Math.min(1, Math.abs(this.vf) / 20), -1, 1) - this.steer, -dt / 0.15, dt / 0.15);
    const lean = Math.atan2(-this.vl, Math.max(Math.abs(this.vf), 3)); // how far the nose points inside the path
    const drifting = c.drift && this.vf > 14 && (this.side !== 0 || Math.abs(this.steer) > 0.15 || Math.abs(lean) > 0.1);
    if (!drifting) this.side = 0;
    // steering hard the other way once the car is nearly straight swings into the next drift
    else if (!this.side || (this.steer * this.side < -0.5 && lean * this.side < 0.14)) this.side = Math.sign(Math.abs(this.steer) > 0.15 ? this.steer : lean);
    this.slide = clamp(this.slide + (drifting ? dt / 0.12 : -dt / 0.35), 0, 1);
    // hold a drift, then let go for a free burst: longer drift, longer burst
    if (drifting) this.charge = Math.min(2, this.charge + dt * Math.min(1, Math.abs(this.vl) / 4));
    else if (this.charge > 0) { if (this.charge > 0.45) this.turbo = Math.max(this.turbo, this.charge > 1.1 ? 1.3 : 0.65); this.charge = 0; }
    if (!this.nitro) this.turbo = 0; const spending = this.nitro && c.boost && this.boost > 0 && this.vf > 5 && this.turbo <= 0;
    const boosting = spending || this.turbo > 0;
    this.turbo = Math.max(0, this.turbo - dt);

    // slipstream: less air to push behind another car
    const hx = Math.sin(this.h), hz = Math.cos(this.h);
    const tucked = this.vf > 25 && others.some((o) => { const dx = o.x - this.x, dz = o.z - this.z, ahead = dx * hx + dz * hz; return ahead > 3 && ahead < 24 && Math.abs(dz * hx - dx * hz) < 2; });
    this.draft = Math.max(0, Math.min(1, this.draft + (tucked ? 1.4 : -2) * dt));
    this.boost = Math.max(0, Math.min(1, this.boost + (spending ? -0.32 / (spec.tank ?? 1) : (drifting ? 0.2 : 0.025) + this.draft * 0.08) * dt));

    // ---------- forces along the car ----------
    const speed = Math.hypot(this.vf, this.vl), v = Math.abs(this.vf);
    let drive = 0, brake = 0;
    if (c.brake && this.vf > 0.3) brake = c.brake * 0.8 * grip * spec.mass * G;
    else if (c.brake) drive = this.vf > -12 ? -0.5 * spec.mass * G * c.brake : 0;
    else drive = c.gas * engine(spec, v, grip) * (1 - 0.4 * this.harm) * (1 - this.weak) * (1 - 0.35 * this.flat);
    const cap = Math.min(this.world ? CITY_SPEED : BOOST_SPEED, (spec.top / 3.6) * 1.17);
    if (boosting) drive += spec.mass * 13 * Math.max(0, 1 - (speed / cap) ** 4);
    const resist = (drag(spec, speed) * (1 - 0.45 * this.draft) + (1 - c.gas) * 2.2 * spec.mass) * Math.min(1, v / 1.5) * Math.sign(this.vf);

    // ---------- tyres ----------
    const weight = spec.mass * G, a = spec.wheelbase * (1 - spec.front), b = spec.wheelbase * spec.front;
    this.shift += ((drive - brake) * 0.17 - this.shift) * Math.min(1, dt * 9); // weight moving back or forward
    const loadF = clamp(weight * spec.front - this.shift, weight * 0.2, weight * 0.8), loadR = weight - loadF;
    const share = spec.drive === "front" ? 1 : spec.drive === "rear" ? 0 : 0.45;
    const low = Math.max(v, 3), frontSide = this.vl + this.spin * a, rearSide = this.vl - this.spin * b;
    // the wheels follow the slide by themselves and the driver steers from there, so keys can hold it
    const follow = Math.atan2(frontSide, low) * clamp((this.vf - 3) / 6, 0, 1);
    this.wheel = clamp(follow + this.steer * (0.15 + 0.42 * Math.exp(-v / 7)), -0.65, 0.65);
    const left = (long: number, load: number) => Math.sqrt(Math.max(0.3, 1 - (long / (grip * load)) ** 2)); // grip left for turning
    const sideF = -tyre(Math.atan((frontSide - this.vf * Math.tan(this.wheel)) / low)) * grip * loadF * left(drive * share - brake * 0.62, loadF);
    const sideR = -tyre(Math.atan(rearSide / low)) * grip * 1.06 * loadR * left(drive * (1 - share) - brake * 0.38, loadR);
    let ax = (drive - brake - resist - sideF * Math.sin(this.wheel) * 0.4) / spec.mass, ay = (sideF + sideR) / spec.mass;
    const inertia = (spec.mass * 1.7) / spec.agility;
    let twist = (a * sideF - b * sideR) / inertia + (speed > 6 ? (ay / speed - this.spin) * 7 : -this.spin * 2);

    // ---------- drifting ----------
    if (this.slide > 0 && speed > 5) {
      const into = this.steer * this.side, uf = this.vf / speed, ul = this.vl / speed;
      const bend = drifting ? grip * G * (0.54 + 0.38 * into) * this.side : ay;
      const along = (drive - brake - resist) / spec.mass - (drifting ? 4.5 * (1 - 0.8 * spec.driftHold) * Math.abs(Math.sin(lean)) : 0);
      const angle = spec.driftAngle * DEG * (into > 0 ? 1 + 0.6 * into : 1 + 0.75 * into) * this.side;
      const turnTo = bend / speed + (angle - lean) * 4.5;
      if (drifting) {
        ax += (along * uf - bend * ul - ax) * this.slide; ay += (along * ul + bend * uf - ay) * this.slide;
        twist += (clamp((turnTo - this.spin) * 11, -14, 14) - twist) * this.slide;
      } else twist += (clamp((ay / speed - lean * 4 - this.spin) * 9, -12, 12) - twist) * this.slide; // ease out, never snap
    }

    const was = this.vf;
    ax -= this.climb * G * 0.8; // hills
    this.vf += ax * dt; this.vl += ay * dt; this.spin += twist * dt;
    if (brake && was > 0 && this.vf < 0) this.vf = -0.01;
    if (!c.gas && !c.brake && v < 0.3) { this.vf = 0; this.vl *= 0.9; this.spin *= 0.9; }
    // as the car turns, its speed keeps pointing the old way until the tyres pull it round
    const turn = this.spin * dt, sin = Math.sin(turn), cos = Math.cos(turn), vf = this.vf;
    this.h -= turn;
    this.vf = vf * cos + this.vl * sin; this.vl = this.vl * cos - vf * sin;

    const fx = Math.sin(this.h), fz = Math.cos(this.h);
    let vx = fx * this.vf - fz * this.vl, vz = fz * this.vf + fx * this.vl;
    this.x += vx * dt; this.z += vz * dt;

    let me: Solid | null = null;
    for (const o of others) {
      if (solid(o) && this.world) {
        if (Math.abs(o.x - this.x) > 5 || Math.abs(o.z - this.z) > 5) continue; me ??= { x: this.x, z: this.z, h: this.h, y: this.y, vx, vz, w: -this.spin, m: spec.mass }; me.hit = 0;
        const hit = collide(me, o); if (!hit) continue; this.x = me.x; this.z = me.z; vx = me.vx; vz = me.vz; this.spin = clamp(-me.w, -7, 7);
        if (me.hit > 0.4) { this.bump = Math.max(this.bump, me.hit * 0.035); if (me.hit > 3) this.charge = 0; if (me.hit > this.crash.speed) this.crash = { speed: me.hit, x: -me.hx!, z: me.hz! }; } continue;
      }
      const dx = this.x - o.x, dz = this.z - o.z, d = Math.hypot(dx, dz);
      if (d < 2.5 && d > 0.01) {
        const nx = dx / d, nz = dz / d, into = Math.min(0, (vx - (o.vx ?? 0)) * nx + (vz - (o.vz ?? 0)) * nz), give = o.vx === undefined ? 0.35 : 0.6;
        this.x += nx * (2.5 - d) * 0.5; this.z += nz * (2.5 - d) * 0.5;
        vx -= nx * into * give; vz -= nz * into * give;
        this.bump = Math.max(this.bump, -into * 0.03); this.felt(-into * 0.5, -nx, -nz);
      }
    }

    if (this.world) {
      const g = this.world.ground(this.x, this.z, this.y), run = this.vf * dt;
      if (Math.abs(run) > 0.02) this.climb += (clamp((g.y - this.y) / run, -0.14, 0.14) - this.climb) * Math.min(1, dt * 10); else this.climb *= 0.98;
      this.y = g.y; this.hold = g.grip;
    }
    [vx, vz] = this.world ? this.obstacles(this.world, vx, vz) : this.barriers(vx, vz, dt);
    const gx = Math.sin(this.h), gz = Math.cos(this.h);
    this.vf = vx * gx + vz * gz; this.vl = -vx * gz + vz * gx;
    this.flags = (drifting ? DRIFT : 0) | (boosting ? BOOST : 0) | (c.brake > 0 ? BRAKE : 0);
  }

  get body(): Solid { const s = Math.sin(this.h), c = Math.cos(this.h); return { x: this.x, z: this.z, y: this.y, h: this.h, w: -this.spin, m: this.spec.mass, vx: s * this.vf - c * this.vl, vz: c * this.vf + s * this.vl, hit: 0 }; }
  /** Takes over what a crash did to this car's body. */
  absorb(b: Solid) {
    if (!b.hit) return; const s = Math.sin(this.h), c = Math.cos(this.h); this.x = b.x; this.z = b.z; this.vf = b.vx * s + b.vz * c; this.vl = -b.vx * c + b.vz * s; this.spin = clamp(-b.w, -7, 7);
    if (b.hit > 0.4) { this.bump = Math.max(this.bump, b.hit * 0.035); if (b.hit > this.crash.speed) this.crash = { speed: b.hit, x: -b.hx!, z: b.hz! }; } b.hit = 0;
  }

  /** Remembers a hit for the damage: how hard, and the direction from the middle of the car. */
  private felt(speed: number, dx: number, dz: number) {
    if (speed <= this.crash.speed) return;
    const hx = Math.sin(this.h), hz = Math.cos(this.h), k = 2 / (Math.hypot(dx, dz) || 1);
    this.crash = { speed, x: clamp((dx * hz - dz * hx) * k, -1, 1), z: (dx * hx + dz * hz) * k };
  }

  /** Walls and other solid things in the open world, felt at the nose, middle and tail. */
  private obstacles(w: World, vx: number, vz: number): [number, number] {
    for (const along of [1.45, -1.45, 0]) {
      const hx = Math.sin(this.h), hz = Math.cos(this.h), hit = w.touch(this.x + hx * along, this.z + hz * along, 0.92, this.y);
      if (!hit) continue;
      const { nx, nz } = hit;
      this.x += nx * hit.depth; this.z += nz * hit.depth;
      const into = -(vx * nx + vz * nz);
      if (into <= 0) continue;
      vx += nx * into * 1.15; vz += nz * into * 1.15;
      const speed = Math.hypot(vx, vz), scrub = Math.max(0, 1 - (into * 0.16) / Math.max(speed, 1)); vx *= scrub; vz *= scrub;
      // a push on one end turns the car, so it slides off corners instead of sticking to them
      const lever = along * (nx * -hz + nz * hx);
      this.spin = Math.max(-4, Math.min(4, this.spin * Math.exp(-into * 0.1) + lever * Math.min(into, 9) * 0.16));
      this.bump = Math.max(this.bump, into * 0.05); if (into > 3) this.charge = 0;
      this.felt(into, -nx * 0.95 + hx * along, -nz * 0.95 + hz * along);
    }
    return [vx, vz];
  }

  private barriers(vx: number, vz: number, dt: number): [number, number] {
    const fx = Math.sin(this.h), fz = Math.cos(this.h);
    this.near = nearest(this.x, this.z, this.near.i);
    const n = this.near;
    for (const p of PADS) if (Math.abs(deltaS(p.s, n.s)) < 3.5 && Math.abs(n.lat - p.lat) < 2.3) { if (this.turbo < 0.6) this.padHit = true; this.turbo = Math.max(this.turbo, 0.95); }
    if (Math.abs(n.lat) > WALL) {
      const side = Math.sign(n.lat), rx = -n.tz * side, rz = n.tx * side;
      this.x = n.x + rx * WALL; this.z = n.z + rz * WALL; n.lat = side * WALL;
      const out = vx * rx + vz * rz;
      if (out > 0) {
        vx -= rx * out * 1.08; vz -= rz * out * 1.08;
        // scraping costs speed in step with how hard the car leans on the barrier
        const along = Math.hypot(vx, vz), scrub = Math.max(0, 1 - (out * 0.16) / Math.max(along, 1)); vx *= scrub; vz *= scrub;
        this.bump = Math.max(this.bump, out * 0.05); if (out > 3) this.charge = 0;
        // turn the nose along the wall so it never gets stuck
        const dir = fx * n.tx + fz * n.tz >= 0 ? 1 : -1;
        const want = Math.atan2(n.tx * dir, n.tz * dir);
        this.h += Math.atan2(Math.sin(want - this.h), Math.cos(want - this.h)) * Math.min(1, out * 0.03 + dt * 7); this.spin *= Math.exp(-out * 0.15 - dt * 12);
      }
    }
    return [vx, vz];
  }
}
