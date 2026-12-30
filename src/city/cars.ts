// The detailed cars: paint, glass and lights, dents that build up where the car is hit, and a light version for traffic.
// Body shape adapted from the Khronos "Car Concept" sample model, CC BY 4.0.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BOOST, BRAKE, COLORS } from "../../shared/protocol.ts";
import { lit, U } from "./light.ts";

interface Shape { radius: number; wheels: number[][]; side: number; lods: [Map<string, THREE.BufferGeometry>, Map<string, THREE.BufferGeometry>] }
const shapes = new Map<string, Promise<Shape>>();
/** Fetches one car's shape, once. */
export function carShape(id: string) { let s = shapes.get(id); if (!s) { s = fetchShape(id); shapes.set(id, s); s.catch(() => shapes.delete(id)); } return s; }
async function fetchShape(id: string): Promise<Shape> {
  const res = await fetch(`${import.meta.env.BASE_URL}cars/${id}.bin`); if (!res.ok) throw new Error(`Car ${id} did not load`);
  const data = await res.arrayBuffer(), n = new DataView(data).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, n))) as { radius: number; wheels: number[][]; parts: { role: string; lod: 0 | 1; v: number; i: number; at: number }[] };
  const pad = (b: number) => b + ((4 - (b % 4)) % 4), lods: Shape["lods"] = [new Map(), new Map()];
  for (const p of head.parts) {
    let at = 4 + n + p.at; const g = new THREE.BufferGeometry(), pos = new Float32Array(p.v * 3), nor = new Float32Array(p.v * 3), a = new Int16Array(data, at, p.v * 3); at += pad(p.v * 6); const b = new Int8Array(data, at, p.v * 4); at += p.v * 4;
    for (let k = 0; k < p.v; k++) for (let c = 0; c < 3; c++) { pos[k * 3 + c] = (a[k * 3 + c] / 32767) * 3; nor[k * 3 + c] = b[k * 4 + c] / 127; }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(data, at, p.i), 1)); lods[p.lod].set(p.role, g);
  }
  const r = lods[0].get("w_rim")!; r.computeBoundingBox();
  return { radius: head.radius, wheels: head.wheels.sort((a, b) => b[2] - a[2] || a[0] - b[0]), side: Math.sign(r.boundingBox!.min.x + r.boundingBox!.max.x) || 1, lods }; // front wheels first
}

/** Eight places round the car that can be dented: x across, z along. */
export const ZONES = [[0, 2.2], [0.8, 1.9], [-0.8, 1.9], [1, 0], [-1, 0], [0.8, -1.7], [-0.8, -1.7], [0, -2]] as const;
const DENT_VARS = "uniform float uDent[8]; varying vec3 vBody; varying float vHurt;";
const DENT = /* glsl */ `vBody=position; vHurt=0.;
  { vec2 Z[8]=vec2[8](${ZONES.map(([x, z]) => `vec2(${x.toFixed(2)},${z.toFixed(2)})`).join(",")});
    for(int i=0;i<8;i++){ float f=smoothstep(1.25,.1,distance(position.xz,Z[i]))*uDent[i]; if(f<=0.) continue; vHurt=max(vHurt,f);
      vec3 w=sin(position*vec3(9.,13.,8.)+float(i)*2.1)+sin(position.zxy*vec3(17.,11.,21.)); transformed.xz-=normalize(Z[i])*f*(.13+.05*w.x)*smoothstep(1.25,.45,position.y); transformed+=normal*w*f*.022; transformed.y-=f*.05*smoothstep(.5,.9,position.y); } }`;

const flame = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 4, 9), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
const plates = new Map<string, THREE.Texture>();
function plate(textOn: string) {
  let t = plates.get(textOn); if (t) return t; const c = document.createElement("canvas"); c.width = 256; c.height = 64; const x = c.getContext("2d")!; x.fillStyle = "#0a0a0a"; x.fillRect(0, 0, 256, 64); x.fillStyle = "#f4f4f4"; x.font = "700 52px 'Saira Condensed', sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(textOn, 128, 35); t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; plates.set(textOn, t); return t;
}

