import { deltaS, gridSlot, nearest, PADS, WALL, type Near } from "../shared/track.ts";
import { BOOST, BOOST_SPEED, BRAKE, DRIFT, MAX_SPEED } from "../shared/protocol.ts";

export interface Controls { steer: number; gas: number; brake: number; drift: boolean; boost: boolean }

/** Arcade handling: heading and velocity are separate, and grip pulls them together. */
export class CarPhysics {
  x = 0; z = 0; h = 0;
  vf = 0; vl = 0; // forward and sideways speed
  steer = 0; boost = 0.4; flags = 0;
  turbo = 0; // seconds of free boost left, from a drift, a pad or a perfect start
  charge = 0; // seconds of drifting banked towards the next turbo
  draft = 0; // 0..1, how well we are tucked in behind another car
  wet = 0; // 0 dry, 1 raining: less grip, so the car slides wider
  padHit = false; // consumed by sound
  bump = 0; // strength of the last hit, consumed by sound and camera
  near: Near = nearest(0, -30);

  place(slot: number) {
    const g = gridSlot(slot);
    this.set(g.x, g.z, Math.atan2(g.tx, g.tz));
    this.boost = 0.4;
  }
  set(x: number, z: number, h: number) {
    Object.assign(this, { x, z, h, vf: 0, vl: 0, steer: 0, flags: 0, turbo: 0, charge: 0, draft: 0 });
    this.near = nearest(x, z);
  }

  /** True when pointing against the race direction. */
  get wrongWay() { return Math.sin(this.h) * this.near.tx + Math.cos(this.h) * this.near.tz < -0.35 && this.vf > 4; }

  step(dt: number, c: Controls, others: { x: number; z: number }[]) {
    this.steer += (c.steer - this.steer) * Math.min(1, dt * 9);
    const drifting = c.drift && this.vf > 14 && (Math.abs(this.steer) > 0.15 || Math.abs(this.vl) > 1.5);
    // hold a drift, then let go for a free burst: longer drift, longer burst
    if (drifting) this.charge = Math.min(2, this.charge + dt * Math.min(1, Math.abs(this.vl) / 4));
    else if (this.charge > 0) { if (this.charge > 0.45) this.turbo = Math.max(this.turbo, this.charge > 1.1 ? 1.3 : 0.65); this.charge = 0; }
    const spending = c.boost && this.boost > 0 && this.vf > 5 && this.turbo <= 0;
    const boosting = spending || this.turbo > 0;
    this.turbo = Math.max(0, this.turbo - dt);

    // slipstream: less air to push behind another car
    const hx = Math.sin(this.h), hz = Math.cos(this.h);
    const tucked = this.vf > 25 && others.some((o) => { const dx = o.x - this.x, dz = o.z - this.z, ahead = dx * hx + dz * hz; return ahead > 3 && ahead < 24 && Math.abs(dz * hx - dx * hz) < 2; });
    this.draft = Math.max(0, Math.min(1, this.draft + (tucked ? 1.4 : -2) * dt));
    this.boost = Math.max(0, Math.min(1, this.boost + (spending ? -0.32 : (drifting ? 0.2 : 0.025) + this.draft * 0.08) * dt));

    const top = boosting ? BOOST_SPEED : MAX_SPEED + this.draft * 5;
    const push = c.gas * (boosting ? 62 * Math.max(0, 1 - this.vf / (top * 1.12)) : (25 + this.draft * 8) * Math.max(0, 1 - this.vf / top));
    const drag = this.vf > top ? (this.vf - top) * 1.2 : (1 - c.gas) * 5 * Math.sign(this.vf);
    this.vf += (push - drag - (drifting ? 2 : 0)) * dt;
    if (c.brake) this.vf = this.vf > 0 ? Math.max(0, this.vf - 48 * c.brake * dt) || -0.01 : Math.max(-12, this.vf - 14 * dt);
    if (!c.gas && !c.brake && Math.abs(this.vf) < 0.3) this.vf = 0;

    // steer less sharply at speed, more while drifting
    const speed = Math.abs(this.vf);
    const rate = Math.min(1, speed / 9) * (2.3 - 1.15 * Math.min(1, speed / MAX_SPEED)) * (drifting ? 1.45 : 1);
    const turn = this.steer * rate * dt * Math.sign(this.vf || 1);
    this.h -= turn;
    // the car turns under its momentum, so some forward speed becomes sideways speed
    const sin = Math.sin(turn), cos = Math.cos(turn), vf = this.vf;
    this.vf = vf * cos + this.vl * sin;
    this.vl = this.vl * cos - vf * sin;
    const kept = this.vl * Math.exp(-(drifting ? 2.4 : 8.5 - 3.3 * this.wet) * dt);
    // grip turns most of the lost slide back into forward motion, never adding energy
    this.vf = Math.sign(this.vf) * Math.sqrt(this.vf ** 2 + (this.vl ** 2 - kept ** 2) * 0.8);
    this.vl = kept;

    const fx = Math.sin(this.h), fz = Math.cos(this.h);
    let vx = fx * this.vf - fz * this.vl, vz = fz * this.vf + fx * this.vl;
    this.x += vx * dt; this.z += vz * dt;

    for (const o of others) {
      const dx = this.x - o.x, dz = this.z - o.z, d = Math.hypot(dx, dz);
      if (d < 2.5 && d > 0.01) {
        const nx = dx / d, nz = dz / d, into = Math.min(0, vx * nx + vz * nz);
        this.x += nx * (2.5 - d) * 0.5; this.z += nz * (2.5 - d) * 0.5;
        vx -= nx * into * 0.35; vz -= nz * into * 0.35;
        this.bump = Math.max(this.bump, -into * 0.03);
      }
    }

    this.near = nearest(this.x, this.z, this.near.i);
    const n = this.near;
    for (const p of PADS) if (Math.abs(deltaS(p.s, n.s)) < 3.5 && Math.abs(n.lat - p.lat) < 2.3) { if (this.turbo < 0.6) this.padHit = true; this.turbo = Math.max(this.turbo, 0.95); }
    if (Math.abs(n.lat) > WALL) {
      const side = Math.sign(n.lat), rx = -n.tz * side, rz = n.tx * side;
      this.x = n.x + rx * WALL; this.z = n.z + rz * WALL; n.lat = side * WALL;
      const out = vx * rx + vz * rz;
      if (out > 0) {
        vx -= rx * out * 1.25; vz -= rz * out * 1.25;
        const scrub = Math.exp(-out * 0.012); vx *= scrub; vz *= scrub;
        this.bump = Math.max(this.bump, out * 0.05); if (out > 3) this.charge = 0;
        // turn the nose along the wall so it never gets stuck
        const dir = fx * n.tx + fz * n.tz >= 0 ? 1 : -1;
        const want = Math.atan2(n.tx * dir, n.tz * dir);
        this.h += Math.atan2(Math.sin(want - this.h), Math.cos(want - this.h)) * Math.min(1, out * 0.03);
      }
    }
    const gx = Math.sin(this.h), gz = Math.cos(this.h);
    this.vf = vx * gx + vz * gz; this.vl = -vx * gz + vz * gx;
    this.flags = (drifting ? DRIFT : 0) | (boosting ? BOOST : 0) | (c.brake > 0 ? BRAKE : 0);
  }
}
