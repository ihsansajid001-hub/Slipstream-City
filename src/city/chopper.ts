// The police helicopter: from heat three it follows the roads behind the driver and lights the car up from above.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { lit, U } from "./light.ts";

const HEIGHT = 34, FASTEST = 58; // m/s: a car above 209 km/h leaves it behind
const plain = (g: THREE.BufferGeometry) => { g.deleteAttribute("uv"); return g.index ? g.toNonIndexed() : g; };

export class Chopper extends THREE.Group {
  /** seconds of fuel left while here, or until it comes back */
  private left = 0; private here = false; private trail: { x: number; y: number; z: number }[] = []; private rotor: THREE.Mesh; private tail: THREE.Mesh; private beam: THREE.Mesh; private pool: THREE.Mesh; private lamps: THREE.Mesh[] = []; private h = 0; private aim = new THREE.Vector3(); private to = new THREE.Vector3(); private v = new THREE.Vector3();
  constructor() {
    super(); this.visible = false;
    const body = mergeGeometries([new THREE.SphereGeometry(1.25, 18, 12).scale(1, 1.05, 1.9).translate(0, 0, 0.6), new THREE.CylinderGeometry(0.18, 0.5, 6, 10).rotateX(Math.PI / 2).translate(0, 0.35, -4), new THREE.BoxGeometry(0.12, 1.7, 0.9).translate(0, 0.9, -7), new THREE.BoxGeometry(2, 0.08, 0.5).translate(0, 0.4, -6.2), new THREE.CylinderGeometry(0.16, 0.3, 0.9, 8).translate(0, 1.6, 0.2), ...[-1, 1].flatMap((s) => [new THREE.CylinderGeometry(0.05, 0.05, 4, 6).rotateX(Math.PI / 2).translate(s * 1.1, -1.75, 0.5), new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6).translate(s * 0.95, -1.35, 1.4), new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6).translate(s * 0.95, -1.35, -0.4)])].map(plain));
    const skin = lit(new THREE.MeshStandardMaterial({ color: 0xdfe3e6, roughness: 0.35 }), { key: "chopper", vertVars: "varying vec3 vP;", vars: "varying vec3 vP;", vertex: "vP=position;", color: "diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.012,.035,.2),smoothstep(.02,.0,abs(vP.y+.15)-.32)); if(vP.z>1.1&&vP.y>.12&&vP.y<1.02) diffuseColor.rgb=vec3(.015,.02,.025);", rough: "if(vP.z>1.1&&vP.y>.12) roughnessFactor=.06;" });
    this.add(new THREE.Mesh(body, skin)); const blade = new THREE.MeshBasicMaterial({ color: 0x101214, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
    this.rotor = new THREE.Mesh(mergeGeometries([0, 1].map((k) => new THREE.BoxGeometry(10.5, 0.03, 0.32).rotateY(k * Math.PI / 2))), blade); this.rotor.position.set(0, 2.05, 0.2); this.tail = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.7, 0.14), blade); this.tail.position.set(0.14, 1, -7.1); this.add(this.rotor, this.tail);
    for (const k of [0, 1]) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial()); m.position.set(k ? 0.6 : -0.6, -1.2, 0.9); this.lamps.push(m); this.add(m); }
    const glow = (frag: string) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uK: { value: 1 } }, vertexShader: "varying vec2 vU; varying vec3 vN,vV; void main(){ vU=uv; vec4 p=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-p.xyz); gl_Position=projectionMatrix*p; }", fragmentShader: `uniform float uK; varying vec2 vU; varying vec3 vN,vV; void main(){ ${frag} }` });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 1, 1, 24, 1, true).translate(0, -0.5, 0), glow("gl_FragColor=vec4(vec3(.75,.85,1.)*uK*.05*vU.y*pow(abs(dot(vN,vV)),2.),1.);")); this.pool = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), glow("float d=length(vU-.5)*2.; gl_FragColor=vec4(vec3(.8,.88,1.)*uK*.05*smoothstep(1.,.55,d),1.);"));
    for (const m of [this.beam, this.pool]) { m.frustumCulled = false; m.renderOrder = 6; }
  }
  /** Things drawn apart from the body, so they do not turn with it. */
  get extras() { return [this.beam, this.pool]; }
  leave() { this.here = false; this.left = 14; this.trail = []; }
  /** Returns what happened: 1 it arrived, -1 it went home for fuel. */
  update(heat: number, car: { x: number; y: number; z: number }, dt: number) {
    let news = 0; this.left -= dt; if (heat < 3) { if (this.here) this.leave(); } else if (this.left < 0) { this.here = !this.here; this.left = this.here ? 48 : 30; news = this.here ? 1 : -1; if (this.here && !this.visible) this.position.set(car.x - 120, HEIGHT + 60, car.z - 120); }
    const last = this.trail.at(-1); if (!last || Math.hypot(last.x - car.x, last.z - car.z) > 3) this.trail.push({ x: car.x, y: car.y, z: car.z }); if (this.trail.length > 400) this.trail.shift();
    this.visible = this.here || (this.visible && this.position.y < HEIGHT + 110); this.beam.visible = this.pool.visible = this.visible && this.here && U.uNight.value > 0.15; if (!this.visible) return news;
    // fly along the driver's own path, a little behind, so it stays over open road
    const goal = this.trail[Math.max(0, this.trail.length - 6)] ?? car; this.to.set(goal.x, goal.y + HEIGHT + (this.here ? 0 : 140), goal.z); this.v.subVectors(this.to, this.position); const d = this.v.length(), step = Math.min(FASTEST * dt, d * Math.min(1, dt * 1.8)); this.v.multiplyScalar(d > 0.01 ? step / d : 0); this.position.add(this.v);
    const want = Math.atan2(car.x - this.position.x, car.z - this.position.z); this.h += Math.atan2(Math.sin(want - this.h), Math.cos(want - this.h)) * Math.min(1, dt * 1.6); this.rotation.set(Math.min(0.24, (step / Math.max(dt, 1e-3)) * 0.005), this.h, 0, "YXZ"); this.rotor.rotation.y += dt * 31; this.tail.rotation.x += dt * 47;
    const flash = Math.floor(U.uTime.value * 5) % 2; this.lamps.forEach((l, i) => (l.material as THREE.MeshBasicMaterial).color.setRGB(i === 0 && flash ? 12 : 0.1, 0.05, i === 1 && !flash ? 14 : 0.1));
    if (this.pool.visible) { this.aim.set(car.x, car.y + 0.06, car.z); const far = Math.min(1, 40 / Math.max(1, this.position.distanceTo(this.aim))); this.pool.position.copy(this.aim); this.pool.scale.setScalar(4.6); this.beam.position.copy(this.position).y -= 1.4; this.v.subVectors(this.beam.position, this.aim); const l = this.v.length(); this.beam.quaternion.setFromUnitVectors(UP, this.v.normalize()); this.beam.scale.set(4.6, l, 4.6); for (const m of [this.beam, this.pool]) (m.material as THREE.ShaderMaterial).uniforms.uK.value = U.uNight.value * far; }
    return news;
  }
  /** True while the crew can see the car. */
  sees(car: { x: number; z: number }) { return this.visible && this.here && Math.hypot(this.position.x - car.x, this.position.z - car.z) < 62; }
  /** How loud it is, 0 to 1. */
  near(car: { x: number; z: number }) { return this.visible ? Math.max(0, 1 - Math.hypot(this.position.x - car.x, this.position.y, this.position.z - car.z) / 190) : 0; }
}
const UP = new THREE.Vector3(0, 1, 0);
