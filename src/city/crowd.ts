// Parked cars and moving traffic: seven everyday models, with lighter copies further away.
import * as THREE from "three";
import { ground, HALF_X, HALF_Z, parked } from "../../shared/city.ts";
import { directOnly, shadowOnly, simpler, underCars } from "./batch.ts";
import { CROWD_COLORS, everyday } from "./cars.ts";

const KINDS = 7, NEAR = 26, FAR = 90, CELL = 90;
export interface Moving { x: number; y: number; z: number; h: number; model: number; color: number; /** lights on */ on: number; brake?: number; hazard?: number; /** crushed nose, tail, left and right, 0 to 1 */ hurt?: number[] }

const NONE = [0, 0, 0, 0];
export class Crowd extends THREE.Group {
  private near: THREE.InstancedMesh[] = []; private far: THREE.InstancedMesh[] = []; private shade: THREE.InstancedMesh[] = []; private twin: THREE.InstancedMesh[] = []; private under = underCars(160);
  private cells = new Map<string, Moving[]>(); private list: { c: Moving; d: number }[] = [];
  constructor() {
    super(); this.add(this.under);
    for (const c of parked) { const k = this.key(c.x, c.z); let l = this.cells.get(k); if (!l) this.cells.set(k, (l = [])); l.push({ x: c.x, z: c.z, y: ground(c.x, c.z, 0).y, h: c.a, model: c.model, color: c.color, on: 0 }); }
    void everyday().then(({ near, far, material }) => {
      const add = (g: THREE.BufferGeometry, n: number) => { g.setAttribute("aOn", new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute("aHurt", new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)); const o = new THREE.InstancedMesh(g, material, n); o.setColorAt(0, CROWD_COLORS[0]); o.count = 0; o.frustumCulled = false; o.receiveShadow = true; this.add(o); return o; };
      this.near = near.map((g) => directOnly(add(g, NEAR))); this.far = far.map((g) => add(g, FAR)); this.shade = far.map((g) => { const o = shadowOnly(g, material, NEAR + 20); this.add(o); return o; });
      this.twin = this.near.map((n, i) => { const g = far[i].clone(); for (const k of ["aOn", "aHurt"]) g.setAttribute(k, n.geometry.attributes[k]); const o = simpler(n, g); this.add(o); return o; });
    }).catch((e) => console.warn(e));
  }
  private key(x: number, z: number) { return `${Math.floor((x + HALF_X) / CELL)},${Math.floor((z + HALF_Z) / CELL)}`; }
  /** Draws the parked cars round (x, z), and any `moving` ones, out to `reach` metres. Full detail is only for those close by and ahead of a viewer looking along (dx, dz). */
  update(x: number, z: number, reach: number, moving: Moving[] = [], dx = 0, dz = 0) {
    if (!this.far.length) return; const list = this.list; list.length = 0;
    const put = (c: Moving) => { const d = Math.hypot(c.x - x, c.z - z); if (d < reach) list.push({ c, d }); };
    for (let a = -reach; a < reach + CELL; a += CELL) for (let b = -reach; b < reach + CELL; b += CELL) this.cells.get(this.key(x + a, z + b))?.forEach(put);
    moving.forEach(put); list.sort((a, b) => a.d - b.d);
    for (const m of [...this.near, ...this.far]) m.count = 0; for (const m of this.shade) m.userData.near = 0; this.under.count = 0;
    for (const { c, d } of list) {
      const kind = (c.model * 3 + c.color) % KINDS, detailed = d < 40 && (d < 9 || (c.x - x) * dx + (c.z - z) * dz > d * 0.35) && this.near[kind].count < NEAR, o = (detailed ? this.near : this.far)[kind]; if (o.count >= (detailed ? NEAR : FAR)) continue;
      const s = Math.sin(c.h), k = Math.cos(c.h), e = o.instanceMatrix.array as Float32Array, i = o.count * 16;
      e[i] = k; e[i + 1] = 0; e[i + 2] = -s; e[i + 3] = 0; e[i + 4] = 0; e[i + 5] = 1; e[i + 6] = 0; e[i + 7] = 0; e[i + 8] = s; e[i + 9] = 0; e[i + 10] = k; e[i + 11] = 0; e[i + 12] = c.x; e[i + 13] = c.y; e[i + 14] = c.z; e[i + 15] = 1;
      if (d < 130 && this.under.count < 160) (this.under.instanceMatrix.array as Float32Array).set(e.subarray(i, i + 16), this.under.count++ * 16); const dark = this.shade[kind]; if (d < 70 && dark.userData.near < NEAR + 20) (dark.instanceMatrix.array as Float32Array).set(e.subarray(i, i + 16), dark.userData.near++ * 16);
      (o.geometry.attributes.aOn.array as Float32Array).set([c.on, c.brake ?? 0, c.hazard ?? 0], o.count * 3); (o.geometry.attributes.aHurt.array as Float32Array).set(c.hurt ?? NONE, o.count * 4); o.setColorAt(o.count++, CROWD_COLORS[c.color % CROWD_COLORS.length]);
    }
    this.under.instanceMatrix.needsUpdate = true; for (const o of [...this.near, ...this.far]) { o.instanceMatrix.needsUpdate = true; o.instanceColor!.needsUpdate = true; o.geometry.attributes.aOn.needsUpdate = o.geometry.attributes.aHurt.needsUpdate = true; o.visible = o.count > 0; } for (const o of this.shade) o.instanceMatrix.needsUpdate = true; this.twin.forEach((o, i) => { o.count = this.near[i].count; o.visible = o.count > 0; });
  }
}
