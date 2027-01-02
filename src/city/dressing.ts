// What stands along the streets: fences, railings, barriers, cones, old tyres, bags and manhole covers.
// It is worked out from the street map as you get near, and flies when a car hits it.
import * as THREE from "three";
import { castNear, directOnly } from "./batch.ts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HALF_X, HALF_Z, near, parked, pointOn as along, repairs, roads, touch, type Road } from "../../shared/city.ts";
import { unpack } from "./cars.ts";
import { lit } from "./light.ts";

const CELL = 80, REACH = 170, STEP = 24;
type Kind = "barrier" | "tyre" | "bag" | "box" | "manhole" | "cone" | "mesh" | "rail";
/** how many are drawn at once, half its width, and how much of a car's speed it takes */
const KINDS: Record<Kind, [number, number, number]> = { barrier: [130, 0.75, 0.16], tyre: [160, 0.3, 0.02], bag: [160, 0.3, 0.01], box: [90, 0.3, 0.1], manhole: [120, 0, 0], cone: [160, 0.2, 0.004], mesh: [420, 0.8, 0.05], rail: [420, 0.8, 0.06] };
interface Item { kind: Kind; x: number; y: number; z: number; h: number; s: number; tilt: number; v: number[] | null; pose: THREE.Matrix4 | null; q: THREE.Quaternion | null }
interface Block { r: Road; s: number; side: number }
const mix = (a: number, b: number) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };

const tone = (g: THREE.BufferGeometry, r: number, gr: number, b: number, rough: number, wire = 0) => { const q = g.index ? g.toNonIndexed() : g, n = q.attributes.position.count, c = new Float32Array(n * 4), w = new Float32Array(n); for (let i = 0; i < n; i++) { c.set([r, gr, b, rough], i * 4); w[i] = wire; } q.setAttribute("aCol", new THREE.BufferAttribute(c, 4)); q.setAttribute("aWire", new THREE.BufferAttribute(w, 1)); return q; };
const bar = (r: number, l: number, x: number, y: number, flat = false) => { const g = new THREE.CylinderGeometry(r, r, l, 6, 1, true); if (flat) g.rotateZ(Math.PI / 2); return g.translate(x, y, 0); };
/** Two metres of chain-link fence, standing along x. */
const meshPanel = () => mergeGeometries([bar(0.035, 2.3, -1, 1.15), bar(0.025, 2, 0, 2.2, true), bar(0.02, 2, 0, 0.12, true)].map((g) => tone(g, 0.3, 0.32, 0.33, 0.5)).concat(tone(new THREE.PlaneGeometry(2, 2.1).translate(0, 1.15, 0), 0.36, 0.38, 0.38, 0.45, 1)));
/** Two metres of iron railing. */
const railPanel = () => mergeGeometries([tone(new THREE.BoxGeometry(0.07, 1.25, 0.07).translate(-1, 0.62, 0), 0.02, 0.025, 0.025, 0.5), ...[0.16, 1.02].map((y) => tone(new THREE.BoxGeometry(2, 0.04, 0.03).translate(0, y, 0), 0.02, 0.025, 0.025, 0.5)), ...Array.from({ length: 12 }, (_, i) => tone(new THREE.BoxGeometry(0.018, 1.1, 0.018).translate(-0.92 + i * 0.166, 0.6, 0), 0.02, 0.025, 0.025, 0.5))]);
function cone() {
  const at = (y: number) => 0.15 - (y / 0.72) * 0.125, ring = (a: number, b: number) => new THREE.CylinderGeometry(at(b), at(a), b - a, 14, 1, true).translate(0, (a + b) / 2, 0), red: [number, number, number] = [0.75, 0.09, 0.01];
  return mergeGeometries([tone(new THREE.BoxGeometry(0.38, 0.045, 0.38).translate(0, 0.022, 0), 0.03, 0.03, 0.03, 0.8), tone(ring(0.04, 0.26), ...red, 0.55), tone(ring(0.26, 0.38), 0.75, 0.75, 0.75, 0.35), tone(ring(0.38, 0.5), ...red, 0.55), tone(ring(0.5, 0.58), 0.75, 0.75, 0.75, 0.35), tone(ring(0.58, 0.72), ...red, 0.55)]);
}

