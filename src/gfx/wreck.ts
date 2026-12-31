// What a crash leaves behind: glass, paint chips and plastic that bounce along the road, and rubber on the tarmac.
import * as THREE from "three";

const PIECES = 220, MARKS = 700, UP = new THREE.Vector3(0, 1, 0);
interface Piece { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; axis: THREE.Vector3; turn: number; size: THREE.Vector3; age: number; floor: number }
export class Debris extends THREE.InstancedMesh {
  private list: Piece[] = []; private next = 0; private m = new THREE.Matrix4(); private spin = new THREE.Quaternion();
  constructor() { super(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.2 }), PIECES); this.frustumCulled = false; this.castShadow = true; for (let i = 0; i < PIECES; i++) { this.setMatrixAt(i, this.m.makeScale(0, 0, 0)); this.setColorAt(i, new THREE.Color(1, 1, 1)); } }
  /** Throws `n` pieces from a place, carried along with the car. */
  burst(x: number, y: number, z: number, vx: number, vz: number, n: number, paint: number) {
    const r = () => Math.random() - 0.5; for (let i = 0; i < n; i++) {
      const k = this.next++ % PIECES, kind = Math.random(), glass = kind < 0.5, size = glass ? 0.02 + Math.random() * 0.03 : 0.03 + Math.random() ** 2 * 0.2, speed = 2 + Math.random() * 5;
      this.list[k] = { p: new THREE.Vector3(x + r() * 0.8, y + r() * 0.4, z + r() * 0.8), v: new THREE.Vector3(vx * 0.55 + r() * speed * 2, 1 + Math.random() * 4.5, vz * 0.55 + r() * speed * 2), q: new THREE.Quaternion().random(), axis: new THREE.Vector3(r(), r(), r()).normalize(), turn: 6 + Math.random() * 16, size: new THREE.Vector3(size, glass ? 0.006 : 0.012 + Math.random() * 0.02, size * (0.3 + Math.random() * 0.8)), age: 0, floor: y - 0.6 };
      this.setColorAt(k, glass ? new THREE.Color(0.55, 0.68, 0.7) : kind < 0.78 ? new THREE.Color(paint) : new THREE.Color(0.02, 0.022, 0.025));
    } this.instanceColor!.needsUpdate = true;
  }
  update(dt: number) {
    let moved = false; this.list.forEach((o, i) => {
      if (!o || o.age > 25) return; const rest = o.v.lengthSq() < 0.02 && o.p.y - o.floor < 0.05; o.age += dt; if (rest && o.age < 24) return; moved = true;
      o.v.y -= 9.8 * dt; o.p.addScaledVector(o.v, dt); if (o.p.y < o.floor + 0.015) { o.p.y = o.floor + 0.015; o.v.y = Math.abs(o.v.y) > 0.8 ? -o.v.y * 0.35 : 0; const k = Math.exp(-dt * 5) * 0.96; o.v.x *= k; o.v.z *= k; o.turn *= 0.9; if (o.v.y === 0 && Math.hypot(o.v.x, o.v.z) < 0.14) { o.v.set(0, 0, 0); o.q.setFromAxisAngle(UP, i); } }
      o.q.premultiply(this.spin.setFromAxisAngle(o.axis, o.turn * dt * Math.min(1, o.v.length()))); this.setMatrixAt(i, this.m.compose(o.p, o.q, o.age > 24 ? o.size.multiplyScalar(0.8) : o.size));
    }); if (moved) this.instanceMatrix.needsUpdate = true;
  }
}

/** Black stripes where tyres slide or lock. The oldest are used again. */
export class Skids extends THREE.Mesh {
  private n = 0; private last = new Map<number, [number, number, number]>();
  constructor() {
    const g = new THREE.BufferGeometry(), index: number[] = []; for (let i = 0; i < MARKS; i++) index.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3);
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MARKS * 12), 3)); g.setAttribute("aDark", new THREE.BufferAttribute(new Float32Array(MARKS * 8), 2)); g.setIndex(index);
    super(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, vertexShader: "attribute vec2 aDark; varying vec2 vD; void main(){ vD=aDark; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: "varying vec2 vD; void main(){ float e=1.-abs(vD.y); gl_FragColor=vec4(vec3(.008),vD.x*smoothstep(0.,.35,e)*(.75+.25*sin(vD.y*14.))); }" }));
    this.frustumCulled = false; this.renderOrder = 9;
  }
  /** Carries on the stripe of one wheel, or ends it when `dark` is 0. */
  roll(wheel: number, x: number, y: number, z: number, dark: number) {
    const was = this.last.get(wheel); if (dark <= 0) { this.last.delete(wheel); return; } if (!was) { this.last.set(wheel, [x, z, dark]); return; } const dx = x - was[0], dz = z - was[1], l = Math.hypot(dx, dz); if (l < 0.35) return; this.last.set(wheel, [x, z, dark]); if (l > 6) return;
    const i = this.n++ % MARKS, nx = (-dz / l) * 0.115, nz = (dx / l) * 0.115, a = this.geometry.attributes, p = a.position as THREE.BufferAttribute, d = a.aDark as THREE.BufferAttribute, h = y + 0.02;
    p.setXYZ(i * 4, was[0] - nx, h, was[1] - nz); p.setXYZ(i * 4 + 1, was[0] + nx, h, was[1] + nz); p.setXYZ(i * 4 + 2, x - nx, h, z - nz); p.setXYZ(i * 4 + 3, x + nx, h, z + nz); for (const [k, v, e] of [[0, was[2], -1], [1, was[2], 1], [2, dark, -1], [3, dark, 1]]) d.setXY(i * 4 + k, v, e); p.needsUpdate = d.needsUpdate = true;
  }
}
