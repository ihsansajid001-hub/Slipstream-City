// Trees, palms and street lamps. Only the ones round the camera are drawn.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { props, type Prop } from "../../shared/city.ts";
import { lit, U } from "./light.ts";

let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** A square card of leaves, drawn once and cut out by its alpha. */
function leafTexture(palm: boolean) {
  const S = 512, c = document.createElement("canvas"); c.width = c.height = S; const x = c.getContext("2d")!;
  const leaf = (px: number, py: number, a: number, l: number, w: number) => { x.save(); x.translate(px, py); x.rotate(a); const v = 95 + rnd() * 95; x.fillStyle = `rgb(${v * (0.62 + rnd() * 0.2) | 0} ${v * 0.92 | 0} ${v * 0.42 | 0})`; x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(l * 0.5, -w, l, 0); x.quadraticCurveTo(l * 0.5, w, 0, 0); x.fill(); x.restore(); };
  if (palm) for (let i = 0; i < 74; i++) { const t = i / 74, py = S / 2; x.fillStyle = "#66733a"; if (!i) x.fillRect(0, py - 3, S * 0.95, 6); for (const e of [-1, 1]) leaf(12 + t * S * 0.92, py, e * (1.15 - t * 0.6), (0.18 + Math.sin(t * 3.1) * 0.34) * S * 0.62, 7); }
  else for (let i = 0; i < 640; i++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * S * 0.42; leaf(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, a + (rnd() - 0.5) * 2.4, 22 + rnd() * 30, 6 + rnd() * 7); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const paint = (g: THREE.BufferGeometry, leaf: number) => { const n = g.attributes.position.count; g.setAttribute("aLeaf", new THREE.Float32BufferAttribute(new Float32Array(n).fill(leaf), 1)); return g.index ? g.toNonIndexed() : g; };

function treeGeometry(cards: number, kind = 0) {
  const parts = [paint(new THREE.CylinderGeometry(0.15, 0.3, 4.2, 7, 1, true).translate(0, 2.1, 0), 0)], m = new THREE.Matrix4(), q = new THREE.Quaternion(), CLUMPS = 6 + kind, up = new THREE.Vector3(0, 1, 0);
  const wide = kind ? 2.1 : 3.0, tall = kind ? 3.6 : 1.7, clumps = Array.from({ length: CLUMPS }, (_, i) => { const a = i * 2.399 + kind, u = (i + 0.4) / CLUMPS, r = Math.sqrt(u) * wide; return { c: new THREE.Vector3(Math.cos(a) * r, 5.4 + (1 - u) * tall + rnd() * 1.1, Math.sin(a) * r), r: 1.25 + rnd() * 0.75 }; });
  for (const { c } of clumps.slice(0, cards < 12 ? 0 : CLUMPS)) { const from = new THREE.Vector3(0, 3.6 + rnd() * 0.6, 0), d = c.clone().sub(from), l = d.length(); parts.push(paint(new THREE.CylinderGeometry(0.04, 0.12, l, 5, 1, true).applyMatrix4(m.compose(from.addScaledVector(d, 0.5), q.setFromUnitVectors(up, d.normalize()), new THREE.Vector3(1, 1, 1))), 0)); }
  for (let i = 0; i < cards; i++) {
    const { c, r } = clumps[i % CLUMPS], v = new THREE.Vector3(rnd() - 0.5, rnd() * 0.8 - 0.3, rnd() - 0.5).normalize(), at = c.clone().addScaledVector(v, r * (0.35 + rnd() * 0.5)), size = (cards < 12 ? 4.4 : 2.5) + rnd() * 0.8, g = new THREE.PlaneGeometry(size, size);
    q.setFromEuler(new THREE.Euler((rnd() - 0.5) * 2.2, rnd() * 6.283, (rnd() - 0.5) * 1.6)); g.applyMatrix4(m.compose(at, q, new THREE.Vector3(1, 1, 1)));
    // light each clump as a rounded shape; leaves low down and inside the crown are in its shade
    const pos = g.attributes.position, nor = g.attributes.normal, w = new THREE.Vector3(), shade = new Float32Array(pos.count);
    for (let k = 0; k < pos.count; k++) { w.fromBufferAttribute(pos, k); shade[k] = 0.55 + 0.45 * Math.max(0, Math.min(1, (w.y - 4.4) / (tall + 2) * 0.7 + Math.hypot(w.x, w.z) / (wide + 1.6) * 0.45)); w.sub(c); w.y = w.y * 1.3 + 0.5; w.normalize(); nor.setXYZ(k, w.x, w.y, w.z); }
    const card = paint(g, 1); const s2 = new Float32Array(6); const idx = [0, 2, 1, 2, 3, 1]; idx.forEach((e, k) => { s2[k] = shade[e]; }); card.setAttribute("aLeaf", new THREE.BufferAttribute(s2, 1)); parts.push(card);
  }
  return mergeGeometries(parts);
}
function palmGeometry() {
  const parts = [paint(new THREE.CylinderGeometry(0.13, 0.2, 8, 7, 1, true).translate(0, 4, 0), 0)];
  for (let i = 0; i < 13; i++) {
    const g = new THREE.PlaneGeometry(3.6, 1.7, 4, 1).rotateX(-Math.PI / 2).translate(1.8, 0, 0), p = g.attributes.position, lift = i % 3 === 0 ? 0.9 : 0.35;
    for (let k = 0; k < p.count; k++) { const x = p.getX(k); p.setY(k, x * lift - x * x * 0.24 - Math.abs(p.getZ(k)) * 0.25); }
    g.computeVertexNormals(); parts.push(paint(g.rotateY((i / 13) * Math.PI * 2 + (i % 2) * 0.2).translate(0, 8, 0), 1));
  }
  return mergeGeometries(parts);
}
function lampGeometry() {
  const parts = [new THREE.CylinderGeometry(0.06, 0.11, 8.6, 6, 1, true).translate(0, 4.3, 0), new THREE.CylinderGeometry(0.045, 0.05, 2.2, 5, 1, true).rotateX(Math.PI / 2 - 0.12).translate(0, 8.65, 1.05), new THREE.BoxGeometry(0.3, 0.1, 0.75).translate(0, 8.76, 2.2)].map((g) => paint(g, 0));
  parts.push(paint(new THREE.PlaneGeometry(0.24, 0.62).rotateX(Math.PI / 2).translate(0, 8.7, 2.2), 1));
  return mergeGeometries(parts);
}

export function buildProps() {
  const group = new THREE.Group();
  const foliage = (tex: THREE.Texture, key: string) => lit(new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.75 }), {
    key, vertVars: "attribute float aLeaf; varying float vLeaf;", vars: "varying float vLeaf;",
    vertex: `vLeaf=aLeaf;
      #ifdef USE_INSTANCING
        float sway=aLeaf*(.05+.02*position.y)*sin(uTime*1.4+instanceMatrix[3].x*.3+position.x*1.3+position.y); transformed.x+=sway*.6; transformed.z+=sway*.4;
      #endif`,
    color: `if(vLeaf<.5) diffuseColor=vec4(vec3(.17,.13,.10)*(.7+.5*vnoise(vWPos.xz*3.+vWPos.y*2.)),1.); else { float inner=clamp((vLeaf-.55)/.45,0.,1.); diffuseColor.rgb*=mix(.16,.62,inner*inner)*(.75+.5*vnoise(floor(vWPos.xz*.12)+3.)); }`,
    // keep the rounded crown lighting on both faces of every card
    normal: "if(vLeaf>.5&&!gl_FrontFacing) normal=-normal; wGeo=inverseTransformDirection(normal,viewMatrix);",
    // (6) sunlight and lamplight glowing through thin leaves
    light: "if(vLeaf>.5){ float thru=pow(max(0.,dot(-wV,uSunDir)),3.)*.9+.22*max(0.,-dot(wN,uSunDir)); outgoingLight+=diffuseColor.rgb*vec3(1.25,1.4,.45)*uSunCol*thru*.55*farShadow(vWPos); outgoingLight+=diffuseColor.rgb*vec3(1.1,1.1,.4)*lampLight(vWPos-vec3(0.,3.,0.),vec3(0.,1.,0.))*.25; }",
  });
  const leaves = foliage(leafTexture(false), "tree"), fronds = foliage(leafTexture(true), "palm");
  const pole = lit(new THREE.MeshStandardMaterial({ color: 0x59606a, roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide }), { key: "lamp", vertVars: "attribute float aLeaf; varying float vLeaf;", vars: "varying float vLeaf;", vertex: "vLeaf=aLeaf;", light: "outgoingLight+=vLeaf*vec3(1.,.72,.4)*9.*uNight;" });
  const kinds = { tree: { near: treeGeometry(54), far: treeGeometry(11), mat: leaves }, tall: { near: treeGeometry(50, 1), far: treeGeometry(9, 1), mat: leaves }, palm: { near: palmGeometry(), far: null, mat: fronds }, lamp: { near: lampGeometry(), far: null, mat: pole } };

  // the trees and lamps round the camera are picked out as it moves: full detail close by, a few cards further off
  const lists = new Map<keyof typeof kinds, Prop[]>(), pose = new Map<Prop, THREE.Matrix4>(), q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  for (const p of props) { const k = p.kind === "tree" && Math.sin(p.x * 12.9 + p.z * 78.2) > 0.1 ? "tall" : p.kind; let l = lists.get(k); if (!l) lists.set(k, (l = [])); l.push(p); pose.set(p, new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(UP, p.a), new THREE.Vector3(p.s, p.s, p.s))); }
  const drawn = [...lists].map(([kind, list]) => {
    const k = kinds[kind], make = (g: THREE.BufferGeometry, most: number, shadow: boolean) => { const o = new THREE.InstancedMesh(g, k.mat, Math.min(most, list.length)); o.count = 0; o.castShadow = shadow; o.receiveShadow = true; o.frustumCulled = false; group.add(o); return o; };
    return { list, near: make(k.near, k.far ? 260 : 700, true), far: k.far ? make(k.far, 5000, false) : null };
  });
  let atX = 1e9, atZ = 0, atR = 0;

  // a soft halo round every lamp at night
  const lamps = props.filter((p) => p.kind === "lamp"), head = (p: Prop) => [p.x + Math.sin(p.a) * 2.2, p.y + 8.6, p.z + Math.cos(p.a) * 2.2] as const, g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(lamps.flatMap((p) => head(p)), 3));
  const halo = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...U, uH: { value: 800 } },
    vertexShader: "uniform float uH,uRain; varying float vF; void main(){ vec4 p=modelViewMatrix*vec4(position,1.); float d=-p.z; vF=smoothstep(1100.,500.,d)*smoothstep(2.,9.,d); gl_PointSize=max(1.6,(1.7+uRain*1.4)*uH/d); if(d<1.) gl_PointSize=0.; gl_Position=projectionMatrix*p; }",
    fragmentShader: "uniform float uNight; varying float vF; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=max(0.,1.-d); gl_FragColor=vec4(vec3(1.,.7,.38)*(a*a*.35+pow(a,8.)*1.6)*uNight*vF,1.); }",
  }));
  halo.frustumCulled = false; halo.renderOrder = 5; group.add(halo);

  return {
    group, halo, lamps: lamps.map((p) => { const h = head(p); return { x: h[0], y: p.y, z: h[2] }; }),
    update(x: number, z: number, reach: number) {
      if (Math.hypot(x - atX, z - atZ) > 14 || reach !== atR) {
        atX = x; atZ = z; atR = reach; const close = (reach * 0.4) ** 2, wide = (reach * 3) ** 2, mid = (reach * 1.3) ** 2;
        for (const { list, near, far } of drawn) {
          let n = 0, f = 0; for (const p of list) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < (far ? close : mid) && n < near.instanceMatrix.count) near.setMatrixAt(n++, pose.get(p)!); else if (far && d < wide && f < far.instanceMatrix.count) far.setMatrixAt(f++, pose.get(p)!); }
          near.count = n; near.instanceMatrix.needsUpdate = true; if (far) { far.count = f; far.instanceMatrix.needsUpdate = true; }
        }
      }
      halo.visible = U.uNight.value > 0.02;
    },
  };
}
