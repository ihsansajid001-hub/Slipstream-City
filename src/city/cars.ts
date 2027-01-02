// The detailed cars: paint, glass and lamps, dents that build up where the car is hit, and the everyday cars for traffic.
// Models by several makers, listed in README.md, all CC BY 4.0. Packed by scripts/build-cars.ts.
import { looks, PAINTS } from "../../shared/garage.ts";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BOOST, BRAKE } from "../../shared/protocol.ts";
import { underCar } from "./batch.ts";
import { lit, U } from "./light.ts";

export interface Packed { parts: { role: string; v: number; i: number; at: number; tint?: boolean; uv?: boolean }[] }
interface Shape { radius: number; /** x, y, z, then how much bigger and wider than the front wheel */ wheels: number[][]; /** height, distance along the car and tilt: back, then front */ plates: number[][]; size: number[]; parts: Map<string, THREE.BufferGeometry> }
export async function unpack<T extends Packed>(name: string) {
  const res = await fetch(`${import.meta.env.BASE_URL}cars/${name}.bin`); if (!res.ok) throw new Error(`Car ${name} did not load`);
  const data = await res.arrayBuffer(), n = new DataView(data).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, n))) as T, parts = new Map<string, THREE.BufferGeometry>(), pad = (b: number) => b + ((4 - (b % 4)) % 4);
  for (const p of head.parts) {
    let at = 4 + n + p.at; const g = new THREE.BufferGeometry(), pos = new Float32Array(p.v * 3), a = new Int16Array(data, at, p.v * 3); at += pad(p.v * 6); for (let k = 0; k < pos.length; k++) pos[k] = (a[k] / 32767) * 3;
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); const nor = new Int8Array(data, at, p.v * 4); at += p.v * 4; g.setAttribute("normal", new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(nor, 4), 3, 0, true));
    // the fourth number of each normal says how metallic the surface is
    if (p.tint) { const t = new Uint8Array(data, at, p.v * 4), metal = new Uint8Array(p.v); at += p.v * 4; for (let k = 0; k < p.v; k++) metal[k] = Math.round(nor[k * 4 + 3] * 2.55); g.setAttribute("aTint", new THREE.BufferAttribute(t, 4, true)); g.setAttribute("aMetal", new THREE.BufferAttribute(metal, 1, true)); }
    if (p.uv) { g.setAttribute("aUv", new THREE.BufferAttribute(new Uint16Array(data, at, p.v * 2), 2, true)); at += p.v * 4; }
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(data, at, p.i), 1)); parts.set(p.role, g);
  }
  return { ...head, parts };
}
const shapes = new Map<string, Promise<Shape>>();
/** Fetches one car's shape, once. */
export function carShape(id: string) { let s = shapes.get(id); if (!s) { s = unpack<Packed & Omit<Shape, "parts">>(id).then((h) => ({ ...h, wheels: h.wheels.sort((a, b) => b[2] - a[2] || a[0] - b[0]) })); shapes.set(id, s); s.catch(() => shapes.delete(id)); } return s; } // front wheels first

/** How each finish takes the light: metal flakes, roughness, and how much clear lacquer lies on top. */
const FINISH = [[0.3, 0.42, 1], [0.75, 0.32, 1], [0.15, 0.62, 0.12]];

/** Wheels anyone can fit, one metre across the rim, made to face +x. 1 has five double spokes, 2 a fine mesh. */
const rims = new Map<number, THREE.BufferGeometry>();
function rim(style: number) {
  let g = rims.get(style); if (g) return g; const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.99, 0.99, 0.9, 40, 1, true).rotateZ(Math.PI / 2), new THREE.TorusGeometry(0.95, 0.045, 8, 40).rotateY(Math.PI / 2).translate(0.42, 0, 0), new THREE.CylinderGeometry(0.17, 0.2, 0.2, 16).rotateZ(-Math.PI / 2).translate(0.36, 0, 0)], n = style === 1 ? 10 : 22;
  for (let i = 0; i < n; i++) { const a = style === 1 ? (Math.floor(i / 2) / 5) * Math.PI * 2 + (i % 2 ? 0.13 : -0.13) : (i / n) * Math.PI * 2, tilt = style === 1 ? (i % 2 ? 0.09 : -0.09) : i % 2 ? 0.5 : -0.5; parts.push(new THREE.BoxGeometry(style === 1 ? 0.13 : 0.08, 0.84, style === 1 ? 0.11 : 0.05).translate(0, 0.42, 0).rotateX(tilt).translate(0.34, 0.12, 0).rotateX(a)); }
  g = mergeGeometries(parts.map((p) => { p.deleteAttribute("uv"); return p.index ? p.toNonIndexed() : p; })); rims.set(style, g); return g;
}
const RIM = [null, new THREE.Color(0x2a2d31), new THREE.Color(0xa87b36)];

