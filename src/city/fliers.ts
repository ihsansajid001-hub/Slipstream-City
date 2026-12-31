// Life above the streets: flocks of birds, kites circling the towers, bats at dusk, and airliners passing over.
// No people or animals live in this city; only things that fly.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ground, props, touch } from "../../shared/city.ts";
import { lit, U } from "./light.ts";

const COUNT = 170, GROUPS = 4, EACH = 7;
/** A small bird: body, tail and two wings that bend halfway. `aWing` says how far out on the wing a point is, and on which side. */
function birdGeometry() {
  const p: number[] = [], n: number[] = [], w: number[] = [], i: number[] = [], v = (x: number, y: number, z: number, wing: number, up = 1) => { p.push(x, y, z); const l = Math.hypot(x, up); n.push(x / l * 0.3, up, 0); w.push(wing); return w.length - 1; };
  const nose = v(0, 0.01, 0.24, 0), tail = v(0, 0.02, -0.2, 0), top = v(0, 0.07, 0.05, 0), low = v(0, -0.06, 0.05, 0, -1), l = v(-0.055, 0, 0.04, 0), r = v(0.055, 0, 0.04, 0); i.push(nose, top, l, nose, r, top, tail, l, top, tail, top, r, nose, l, low, nose, low, r, tail, low, l, tail, r, low);
  const t0 = v(-0.06, 0.02, -0.33, 0), t1 = v(0.06, 0.02, -0.33, 0); i.push(tail, t0, t1);
  for (const s of [-1, 1]) { const a = v(0.03 * s, 0.03, 0.12, 0), b = v(0.03 * s, 0.03, -0.07, 0), c = v(0.24 * s, 0.03, 0.14, 0.24 * s), d = v(0.24 * s, 0.03, -0.06, 0.24 * s), e = v(0.52 * s, 0.03, 0, 0.52 * s); i.push(a, c, b, c, d, b, c, e, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3)); g.setAttribute("aWing", new THREE.Float32BufferAttribute(w, 1)); g.setIndex(i); return g;
}
function planeGeometry() {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, sweep = 0) => { const g = new THREE.BoxGeometry(w, h, d), p = g.attributes.position; for (let k = 0; k < p.count; k++) p.setZ(k, p.getZ(k) * (1 - 0.6 * Math.abs(p.getX(k)) / (w || 1)) - Math.abs(p.getX(k)) * sweep); return g.translate(x, y, z); };
  return mergeGeometries([new THREE.CylinderGeometry(2, 2, 34, 14).rotateX(Math.PI / 2), new THREE.SphereGeometry(2, 14, 10).scale(1, 1, 2).translate(0, 0, 17), new THREE.ConeGeometry(2, 9, 14).rotateX(-Math.PI / 2).translate(0, 0.4, -21.4), box(36, 0.5, 6, 0, -0.8, 2, 0.45), box(13, 0.35, 3.4, 0, 1, -22, 0.4), new THREE.BoxGeometry(0.4, 7, 4).translate(0, 5, -22), new THREE.CylinderGeometry(1.1, 0.9, 4, 10).rotateX(Math.PI / 2).translate(6, -2, 2), new THREE.CylinderGeometry(1.1, 0.9, 4, 10).rotateX(Math.PI / 2).translate(-6, -2, 2)].map((g) => { g.deleteAttribute("uv"); return g.index ? g.toNonIndexed() : g; }));
}
interface Perch { x: number; z: number; y: number; up: number; dx: number; dz: number }