export class CityCar extends THREE.Group {
  /** damage in each zone, 0 to 1 */
  dent = new Float32Array(8);
  private hull = new THREE.Group(); private body = new THREE.Group(); private wheels: THREE.Group[] = []; private own: THREE.Material[] = []; private flames: THREE.Mesh | null = null; private bar: THREE.Mesh[] = [];
  private lightsU = { uHead: { value: new THREE.Vector2(1, 1) }, uBrake: { value: 0 } }; private spin = 0; private roll = 0; private rollV = 0; private pitch = 0; private pitchV = 0; private speed = 0; private push = 0;
  private radius = 0.36;
  /** The body appears as soon as its file has loaded. */
  constructor(color: number, id: string, name = "", police = false) {
    super(); const base = police ? new THREE.Color(0.9, 0.91, 0.93) : new THREE.Color(COLORS[color % COLORS.length]).multiplyScalar(0.8), u = { uDent: { value: this.dent }, ...this.lightsU };
    const make = (role: string, m: THREE.MeshStandardMaterial, h: { color?: string; rough?: string; normal?: string; light?: string } = {}) => { this.own.push(m); return lit(m, { key: `car-${role}`, uniforms: u, vars: `${DENT_VARS} uniform vec2 uHead; uniform float uBrake;`, vertVars: DENT_VARS, vertex: DENT, ...h }); };
    const paintHooks = {
      // scratches down to the primer, then bare metal
      color: "float sc=vnoise(vBody.xz*vec2(38.,7.)+vBody.y*31.)*.6+vnoise(vBody.zy*vec2(6.,60.))*.55; float worn=smoothstep(1.02-vHurt*.75,1.08-vHurt*.62,sc+vHurt*.25)*step(.02,vHurt); diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.16,.16,.17),vec3(.42,.43,.45),vnoise(vBody.xz*50.)),worn); diffuseColor.rgb*=1.-.35*smoothstep(.45,.1,vBody.y)*uWet;",
      rough: "roughnessFactor=mix(roughnessFactor,.6,worn);",
      normal: "{ vec3 q=vBody*14.; normal=normalize(normal+vHurt*.55*(vec3(vnoise(q.xy),vnoise(q.yz+9.),vnoise(q.zx+4.))-.5)); }",
      // (9) Fresnel rim light where the body turns away, in the colour of the sky behind it
      light: "float fres=pow(1.-saturate(dot(wN,wV)),4.); outgoingLight+=fres*(.6+.4*wN.y)*(uHorizon*.35+uZenith*.2+vec3(1.,.74,.44)*lampLight(vWPos,vec3(0.,1.,0.)).r*.12);",
    };
    const paint = make("paint", new THREE.MeshPhysicalMaterial({ color: base, metalness: police ? 0.1 : 0.5, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.15 }), paintHooks), second = make("second", new THREE.MeshPhysicalMaterial({ color: police ? 0x0b2a78 : 0x101214, metalness: 0.4, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.1 }), paintHooks);
    const dark = make("dark", new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.6, metalness: 0.2 })), glass = make("glass", new THREE.MeshStandardMaterial({ color: 0x07090b, roughness: 0.04, metalness: 0.75, transparent: true, opacity: 0.8, envMapIntensity: 1.3 }), { color: "float net=smoothstep(.06,.0,abs(vnoise(vBody.xz*11.+vBody.y*7.)-.5)); diffuseColor=mix(diffuseColor,vec4(vec3(.55),.95),net*smoothstep(.35,.7,vHurt));" });
    const seat = make("seat", new THREE.MeshStandardMaterial({ color: 0x2a211d, roughness: 0.8 })), mirror = make("mirror", new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.03, metalness: 1 }));
    const front = make("head", new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.15 }), { light: "float side=vBody.x>0.?uHead.x:uHead.y; outgoingLight=mix(outgoingLight*.25,outgoingLight,side)+vec3(1.,.95,.86)*side*(.6+7.*uNight+2.*uRain);" }), rear = make("tail", new THREE.MeshStandardMaterial({ color: 0x5a0508, roughness: 0.2 }), { light: "float ok=1.-smoothstep(.45,.6,vHurt); outgoingLight+=vec3(1.,.02,.03)*ok*(uBrake*6.+.35+2.*uNight+uRain);" }), signal = make("signal", new THREE.MeshStandardMaterial({ color: 0x8a3a05, roughness: 0.3 }));
    const tyre = lit(new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.88 }), { key: "tyre" }), alloy = lit(new THREE.MeshStandardMaterial({ color: police ? 0x30343a : 0x9aa2aa, roughness: 0.28, metalness: 0.9 }), { key: "alloy" }), disc = lit(new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.4, metalness: 0.8 }), { key: "disc" }); this.own.push(tyre, alloy, disc);
    const mats: Record<string, THREE.Material> = { paint, second, dark, glass, seat, mirror, head: front, tail: rear, signal, w_tyre: tyre, w_rim: alloy, w_disc: disc };
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; to.add(o); return o; };
    this.add(this.hull); this.hull.add(this.body);
    let gone = false; this.gone = () => { gone = true; };
    void carShape(id).then(({ lods, wheels: wheelAt, side: wheelSide, radius }) => {
    if (gone) return; this.radius = radius;
    for (const [role, g] of lods[0]) if (!role.startsWith("w_")) { const o = mesh(g, mats[role], this.body, role === "paint" || role === "second" || role === "glass"); if (role === "glass") o.renderOrder = 2; }
    for (const [x, y, z] of wheelAt) {
      const w = new THREE.Group(); w.position.set(x, y, z); w.rotation.order = "YXZ"; const inner = new THREE.Group(); if (Math.sign(x) !== wheelSide) inner.rotation.y = Math.PI; w.add(inner); this.wheels.push(w); this.add(w);
      for (const role of ["w_tyre", "w_rim", "w_disc"]) mesh(lods[0].get(role)!, mats[role], inner, role === "w_tyre");
    }
    const label = police ? "POLIS" : (name || "SLIP").replace(/[^A-Za-z0-9 ]/g, "").toUpperCase().slice(0, 8) || "SLIP", tag = new THREE.MeshStandardMaterial({ map: plate(label), roughness: 0.4 }); lit(tag, { key: "plate", light: "outgoingLight+=diffuseColor.rgb*uNight*.5;" }); this.own.push(tag);
    const back = mesh(new THREE.PlaneGeometry(0.5, 0.125).rotateY(Math.PI), tag, this.body, false); const paintBox = lods[0].get("second")!; paintBox.computeBoundingBox(); back.position.set(0, 0.4, paintBox.boundingBox!.min.z - 0.012);
    const rearEnd = paintBox.boundingBox!.min.z; this.flames = mesh(mergeGeometries([0.42, -0.42].map((x) => new THREE.ConeGeometry(0.07, 0.9, 10, 1, true).rotateX(-Math.PI / 2).translate(x, 0.3, rearEnd - 0.42))), flame, this.hull, false); this.flames.visible = false;
    if (police) for (const k of [-1, 1]) { const m = new THREE.MeshBasicMaterial(), roof = lods[0].get("glass")!; roof.computeBoundingBox(); this.own.push(m); this.bar.push(mesh(new THREE.BoxGeometry(0.5, 0.11, 0.24).translate(k * 0.28, roof.boundingBox!.max.y + 0.04, -0.15), m, this.body, false)); }
    }).catch((e) => console.warn(e));
  }
  private gone = () => {};
  /** Adds a dent where something hit: x across the car, z along it, strength 0 to 1. */
  hit(x: number, z: number, strength: number) { ZONES.forEach(([a, b], i) => { const near = Math.max(0, 1 - Math.hypot(a - x, b - z) / 1.5); this.dent[i] = Math.min(1, this.dent[i] + strength * near); }); this.lamps(); }
  repair() { this.dent.fill(0); this.lamps(); }
  /** All the damage as one whole number, four steps for each zone, to send to other players. */
  get packed() { let n = 0; for (let i = 0; i < 8; i++) n |= Math.round(this.dent[i] * 3) << (i * 2); return n >>> 0; }
  set packed(n: number) { for (let i = 0; i < 8; i++) this.dent[i] = ((n >> (i * 2)) & 3) / 3; this.lamps(); }
  /** 0 as new, 1 wrecked */
  get harm() { let s = 0; for (const d of this.dent) s += d; return Math.min(1, s / 4.5); }
  private lamps() { this.lightsU.uHead.value.set(Math.max(this.dent[1], this.dent[0] * 0.8) > 0.6 ? 0 : 1, Math.max(this.dent[2], this.dent[0] * 0.8) > 0.6 ? 0 : 1); }
  get headlights() { return (this.lightsU.uHead.value.x + this.lightsU.uHead.value.y) / 2; }
  /** `slope` is the climb of the road along the car's heading. */
  pose(x: number, y: number, z: number, h: number, slope: number, v: number, steer: number, flags: number, slide: number, dt: number, wheel = steer * 0.35, siren = false) {
    this.position.set(x, y, z); this.rotation.set(-Math.atan(slope), h, 0, "YXZ"); this.spin += (v / this.radius) * dt; this.wheels.forEach((w, i) => { w.rotation.x = this.spin; w.rotation.y = i < 2 ? -wheel : 0; });
    if (dt > 0) {
      const accel = Math.max(-25, Math.min(18, (v - this.speed) / dt)); this.speed = v; this.push += (accel - this.push) * Math.min(1, dt * 10); const lean = steer * Math.min(1, Math.abs(v) / 35) * 0.05 - slide * 0.002, squat = -this.push * 0.002;
      for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) { const s = Math.min(left, 1 / 120); this.rollV += ((lean - this.roll) * 170 - this.rollV * 14) * s; this.roll += this.rollV * s; this.pitchV += ((squat - this.pitch) * 170 - this.pitchV * 14) * s; this.pitch += this.pitchV * s; }
    }
    this.hull.rotation.z = this.roll + (this.dent[3] - this.dent[4]) * 0.02; this.hull.rotation.x = this.pitch; this.lightsU.uBrake.value = flags & BRAKE ? 1 : 0; if (this.flames) this.flames.visible = !!(flags & BOOST);
    if (this.bar.length) { const t = U.uTime.value * 7, on = siren ? 1 : 0; this.bar.forEach((b, i) => { const lit = on * (Math.floor(t + i) % 2 ? 14 : 0.2); (b.material as THREE.MeshBasicMaterial).color.setRGB(0.02 + (i ? 0 : lit), 0.02, 0.05 + (i ? lit : 0)); }); }
  }
  dispose() { this.gone(); this.removeFromParent(); for (const m of this.own) m.dispose(); }
}