/** What the player's car reflects: the real street round it, painted by the engine one side at a time. */
export const LIVE = { tLive: { value: null as THREE.Texture | null }, uLive: { value: 0 } };

/** Eight places round the car that can be dented: x across, z along. */
export const ZONES = [[0, 2.2], [0.8, 1.9], [-0.8, 1.9], [1, 0], [-1, 0], [0.8, -1.7], [-0.8, -1.7], [0, -2]] as const;
const DENT_VARS = "uniform float uDent[8]; varying vec3 vBody; varying float vHurt;";
const DENT = /* glsl */ `vBody=position; vHurt=0.;
  { vec2 Z[8]=vec2[8](${ZONES.map(([x, z]) => `vec2(${x.toFixed(2)},${z.toFixed(2)})`).join(",")});
    for(int i=0;i<8;i++){ float f=smoothstep(1.25,.1,distance(position.xz,Z[i]))*uDent[i]; if(f<=0.) continue; vHurt=max(vHurt,f);
      vec3 w=sin(position*vec3(9.,13.,8.)+float(i)*2.1)+sin(position.zxy*vec3(17.,11.,21.)); transformed.xz-=normalize(Z[i])*f*(.13+.05*w.x)*smoothstep(1.25,.45,position.y); transformed+=normal*w*f*.022; transformed.y-=f*.05*smoothstep(.5,.9,position.y); } }`;

const flame = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 4, 9), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
const plates = new Map<string, THREE.Texture>();
/** A number plate, Malaysian style: white letters on black. */
function plate(textOn: string, wide = 256) {
  let t = plates.get(textOn); if (t) return t; const c = document.createElement("canvas"); c.width = wide; c.height = 64; const x = c.getContext("2d")!; x.fillStyle = "#0a0a0a"; x.fillRect(0, 0, wide, 64); x.strokeStyle = "#555"; x.lineWidth = 3; x.strokeRect(2, 2, wide - 4, 60); x.fillStyle = "#f4f4f4"; x.font = "700 52px 'Saira Condensed', sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(textOn, wide / 2, 35); t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; plates.set(textOn, t); return t;
}
/** Reflection of the street on a polished surface, strongest at a shallow angle. `k` scales it, `lod` blurs it. */
const shine = (k: string, lod = "0.") => `{ float f=.06+.94*pow(1.-saturate(dot(wN,wV)),5.); vec3 r=reflect(-wV,wN), sky=textureLod(tLive,vec3(-r.x,r.y,r.z),${lod}).rgb; outgoingLight+=min(sky,vec3(14.))*f*uLive*${k}; }`;