export class Fliers extends THREE.Group {
  private birds: THREE.InstancedMesh; private flap = new THREE.InstancedBufferAttribute(new Float32Array((COUNT + GROUPS * EACH) * 2), 2); private plane: THREE.Mesh; private blink: THREE.Points;
  private perches: Perch[] = []; private spots = props.filter((p) => p.kind === "lamp"); private look = 0; private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, "YXZ"); private s = new THREE.Vector3(); private p = new THREE.Vector3(); private tint = new THREE.Color();
  constructor() {
    super(); const g = birdGeometry(); g.setAttribute("aFlap", this.flap);
    const mat = lit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide }), { key: "bird", vertVars: "attribute float aWing; attribute vec2 aFlap;", vertex: "{ float out1=abs(aWing), a=aFlap.x*aFlap.y, fold=step(.5,1.-aFlap.y)*step(aFlap.y,.02); transformed.y+=out1*a*.95+max(0.,out1-.24)*a*.7; transformed.x*=1.-.8*fold*step(.01,out1); transformed.z-=fold*out1*.3; }" });
    this.birds = new THREE.InstancedMesh(g, mat, COUNT + GROUPS * EACH); this.birds.frustumCulled = false; for (let i = 0; i < this.birds.count; i++) { const h = Math.abs(Math.sin(i * 78.2)) % 1; this.birds.setColorAt(i, this.tint.setRGB(0.05 + h * 0.12, 0.05 + h * 0.11, 0.055 + h * 0.11)); } this.add(this.birds);
    this.plane = new THREE.Mesh(planeGeometry(), lit(new THREE.MeshStandardMaterial({ color: 0xe4e8ec, roughness: 0.4 }), { key: "airliner" })); this.plane.frustumCulled = false; this.add(this.plane);
    const lights = new THREE.BufferGeometry(); lights.setAttribute("position", new THREE.Float32BufferAttribute([-18, -0.6, -6, 18, -0.6, -6, 0, 9, -23, 0, -2.2, 3], 3)); lights.setAttribute("color", new THREE.Float32BufferAttribute([4, 0.1, 0.1, 0.1, 3, 0.4, 5, 5, 5, 5, 0.3, 0.2], 3));
    this.blink = new THREE.Points(lights, new THREE.PointsMaterial({ size: 3.4, sizeAttenuation: false, vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })); this.plane.add(this.blink);
  }
  private set(i: number, x: number, y: number, z: number, h: number, bank: number, pitch: number, size: number, wing: number, beat: number) { this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e.set(-pitch, h, bank)), this.s.setScalar(size)); this.birds.setMatrixAt(i, this.m); this.flap.setXY(i, wing, beat); }

  /** `x`, `z` is where the camera is; `car` scares birds off the ground. `now` is the shared clock in seconds. */
  update(x: number, z: number, now: number, dt: number, hour: number, rain: number, car: { x: number; z: number; v: number }) {
    const night = hour < 5.8 || hour > 20.4, bats = (hour > 18.6 && hour < 20.8) || (hour > 5 && hour < 6.4), t = now % 86400, wet = rain > 0.45; let i = 0;
    // six flocks that wander over the streets round the camera, tighter and darker when they are bats at dusk
    for (let f = 0; f < 6; f++) for (let k = 0; k < 22; k++) {
      if ((night && !bats) || wet) { this.set(i++, 0, -50, 0, 0, 0, 0, 0.001, 0, 0); continue; }
      const cell = 520, w = 0.035 + f * 0.006, path = (s: number): [number, number] => [Math.sin(s * w + f * 2.1) * 170 + Math.sin(s * w * 2.7 + f) * 60, Math.cos(s * w * 0.8 + f * 1.3) * 170 + Math.sin(s * w * 2.1 + f * 4) * 60], late = t - (k % 11) * 0.16, [a, b] = path(late), [a2, b2] = path(late + 0.2), side = ((k % 5) - 2) * (bats ? 2.6 : 1.5) + Math.sin(t * 1.3 + k * 1.7) * 0.8, h = Math.atan2(a2 - a, b2 - b), cx = (Math.round(x / cell) + (f % 3) - 1) * cell * 0.55, cz = (Math.round(z / cell) + (f >> 1) - 1) * cell * 0.55;
      const beat = bats ? 1 : 0.35 + 0.65 * Math.max(0, Math.sin(t * 0.9 + k * 0.7 + f)); this.set(i++, cx + a + Math.cos(h) * side, 26 + f * 9 + Math.sin(t * 0.21 + f) * 9 + Math.sin(t * 1.9 + k * 2.4) * (bats ? 2.4 : 0.7) + (k >> 2) * 0.5, cz + b - Math.sin(h) * side, h, Math.sin(t * 0.7 + k) * 0.25, 0, bats ? 0.95 : 1.05 + (f % 2) * 0.35, Math.sin(t * (bats ? 21 : 13) + k * 1.9), beat);
    }
    // brahminy kites, wings held still, turning in warm air by day
    for (let k = 0; k < COUNT - 132; k++) { const on = !night && !wet && k < 9, a = t * (0.09 + (k % 3) * 0.02) + k * 2.1, r = 45 + (k % 4) * 18; if (on) this.set(i++, x * 0.9 + Math.sin(k * 5.1) * 330 + Math.cos(a) * r, 95 + k * 11, z * 0.9 + Math.cos(k * 3.7) * 330 + Math.sin(a) * r, -a, 0.35, 0, 2.6, 0.12 + (Math.sin(t * 0.4 + k * 3) > 0.92 ? Math.sin(t * 6) * 0.5 : 0), 1); else this.set(i++, 0, -50, 0, 0, 0, 0, 0.001, 0, 0); }
    // mynas and pigeons on the pavement, which burst into the air when a car comes close
    if ((this.look -= dt) < 0) { this.look = 0.5; this.perches = this.perches.filter((p) => Math.hypot(p.x - x, p.z - z) < 170 && p.up < 9); if (!night && !wet && this.perches.length < GROUPS) { const near = this.spots.filter((p) => { const d = Math.hypot(p.x - x, p.z - z); return p.y < 0.5 && d > 45 && d < 140 && !this.perches.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 30); }), s = near[Math.floor(Math.random() * near.length)]; if (s) { const px = s.x - Math.sin(s.a) * 0.9, pz = s.z - Math.cos(s.a) * 0.9; if (!touch(px, pz, 1.2, 0)) this.perches.push({ x: px, z: pz, y: ground(px, pz, 0).y, up: 0, dx: -Math.sin(s.a), dz: -Math.cos(s.a) }); } } }
    for (let g = 0; g < GROUPS; g++) { const o = this.perches[g]; if (o && (o.up || night || Math.hypot(o.x - car.x, o.z - car.z) < 7 + Math.abs(car.v) * 0.55)) { if (!o.up) { const d = Math.hypot(o.x - car.x, o.z - car.z) || 1; o.dx = o.dx * 0.6 + ((o.x - car.x) / d) * 0.6; o.dz = o.dz * 0.6 + ((o.z - car.z) / d) * 0.6; } o.up += dt; }
      for (let k = 0; k < EACH; k++) { if (!o) { this.set(i++, 0, -50, 0, 0, 0, 0, 0.001, 0, 0); continue; } const a = k * 2.4, r = 0.35 + k * 0.17, u = Math.max(0, o.up - k * 0.05), spread = (k - 3) * 0.13, vx = o.dx * Math.cos(spread) - o.dz * Math.sin(spread), vz = o.dz * Math.cos(spread) + o.dx * Math.sin(spread), out = u * u * 1.1 + u * 2.2, sit = u === 0;
        this.set(i++, o.x + Math.cos(a) * r + vx * Math.min(out, 9 * u), o.y + 0.13 + (sit ? 0 : u * 3.6 + u * u * 0.45) + (sit ? Math.max(0, Math.sin(t * 5 + k * 9)) * 0.015 : 0), o.z + Math.sin(a) * r + vz * Math.min(out, 9 * u), sit ? a + Math.floor(t * 0.4 + k * 0.37) * 1.3 : Math.atan2(vx, vz), 0, sit ? Math.max(0, Math.sin(t * 2.3 + k * 4)) * -0.5 : 0.35, 0.62, sit ? 0 : Math.sin(t * 34 + k), sit ? 0 : 1); } }
    this.birds.instanceMatrix.needsUpdate = this.flap.needsUpdate = true;
    // an airliner crosses the city every two minutes
    const n = Math.floor(t / 120), f = (t / 120) % 1, a = Math.sin(n * 12.9) * 3, s = (f - 0.5) * 9000, off = Math.sin(n * 5.3) * 900; this.plane.position.set(Math.sin(a) * s + Math.cos(a) * off, 950 + Math.sin(n) * 150, Math.cos(a) * s - Math.sin(a) * off); this.plane.rotation.set(0, a, 0); this.plane.visible = Math.abs(s) < 4200; (this.blink.material as THREE.PointsMaterial).opacity = (0.12 + U.uNight.value) * (Math.floor(now * 1.6) % 2 ? 1 : 0.35);
  }
}
