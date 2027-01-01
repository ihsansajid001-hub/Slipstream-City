// The traffic lights themselves: a pole with three lamps at every stop line.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { directOnly, SHADE, shadowOnly } from "./batch.ts";
import { lit } from "./light.ts";
import { lamp, signals } from "./signals.ts";

const ON = [new THREE.Color(0.15, 5, 1.6), new THREE.Color(7, 2.6, 0.1), new THREE.Color(8, 0.25, 0.1)], OFF = [new THREE.Color(0.004, 0.03, 0.015), new THREE.Color(0.04, 0.02, 0.002), new THREE.Color(0.04, 0.003, 0.002)];
export class TrafficLights extends THREE.Group {
  private lamps: THREE.InstancedMesh; private all = signals.flatMap((s) => s.poles.map((p) => ({ s, p }))); private next = 0; private shade: THREE.InstancedMesh; private m = new THREE.Matrix4(); private body: THREE.InstancedMesh;
  constructor() {
    super(); const n = this.all.length, box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const g = mergeGeometries([new THREE.CylinderGeometry(0.07, 0.09, 4.4, 10).translate(0, 2.2, 0), box(0.36, 1.08, 0.2, 0, 3.7, 0.12), box(0.52, 1.24, 0.03, 0, 3.7, 0.02), ...[0, 1, 2].map((i) => box(0.3, 0.03, 0.2, 0, 4.17 - i * 0.33, 0.3))]);
    const body = new THREE.InstancedMesh(g, lit(new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.55, metalness: 0.2 }), { key: "signal" }), n), bulbs = (this.lamps = new THREE.InstancedMesh(new THREE.CircleGeometry(0.125, 10), new THREE.MeshBasicMaterial(), n * 3)), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    this.all.forEach(({ p }, i) => { const h = p.h + Math.PI, s = Math.sin(h), c = Math.cos(h); q.setFromAxisAngle(up, h); body.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, 0, p.z), q, one)); for (let k = 0; k < 3; k++) { bulbs.setMatrixAt(i * 3 + k, m.compose(new THREE.Vector3(p.x + s * 0.235, 3.37 + k * 0.33, p.z + c * 0.235), q, one)); bulbs.setColorAt(i * 3 + k, OFF[k]); } });
    body.frustumCulled = bulbs.frustumCulled = false; this.body = body; this.shade = shadowOnly(g, body.material as THREE.Material, 48); this.add(directOnly(body), bulbs, this.shade);
  }
  update(seconds: number, dt: number, x: number, z: number) { if ((this.next -= dt) > 0) return; this.next = 0.2; let n = 0; this.all.forEach(({ p }, i) => { if (n < 48 && Math.hypot(p.x - x, p.z - z) < SHADE + 14) { this.body.getMatrixAt(i, this.m); this.shade.setMatrixAt(n++, this.m); } }); this.shade.userData.near = n; this.shade.instanceMatrix.needsUpdate = true; this.all.forEach(({ s, p }, i) => { const on = lamp(s, p.group, seconds); for (let k = 0; k < 3; k++) this.lamps.setColorAt(i * 3 + k, k === on ? ON[k] : OFF[k]); }); this.lamps.instanceColor!.needsUpdate = true; }
}