export class CityCar extends THREE.Group {
  /** damage in each zone, 0 to 1 */
  dent = new Float32Array(8);
  private hull = new THREE.Group(); private body = new THREE.Group(); private wheels: THREE.Group[] = []; private own: THREE.Material[] = []; private flames: THREE.Mesh | null = null; private bar: THREE.Mesh[] = [];
  private stickU = { uSticker: { value: 0 }, uInk: { value: new THREE.Color() } }; private fitted: THREE.Object3D[] = []; private stock: THREE.Object3D[] = []; private fit = () => {}; private look = 0; private lightsU = { uHead: { value: new THREE.Vector2(1, 1) }, uBrake: { value: 0 } }; private shineU = { value: 1 }; private spin = 0; private roll = 0; private rollV = 0; private pitch = 0; private pitchV = 0; private speed = 0; private push = 0;
  private radius = 0.36;
  /** The body appears as soon as its file has loaded. */
  constructor(color: number, id: string, name = "", police = false) {
    super(); const base = police ? new THREE.Color(0.82, 0.83, 0.85) : new THREE.Color(PAINTS[color % PAINTS.length][1]), sign = { tSign: { value: police ? plate("POLIS", 200) : null } }, u = { uDent: { value: this.dent }, uLacquer: this.shineU, ...this.stickU, ...this.lightsU, ...LIVE, ...sign };
    const make = (role: string, m: THREE.MeshStandardMaterial, h: { color?: string; rough?: string; normal?: string; light?: string; vars?: string; vertVars?: string; vertex?: string } = {}) => { this.own.push(m); return lit(m, { ...h, key: `car-${role}`, uniforms: u, vars: `${DENT_VARS} uniform vec2 uHead; uniform float uBrake,uLive,uLacquer; uniform samplerCube tLive; ${h.vars ?? ""}`, vertVars: `${DENT_VARS} ${h.vertVars ?? ""}`, vertex: DENT + (h.vertex ?? "") }); };
    // the colour and finish of each small part travel with its points
    const TINT = { vertVars: "attribute vec4 aTint; attribute float aMetal; varying vec4 vTint; varying float vMetal;", vertex: "vTint=aTint; vMetal=aMetal;", vars: "varying vec4 vTint; varying float vMetal;", color: "diffuseColor.rgb=vTint.rgb*vTint.rgb;", rough: "roughnessFactor=max(.04,vTint.a);" };
    const paint = make(police ? "polis" : "paint", new THREE.MeshPhysicalMaterial({ color: base, metalness: police ? 0 : 0.35, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1 }), {
      vars: police ? "uniform sampler2D tSign;" : "uniform float uSticker; uniform vec3 uInk;",
      color: `${police ? "float side=step(.55,abs(vBody.x)), band=smoothstep(.46,.47,vBody.y)*smoothstep(.80,.79,vBody.y); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.012,.035,.2),band*side); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.8,.55,.02),side*smoothstep(.43,.435,vBody.y)*smoothstep(.46,.455,vBody.y)); vec2 sg=vec2((sign(vBody.x)*-vBody.z-.15)/.9+.5,(vBody.y-.49)/.28); if(side>.5&&sg.x>.04&&sg.x<.96&&sg.y>.08&&sg.y<.92) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.85),smoothstep(.4,.7,texture2D(tSign,sg).g));" : `if(uSticker>.5){ float ink=0.,ax=abs(vBody.x),e=.006;
          if(uSticker<1.5) ink=smoothstep(.09-e,.09+e,ax)*smoothstep(.27+e,.27-e,ax);
          else if(uSticker<2.5){ float s=vBody.z*.62+(vBody.y-.55)*1.9, k=fract(s*1.4); ink=step(.55,ax)*smoothstep(-1.5,-1.45,vBody.z)*smoothstep(1.2,1.15,vBody.z)*smoothstep(.34,.35,k)*smoothstep(.98,.97,k)*smoothstep(1.02,1.,vBody.y)*step(s,.55); }
          else { float b=vBody.z*7.+sin(vBody.y*9.+vBody.z*3.)*.9+sin(vBody.x*6.)*1.1; float t=abs(fract(b*.5)-.5)*2.; ink=smoothstep(.62,.68,t+vnoise(vBody.zy*vec2(3.,6.))*.35-.12)*smoothstep(.9,.1,vBody.z); }
          diffuseColor.rgb=mix(diffuseColor.rgb,uInk,ink); }`}
        // scratches down to the primer, then bare metal
        float sc=vnoise(vBody.xz*vec2(38.,7.)+vBody.y*31.)*.6+vnoise(vBody.zy*vec2(6.,60.))*.55; float worn=smoothstep(1.02-vHurt*.75,1.08-vHurt*.62,sc+vHurt*.25)*step(.02,vHurt); diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.16,.16,.17),vec3(.42,.43,.45),vnoise(vBody.xz*50.)),worn);
        // road dirt low down
        float grime=smoothstep(.52,.12,vBody.y)*(.35+.65*vnoise(vBody.zy*vec2(9.,26.)))*.6; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.06,.052,.044),grime);`,
      rough: "roughnessFactor=mix(roughnessFactor,.6,max(worn,grime));",
      normal: "{ vec3 q=vBody*14.; normal=normalize(normal+vHurt*.55*(vec3(vnoise(q.xy),vnoise(q.yz+9.),vnoise(q.zx+4.))-.5)); }",
      // (9) Fresnel rim light where the body turns away, in the colour of the sky behind it, and the street mirrored in the lacquer
      light: `float fres=pow(1.-saturate(dot(wN,wV)),4.); outgoingLight+=fres*(.6+.4*wN.y)*(uHorizon*.2+uZenith*.1+vec3(1.,.74,.44)*lampLight(vWPos,vec3(0.,1.,0.)).r*.12)*(1.-uLive*.6); ${shine("(1.-max(worn,grime))*uLacquer")}`,
    });
    this.coat = paint as THREE.MeshPhysicalMaterial; if (!police) this.repaint(color);
    const metal = (m: THREE.MeshStandardMaterial) => { const old = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { old.call(m, s, r); s.fragmentShader = s.fragmentShader.replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor=vMetal;"); }; return m; };
    const trim = metal(make("trim", new THREE.MeshStandardMaterial(), { ...TINT, light: `if(vTint.a<.3) ${shine("(1.+vMetal)", "vTint.a*8.")}` })), seat = trim;
    const glass = make("glass", new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.72, envMapIntensity: 1 }), { color: "float net=smoothstep(.06,.0,abs(vnoise(vBody.xz*11.+vBody.y*7.)-.5)); diffuseColor=mix(diffuseColor,vec4(vec3(.55),.95),net*smoothstep(.35,.7,vHurt));", light: `diffuseColor.a=mix(diffuseColor.a,1.,pow(1.-saturate(dot(wN,wV)),3.)); ${shine("1.6")}` });
    const lens = make("lens", new THREE.MeshStandardMaterial({ color: 0x10141a, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.16 }), { light: shine("1.5") });
    const front = make("head", new THREE.MeshStandardMaterial({ color: 0xc8d0d8, roughness: 0.12, metalness: 0.6 }), { light: "float side=vBody.x>0.?uHead.x:uHead.y; outgoingLight=mix(outgoingLight*.25,outgoingLight,side)+vec3(1.,.95,.86)*side*(.12+7.*uNight+2.*uRain);" }), rear = make("tail", new THREE.MeshStandardMaterial({ color: 0x780608, roughness: 0.12 }), {
      // behind the red plastic: ribs that catch the light, a dark frame between the lamps, and a hot spot where each bulb sits
      light: `float ok=1.-smoothstep(.45,.6,vHurt), tx=abs(vBody.x), cell=fract(tx*4.6), rib=.72+.28*cos(vBody.y*330.)*cos(vBody.x*330.), gap=smoothstep(.0,.06,cell)*smoothstep(1.,.94,cell), bulb=exp(-pow((cell-.5)*3.2,2.)); outgoingLight*=rib*(.35+.65*gap);
        outgoingLight+=vec3(1.,.02+.05*bulb*uBrake,.03)*ok*gap*rib*(.3+1.1*bulb)*(uBrake*5.+.05+1.1*uNight+.5*uRain); ${shine("1.2")}` });
    const tyre = lit(new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.88 }), { key: "tyre", vertVars: "varying vec3 vP;", vars: "varying vec3 vP;", vertex: "vP=position;", color: "float rr=length(vP.yz); diffuseColor.rgb*=.75+.5*smoothstep(.4,.6,fract(rr*55.))*step(.03,abs(vP.x));" }), alloy = metal(lit(new THREE.MeshStandardMaterial(), { key: "alloy", ...TINT })); this.own.push(tyre, alloy);
    const mats: Record<string, THREE.Material> = { paint, trim, seat, glass, lens, head: front, tail: rear, w_tyre: tyre, w_trim: alloy };
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; to.add(o); return o; };
    this.add(this.hull, underCar()); this.hull.add(this.body);
    let gone = false; this.gone = () => { gone = true; };
    this.ready = carShape(police ? "polis" : id).then(({ parts, wheels: wheelAt, plates: plateAt, size, radius }) => {
      if (gone) return; this.radius = radius;
      for (const [role, g] of parts) if (!role.startsWith("w_")) { const o = mesh(g, mats[role], this.body, role === "paint" || role === "glass"); if (role === "glass") o.renderOrder = 2; if (role === "lens") o.renderOrder = 3; }
      for (const [x, y, z, big, wide] of wheelAt) {
        const w = new THREE.Group(); w.position.set(x, y, z); w.rotation.order = "YXZ"; const inner = new THREE.Group(); if (x < 0) inner.rotation.y = Math.PI; inner.scale.set(wide, big, big); w.add(inner); this.wheels.push(w); this.add(w);
        for (const role of ["w_tyre", "w_trim"]) { const o = mesh(parts.get(role)!, mats[role], inner, role === "w_tyre"); if (role === "w_trim") this.stock.push(o); }
      }
      // wheels and spoiler of the driver's own choice, sized to fit this car
      const T = parts.get("w_tyre")!.attributes.position; let rad = 9, wideAt = 0; for (let k = 0; k < T.count; k++) { rad = Math.min(rad, Math.hypot(T.getY(k), T.getZ(k))); wideAt = Math.max(wideAt, Math.abs(T.getX(k))); }
      const P = parts.get("paint")!.attributes.position, end1 = -size[2] / 2; let deck = 0.6, edge = end1 + 0.3; for (let k = 0; k < P.count; k++) if (Math.abs(P.getX(k)) < 0.45 && P.getZ(k) < end1 + 0.42) { if (P.getY(k) > deck) deck = P.getY(k); edge = Math.min(edge, P.getZ(k)); }
      const metal1 = lit(new THREE.MeshStandardMaterial({ metalness: 0.9, roughness: 0.28 }), { key: "rim" }), dark = lit(new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.45 }), { key: "wing" }); this.own.push(metal1, dark);
      this.fit = () => {
        for (const o of this.fitted) { o.removeFromParent(); if (o.userData.own) (o as THREE.Mesh).geometry.dispose(); } this.fitted = []; if (police) return; const l = looks(this.look); for (const o of this.stock) o.visible = !l.wheels;
        if (l.wheels) { metal1.color.copy(RIM[l.wheels]!); for (const w of this.wheels) { const o = mesh(rim(l.wheels), metal1, w.children[0], false); o.scale.set(wideAt * 1.02, rad * 1.02, rad * 1.02); this.fitted.push(o); } }
        const add = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = mesh(g, m, this.body); o.userData.own = true; this.fitted.push(o); }, W = size[0] * 0.8, slab = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d, 10, 1, 1);
        if (l.spoiler === 1) { const g = slab(W * 0.94, 0.05, 0.2), p = g.attributes.position; for (let k = 0; k < p.count; k++) { const u = Math.abs(p.getX(k)) / (W / 2); p.setY(k, p.getY(k) + (p.getZ(k) < 0 ? 0.055 : 0) - u * u * 0.05); p.setZ(k, p.getZ(k) + u * u * 0.09); } g.computeVertexNormals(); add(g.translate(0, deck + 0.012, edge + 0.14), paint); }
        if (l.spoiler === 2) { const y = deck + 0.27, z = edge + 0.2, wing = slab(W, 0.028, 0.27).rotateX(-0.13).translate(0, y, z), sides = [-1, 1].map((s) => new THREE.BoxGeometry(0.018, 0.2, 0.34).translate((s * W) / 2, y - 0.03, z)), legs = [-1, 1].map((s) => new THREE.BoxGeometry(0.025, 0.3, 0.1).rotateX(0.18).translate(s * W * 0.27, y - 0.14, z + 0.02)); add(mergeGeometries([wing, ...sides, ...legs]), dark); }
      }; this.fit();
      const label = police ? "WPK 9999" : (name || "SLIP").replace(/[^A-Za-z0-9 ]/g, "").toUpperCase().slice(0, 8) || "SLIP", tag = new THREE.MeshStandardMaterial({ map: plate(label), roughness: 0.4 }); lit(tag, { key: "plate", light: "outgoingLight+=diffuseColor.rgb*uNight*.35;" }); this.own.push(tag);
      plateAt.forEach(([y, z, tilt], i) => { const o = mesh(new THREE.BoxGeometry(0.46, 0.115, 0.012).rotateX(-tilt), tag, this.body, false); o.position.set(0, y, z); if (!i) o.rotation.y = Math.PI; });
      const end = -size[2] / 2; this.flames = mesh(mergeGeometries([0.42, -0.42].map((x) => new THREE.ConeGeometry(0.07, 0.9, 10, 1, true).rotateX(-Math.PI / 2).translate(x, 0.3, end - 0.42))), flame, this.hull, false); this.flames.visible = false;
      if (police) for (const k of [-1, 1]) { const m = new THREE.MeshBasicMaterial(); this.own.push(m); this.bar.push(mesh(new THREE.BoxGeometry(0.44, 0.09, 0.2).translate(k * 0.3, size[1] - 0.04, -0.18), m, this.body, false)); }
    }).catch((e) => console.warn(e));
  }
  /** settles once the body is there */ ready!: Promise<void>; private gone = () => {}; private coat!: THREE.MeshPhysicalMaterial;
  repaint(color: number) { this.look = color; const l = looks(color), c = PAINTS[l.paint][1], light = ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255) > 330; this.stickU.uSticker.value = l.sticker; this.stickU.uInk.value.set(light ? 0x0c0d0f : l.sticker === 3 ? 0x08080a : 0xe6e8ea); if (l.sticker === 3 && !light && l.paint > 7 && c < 0x303540) this.stickU.uInk.value.set(0x9c5a10); this.fit(); const [metal, rough, lacquer] = FINISH[Math.floor(color / PAINTS.length) % FINISH.length]; this.coat.color.set(PAINTS[color % PAINTS.length][1]); this.coat.metalness = metal; this.coat.roughness = rough; this.coat.clearcoat = lacquer; this.shineU.value = lacquer; }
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

