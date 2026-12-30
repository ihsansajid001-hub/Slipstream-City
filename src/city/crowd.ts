// Parked cars now, moving traffic later: detailed copies close by, plain shapes further away.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ground, HALF_X, HALF_Z, parked } from "../../shared/city.ts";
import { CROWD_COLORS, crowdCar } from "./cars.ts";

/** Everyday cars seen in the streets. `model` in the city data picks one. */
const MODELS = ["semut", "tupai", "taring"], LENGTH = [0.84, 0.9, 1.08], NEAR = 48, FAR = 260, CELL = 90;
export interface Moving { x: number; y: number; z: number; h: number; model: number; color: number; /** lights on */ on: number }

/** A few plain boxes in the same colours, for cars too far away to tell apart. */
function plainCar() {
  const part = (g: THREE.BufferGeometry, v: number, l: number, rough: number) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([v, l, rough], i * 3); g.setAttribute("aTone", new THREE.BufferAttribute(a, 3)); g.deleteAttribute("uv"); return g; };
  const cabin = new THREE.BoxGeometry(1.5, 0.52, 2.3), p = cabin.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) * 0.8, p.getY(i), p.getZ(i) * 0.68); cabin.computeVertexNormals();
  return mergeGeometries([part(new THREE.BoxGeometry(1.76, 0.56, 4.3).translate(0, 0.6, 0), 1, 0, 0.3), part(cabin.translate(0, 1.12, -0.25), 0.025, 0, 0.05), part(new THREE.BoxGeometry(1.8, 0.36, 3.5).translate(0, 0.24, 0), 0.02, 0, 0.8), part(new THREE.BoxGeometry(1.5, 0.12, 0.04).translate(0, 0.68, 2.16), 0.8, 1, 0.3), part(new THREE.BoxGeometry(1.5, 0.12, 0.04).translate(0, 0.74, -2.16), 0.3, 2, 0.3)]);
}

export class Crowd extends THREE.Group {
  private near: THREE.InstancedMesh[] = []; private far: THREE.InstancedMesh | null = null;
  private cells = new Map<string, Moving[]>(); private list: { c: Moving; d: number }[] = [];
  constructor() {
    super();
    for (const c of parked) { const k = this.key(c.x, c.z); let l = this.cells.get(k); if (!l) this.cells.set(k, (l = [])); l.push({ x: c.x, z: c.z, y: ground(c.x, c.z, 0).y, h: c.a, model: c.model, color: c.color, on: 0 }); }
    void Promise.all(MODELS.map(crowdCar)).then((made) => {
      const add = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => { g.setAttribute("aOn", new THREE.InstancedBufferAttribute(new Float32Array(n), 1)); const o = new THREE.InstancedMesh(g, m, n); o.setColorAt(0, CROWD_COLORS[0]); o.count = 0; o.frustumCulled = false; o.castShadow = o.receiveShadow = true; this.add(o); return o; };
      this.near = made.map((m) => add(m.geometry, m.material, NEAR)); this.far = add(plainCar(), made[0].material, FAR);
    }).catch((e) => console.warn(e));
  }
  private key(x: number, z: number) { return `${Math.floor((x + HALF_X) / CELL)},${Math.floor((z + HALF_Z) / CELL)}`; }
  /** Draws the parked cars round (x, z), and any `moving` ones, out to `reach` metres. */
  update(x: number, z: number, reach: number, moving: Moving[] = []) {
    if (!this.far) return; const list = this.list; list.length = 0;
    const put = (c: Moving) => { const d = Math.hypot(c.x - x, c.z - z); if (d < reach) list.push({ c, d }); };
    for (let a = -reach; a < reach + CELL; a += CELL) for (let b = -reach; b < reach + CELL; b += CELL) this.cells.get(this.key(x + a, z + b))?.forEach(put);
    moving.forEach(put); list.sort((a, b) => a.d - b.d);
    for (const m of this.near) m.count = 0; this.far.count = 0; let close = 0;
    for (const { c, d } of list) {
      const detailed = d < 75 && close < NEAR, o: THREE.InstancedMesh = detailed ? this.near[c.model % 3] : this.far; if (o.count >= (detailed ? NEAR : FAR)) break; if (detailed) close++;
      const s = Math.sin(c.h), k = Math.cos(c.h), l = detailed ? 1 : LENGTH[c.model % 3], e = o.instanceMatrix.array as Float32Array, i = o.count * 16;
      e[i] = k; e[i + 1] = 0; e[i + 2] = -s; e[i + 3] = 0; e[i + 4] = 0; e[i + 5] = 1; e[i + 6] = 0; e[i + 7] = 0; e[i + 8] = s * l; e[i + 9] = 0; e[i + 10] = k * l; e[i + 11] = 0; e[i + 12] = c.x; e[i + 13] = c.y; e[i + 14] = c.z; e[i + 15] = 1;
      (o.geometry.attributes.aOn.array as Float32Array)[o.count] = c.on; o.setColorAt(o.count++, CROWD_COLORS[c.color % CROWD_COLORS.length]);
    }
    for (const o of [...this.near, this.far]) { o.instanceMatrix.needsUpdate = true; o.instanceColor!.needsUpdate = true; o.geometry.attributes.aOn.needsUpdate = true; o.visible = o.count > 0; }
  }
}