export class Dressing extends THREE.Group {
  private meshes = new Map<Kind, THREE.InstancedMesh>(); private blocks = new Map<string, Block[]>(); private cells = new Map<string, Item[]>(); private flying: Item[] = []; private at = new THREE.Vector2(1e9, 0);
  constructor() {
    super();
    for (const r of roads) if (r.c < 4 && r.p.length > 1 && Math.max(...r.y) < 0.3) for (let s = 12; s < r.length - 12; s += STEP) for (const side of [-1, 1]) { const p = along(r, s, 0), k = this.key(p.x, p.z); let l = this.blocks.get(k); if (!l) this.blocks.set(k, (l = [])); l.push({ r, s, side }); }
    const add = (kind: Kind, g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.InstancedMesh(g, m, KINDS[kind][0]); o.count = 0; o.frustumCulled = false; if (kind !== "manhole") castNear(o); o.receiveShadow = true; this.meshes.set(kind, o); this.add(directOnly(o)); };
    const plain = lit(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, metalness: 0.15 }), { key: "fence", vertVars: "attribute vec4 aCol; attribute float aWire; varying vec4 vCol; varying float vWire; varying vec2 vAt;", vertex: "vCol=aCol; vWire=aWire; vAt=position.xy;", vars: "varying vec4 vCol; varying float vWire; varying vec2 vAt;",
      color: `if(vWire>.5){ vec2 d=vec2(vAt.x+vAt.y,vAt.x-vAt.y)/.075, w=fwidth(d), e=abs(fract(d)-.5); float close=1.-smoothstep(.25,.7,max(w.x,w.y)), on=step(min(e.x,e.y),.035+.5*max(w.x,w.y)); if((close>.5?on:step(fract(52.9829189*fract(dot(gl_FragCoord.xy+5.588238*mod(floor(uTime*60.),64.),vec2(.06711056,.00583715)))),.3))<.5) discard; }
        diffuseColor.rgb=vCol.rgb*(.7+.5*vnoise(vAt*9.+vWPos.xz)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.12,.05,.02),smoothstep(.62,.85,vnoise(vWPos.xz*3.+vWPos.y*5.))*.5*step(vCol.r,.5));`, rough: "roughnessFactor=vCol.a;" });
    add("mesh", meshPanel(), plain); add("rail", railPanel(), plain); add("cone", cone(), plain);
    const load = new THREE.TextureLoader(), tex = `${import.meta.env.BASE_URL}tex/`;
    void Promise.all([unpack("furniture"), load.loadAsync(`${tex}furniture_c.webp`), load.loadAsync(`${tex}furniture_n.webp`)]).then(([{ parts }, map, normalMap]) => {
      map.colorSpace = THREE.SRGBColorSpace; for (const t of [map, normalMap]) { t.flipY = false; t.anisotropy = 4; }
      const m = lit(new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.8 }), { key: "furniture", color: "diffuseColor.rgb*=mix(1.,.7,uWet*.6);", rough: "roughnessFactor=mix(.85,.45,uWet*.7);" });
      for (const [kind, g] of parts) { g.setAttribute("uv", g.attributes.aUv); g.deleteAttribute("aUv"); add(kind as Kind, g, m); } this.at.set(1e9, 0);
    }).catch((e) => console.warn(e));
  }
  private key(x: number, z: number) { return `${Math.floor((x + HALF_X) / CELL)},${Math.floor((z + HALF_Z) / CELL)}`; }

  /** Decides what stands in one part of the city. The same every time, so everybody sees the same street. */
  private fill(k: string) {
    const list: Item[] = []; this.cells.set(k, list);
    const put = (kind: Kind, r: Road, s: number, lat: number, turn = 0, room = 0.55) => {
      if (s < 1 || s > r.length - 1) return false; const p = along(r, s, lat); if (kind !== "manhole" && (touch(p.x, p.z, room, 0) || near(p.x, p.z).some((q) => q.r !== r && q.y < 2 && q.dist < q.r.w / 2 + room + 0.5) || parked.some((c) => Math.abs(c.x - p.x) < 3 && Math.abs(c.z - p.z) < 3) || repairs.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 16))) return false;
      list.push({ kind, x: p.x, y: 0, z: p.z, h: p.h + turn, s: 1, tilt: 0, v: null, pose: null, q: null }); return true;
    };
    for (const { r, s, side } of this.blocks.get(k) ?? []) {
      const a = mix(r.id + side * 3, Math.floor(s / STEP)), n = (i: number) => mix(r.id * 7 + side + i * 5.1, s), edge = side * (r.w / 2 + 2.75), kerb = side * (r.w / 2 + 0.75), run = mix(r.id + side * 9, Math.floor(s / 72));
      if (side > 0 && n(1) > 0.55) put("manhole", r, s + n(2) * 12, (n(3) - 0.5) * (r.w - 3));
      if (run < 0.34) { // a stretch of fence, with things dumped along it
        const kind = run < 0.19 ? "mesh" : "rail"; for (let i = 0; i < STEP; i += 2) put(kind, r, s - STEP / 2 + i + 1, edge, Math.PI / 2);
        if (kind === "mesh") { const c = 2 + Math.floor(n(4) * 4); if (n(5) > 0.45) for (let i = 0; i < c; i++) put("tyre", r, s + n(6) * 8 + i * 0.5, edge - side * (0.45 + n(7 + i) * 0.4), n(9 + i) * 6); if (n(12) > 0.6) put("barrier", r, s - 5, edge - side * 0.6, Math.PI / 2 + (n(13) - 0.5) * 0.3, 0.8); }
      } else if (a > 0.93) { // roadworks at the kerb
        for (let i = 0; i < 4; i++) put("barrier", r, s - 4 + i * 1.9, kerb + side * 0.9, Math.PI / 2 + (n(i) - 0.5) * 0.12, 0.6); for (let i = 0; i < 6; i++) put("cone", r, s - 7 + i * 2.4, side * (r.w / 2 - 0.55), n(i + 20) * 6);
      } else if (a > 0.86) { put("box", r, s, edge, side > 0 ? 0 : Math.PI); if (n(14) > 0.4) for (let i = 0; i < 3; i++) put("bag", r, s + 1 + i * 0.55, edge - side * n(15 + i) * 0.4, n(17 + i) * 6); }
      else if (a > 0.8) for (let i = 0; i < 3; i++) put("cone", r, s + i * 1.6, kerb, n(i) * 6);
      else if (a > 0.74) for (let i = 0; i < 2 + n(2) * 3; i++) put("bag", r, s + i * 0.6, kerb + side * n(3 + i) * 0.4, n(8 + i) * 6);
    }
    return list;
  }

  /** Knocks over whatever the car is touching. Gives back how hard the knock was, 0 to 1. */
  knock(x: number, z: number, h: number, vx: number, vz: number) {
    const speed = Math.hypot(vx, vz); let hard = 0; if (speed < 1.5) return 0; const s = Math.sin(h), c = Math.cos(h);
    for (const [dx, dz] of [[0, 0], [3, 3], [-3, 3], [3, -3], [-3, -3]]) { const l = this.cells.get(this.key(x + dx, z + dz)); if (!l || (dx && l === this.cells.get(this.key(x, z)))) continue;
      for (const o of l) { const [, r, take] = KINDS[o.kind]; if (o.v || !r) continue; const ax = o.x - x, az = o.z - z, along1 = ax * s + az * c, across = ax * c - az * s; if (Math.abs(along1) > 2.1 + r * 0.6 || Math.abs(across) > 0.9 + r * 0.6) continue;
        const heavy = o.kind === "barrier" ? 0.45 : o.kind === "mesh" || o.kind === "rail" ? 0.6 : 0.95; o.v = [vx * heavy + across * c * 1.5, Math.min(7, 1 + speed * 0.13 * (0.5 + Math.random())), vz * heavy - across * s * 1.5, (Math.random() - 0.5) * speed * 0.5, (Math.random() - 0.5) * speed * 0.3, (Math.random() - 0.5) * speed * 0.5]; o.q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), o.h); this.flying.push(o); hard = Math.max(hard, take * Math.min(1, speed / 25)); } }
    return hard;
  }

  update(x: number, z: number, dt: number) {
    const spin = new THREE.Quaternion(), e = new THREE.Euler();
    for (const o of this.flying) { const v = o.v!; v[1] -= 9.8 * dt; o.x += v[0] * dt; o.y += v[1] * dt; o.z += v[2] * dt; const low = o.kind === "cone" || o.kind === "tyre" || o.kind === "bag" ? 0.12 : 0.06; if (o.y < low && v[1] < 0) { o.y = low; v[1] *= -0.32; const drag = Math.exp(-dt * 9); for (const i of [0, 2, 3, 4, 5]) v[i] *= drag; } o.q!.premultiply(spin.setFromEuler(e.set(v[3] * dt, v[4] * dt, v[5] * dt))); }
    const moving = this.flying.length > 0; this.flying = this.flying.filter((o) => Math.abs(o.v![0]) + Math.abs(o.v![2]) + Math.abs(o.v![1]) > 0.25 || o.y > 0.2);
    if (!moving && Math.hypot(this.at.x - x, this.at.y - z) < 10) return; this.at.set(x, z);
    for (const m of this.meshes.values()) m.count = m.userData.near = 0; const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), list: { o: Item; d: number }[] = [], live = new Set<string>();
    for (let a = -REACH; a < REACH + CELL; a += CELL) for (let b = -REACH; b < REACH + CELL; b += CELL) { const k = this.key(x + a, z + b); if (live.has(k)) continue; live.add(k); for (const o of this.cells.get(k) ?? this.fill(k)) { const d = Math.hypot(o.x - x, o.z - z); if (d < REACH) list.push({ o, d }); } }
    if (!moving) for (const k of this.cells.keys()) if (!live.has(k)) this.cells.delete(k); // put right again once nobody is near
    list.sort((a, b) => a.d - b.d);
    for (const { o, d } of list) { const m = this.meshes.get(o.kind); if (!m || m.count >= KINDS[o.kind][0]) continue; m.setMatrixAt(m.count++, m4.compose(p.set(o.x, o.y + (o.kind === "manhole" ? -0.045 : 0), o.z), o.q ?? q.setFromAxisAngle(UP, o.h), one)); if (d < 48) m.userData.near = m.count; }
    for (const m of this.meshes.values()) { m.instanceMatrix.needsUpdate = true; m.visible = m.count > 0; }
  }
}