export interface Everyday { near: THREE.BufferGeometry[]; far: THREE.BufferGeometry[]; material: THREE.Material }
/** Seven everyday cars for parked cars and traffic. The paint takes each copy's own colour. */
export async function everyday(): Promise<Everyday> {
  const load = new THREE.TextureLoader(), at = `${import.meta.env.BASE_URL}cars/`, [{ parts, names }, skin, where] = await Promise.all([unpack<Packed & { names: string[] }>("traffic"), load.loadAsync(`${at}traffic.webp`), load.loadAsync(`${at}traffic-paint.webp`)]);
  skin.colorSpace = THREE.SRGBColorSpace; for (const t of [skin, where]) { t.flipY = false; t.anisotropy = 4; }
  const material = lit(new THREE.MeshStandardMaterial(), { key: "everyday", uniforms: { tSkin: { value: skin }, tWhere: { value: where } }, vertVars: "attribute vec2 aUv; attribute vec4 aTint; attribute vec3 aOn; attribute vec4 aHurt; varying vec2 vU; varying vec3 vKind,vOn; varying float vHurt;", vars: "uniform sampler2D tSkin,tWhere; varying vec2 vU; varying vec3 vKind,vOn; varying float vHurt;", vertex: `vU=aUv; vKind=aTint.rgb; vOn=aOn;
    // crushed metal: the end that was hit folds in and buckles
    { vec4 h=aHurt*vec4(smoothstep(.7,2.1,position.z),smoothstep(-.7,-2.1,position.z),smoothstep(.25,.85,position.x),smoothstep(-.25,-.85,position.x)); vec3 w=sin(position*vec3(9.,13.,8.))+sin(position.zxy*vec3(17.,11.,21.)); vHurt=max(max(h.x,h.y),max(h.z,h.w));
      transformed.z+=(h.y-h.x)*(.5+.12*w.x)*smoothstep(1.5,.5,position.y); transformed.x+=(h.w-h.z)*(.22+.06*w.z); transformed+=w*vHurt*.03; transformed.y+=(h.x+h.y)*.07*smoothstep(.6,.95,position.y); }`,
    color: "vec3 skin=texture2D(tSkin,vU).rgb; float coat=texture2D(tWhere,vU).r*(1.-vKind.x); diffuseColor.rgb=vKind.x>.5?vec3(.012,.014,.016):mix(skin,diffuseColor.rgb*skin,coat);",
    rough: "roughnessFactor=vKind.x>.5?.05:mix(.55,.24,coat)+vHurt*.3;", light: "float ok=1.-smoothstep(.4,.6,vHurt), blink=vOn.z*step(.5,fract(uTime*1.4)); outgoingLight+=ok*(vOn.x*skin*(vKind.y>.5?vec3(1.,.93,.8)*(9.*uNight+2.*uRain):vKind.z>.5?vec3(1.,.1,.1)*(.2+4.*uNight+uRain):vec3(0.))+(vKind.z>.5?vec3(1.,.03,.02)*vOn.y*3.5:vec3(0.)))+(vKind.y+vKind.z>.5?vec3(1.,.42,.02)*blink*5.:vec3(0.));" });
  return { near: names.map((n) => parts.get(n)!), far: names.map((n) => parts.get(`${n}-far`)!), material };
}
export const CROWD_COLORS = [0xe4e5e6, 0xd8dadc, 0x9a9fa4, 0x1b1d20, 0x3a3e43, 0x7a1418, 0x23446f, 0xb9bcbf].map((c) => new THREE.Color(c));