/** One merged low-detail car for crowds: parked cars and traffic. The paint takes each copy's own colour. */
export async function crowdCar(id: string) {
  const { lods, wheels: wheelAt, side: wheelSide } = await carShape(id);
  const tone: Record<string, [number, number]> = { paint: [1, 0], second: [0.12, 0], dark: [0.02, 0], glass: [0.025, 0], head: [0.8, 1], tail: [0.3, 2], w_tyre: [0.02, 0], w_rim: [0.35, 0] }, list: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, role: string) => { const [v, l] = tone[role] ?? tone.dark, n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([v, l, role === "glass" ? 0.05 : role === "paint" ? 0.3 : 0.7], i * 3); g.setAttribute("aTone", new THREE.BufferAttribute(a, 3)); list.push(g); };
  for (const [role, g] of lods[1]) { if (role.startsWith("w_")) for (const [x, y, z] of wheelAt) add((Math.sign(x) !== wheelSide ? g.clone().rotateY(Math.PI) : g.clone()).translate(x, y, z), role); else add(g.clone(), role); }
  const geometry = mergeGeometries(list);
  const material = lit(new THREE.MeshStandardMaterial({ metalness: 0.25 }), { key: "crowd", vertVars: "attribute vec3 aTone; attribute float aOn; varying vec3 vTone; varying float vOn;", vars: "varying vec3 vTone; varying float vOn;", vertex: "vTone=aTone; vOn=aOn;", color: "diffuseColor.rgb=vTone.x>.9?diffuseColor.rgb:vec3(vTone.x);", rough: "roughnessFactor=vTone.z;", light: "outgoingLight+=vOn*(vTone.y>1.5?vec3(1.,.02,.03)*(.25+2.6*uNight+uRain):vTone.y>.5?vec3(1.,.93,.8)*(6.5*uNight+1.5*uRain):vec3(0.));" });
  return { geometry, material };
}
export const CROWD_COLORS = [0xd8dadc, 0xd8dadc, 0x8d9297, 0x16181a, 0x2a2d31, 0x7a1418, 0x1f3f6d, 0xb9bcbf].map((c) => new THREE.Color(c));
