// Packs the cars made by scripts/cars.py into small files the game loads one at a time: public/cars/<id>.bin.
// Parts are merged by material and simplified to two levels of detail. Shapes adapted from the Khronos "Car Concept" model, CC BY 4.0.
// Usage: node scripts/build-car.ts <folder with the .glb files>
import { mkdirSync, readdirSync } from "node:fs";
import { readFileSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
// @ts-expect-error this file ships without types
import { MeshoptSimplifier } from "three/examples/jsm/libs/meshopt_simplifier.module.js";

await MeshoptSimplifier.ready;
mkdirSync(new URL("../public/cars/", import.meta.url), { recursive: true });
const KEEP: Record<string, [number, number]> = { paint: [0.55, 0.05], second: [0.45, 0.04], dark: [0.22, 0.02], glass: [0.5, 0.08], seat: [0.3, 0], w_rim: [0.4, 0.03], w_disc: [0.3, 0], w_tyre: [1, 0.35], head: [1, 0.3], tail: [1, 0.3], signal: [1, 0], mirror: [0.7, 0] };
const SIZE: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
for (const name of readdirSync(process.argv[2]).filter((f) => f.endsWith(".glb"))) pack(name);

function pack(name: string) {
const file = readFileSync(`${process.argv[2]}/${name}`), n = file.readUInt32LE(12), gltf = JSON.parse(file.subarray(20, 20 + n).toString()), bin = file.subarray(28 + n);
function read(i: number) {
  const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView], k = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[a.type], w = SIZE[a.componentType], step = v.byteStride ?? k * w, at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), out = new Float32Array(a.count * k);
  for (let j = 0; j < a.count; j++) for (let c = 0; c < k; c++) { const o = at + j * step + c * w; out[j * k + c] = a.componentType === 5126 ? bin.readFloatLE(o) : a.componentType === 5125 ? bin.readUInt32LE(o) : a.componentType === 5123 ? bin.readUInt16LE(o) : a.componentType === 5122 ? bin.readInt16LE(o) / (a.normalized ? 32767 : 1) : a.componentType === 5121 ? bin.readUInt8(o) : bin.readInt8(o) / (a.normalized ? 127 : 1); }
  return out;
}
const role = (m: string) => [["Glass", "glass"], ["Interior", "seat"], ["Paint 2", "second"], ["Paint 1", "paint"], ["Signal", "signal"], ["Brakelight", "tail"], ["Headlight", "head"], ["Mirror", "mirror"], ["Disc", "disc"], ["Tire", "tyre"], ["Rim", "rim"], ["Brake", "disc"], ["paint", "paint"], ["second", "second"]].find(([k]) => m.startsWith(k))?.[1] ?? "dark";
const parts = new Map<string, THREE.BufferGeometry[]>(), wheels: number[][] = [], hubs = new Map<string, THREE.Box3>(), front: { g: THREE.BufferGeometry; r: string }[] = [];
for (const o of gltf.nodes) {
  if (o.mesh === undefined) continue;
  for (const p of gltf.meshes[o.mesh].primitives) {
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(read(p.attributes.POSITION), 3)); g.setAttribute("normal", new THREE.BufferAttribute(read(p.attributes.NORMAL), 3)); g.setIndex(Array.from(read(p.indices)));
    if (o.translation || o.rotation || o.scale) g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...(o.translation ?? [0, 0, 0])), new THREE.Quaternion(...(o.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(o.scale ?? [1, 1, 1]))));
    g.rotateY(Math.PI); // our cars point along +z
    const hub: string = o.extras?.hub ?? "", r = role(gltf.materials[p.material]?.name ?? "");
    if (hub) { if (r === "tyre") { g.computeBoundingBox(); const b = hubs.get(hub) ?? new THREE.Box3(); hubs.set(hub, b.union(g.boundingBox!)); } if (hub === "WheelFrontL") front.push({ g, r }); continue; }
    let l = parts.get(r); if (!l) parts.set(r, (l = [])); l.push(g);
  }
}
const middle = (h: string) => hubs.get(h)!.getCenter(new THREE.Vector3());
for (const h of hubs.keys()) wheels.push(middle(h).toArray());
for (const { g, r } of front) { const m = middle("WheelFrontL"), k = `w_${r === "dark" ? "rim" : r}`; g.translate(-m.x, -m.y, -m.z); let l = parts.get(k); if (!l) parts.set(k, (l = [])); l.push(g); }
const radius = (hubs.get("WheelFrontL")!.max.y - hubs.get("WheelFrontL")!.min.y) / 2;

const chunks: Buffer[] = [], head: { radius: number; wheels: number[][]; parts: { role: string; lod: number; v: number; i: number; at: number }[] } = { radius: +radius.toFixed(3), wheels: wheels.map((w) => w.map((v) => +v.toFixed(3))), parts: [] }; let at = 0;
// how much detail each part keeps, close up and far away
let total = [0, 0];
for (const [part, list] of parts) for (const lod of [0, 1]) {
  const keep = KEEP[part]?.[lod] ?? 0.3; if (!keep) continue;
  const g = mergeVertices(mergeGeometries(list), 1e-4), pos = g.attributes.position.array as Float32Array, nor = g.attributes.normal.array as Float32Array, idx = new Uint32Array(g.index!.array), want = Math.floor((idx.length * keep) / 3) * 3;
  let [out] = keep < 1 ? MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, nor, 3, [0.4, 0.4, 0.4], null, want, lod ? 0.08 : 0.02, []) as [Uint32Array] : [idx];
  if (lod && out.length > want * 1.6) [out] = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, want, 0.1) as [Uint32Array];
  const map = new Map<number, number>(), order: number[] = [], ids = new Uint16Array(out.length); out.forEach((v, k) => { let q = map.get(v); if (q === undefined) { q = order.length; map.set(v, q); order.push(v); } ids[k] = q; });
  if (order.length > 65535) throw new Error(`${part} has too many points`);
  const p = new Int16Array(order.length * 3), q = new Int8Array(order.length * 4); order.forEach((v, k) => { for (let c = 0; c < 3; c++) { p[k * 3 + c] = Math.round((pos[v * 3 + c] / 3) * 32767); q[k * 4 + c] = Math.round(nor[v * 3 + c] * 127); } });
  head.parts.push({ role: part, lod, v: order.length, i: ids.length, at }); total[lod] += ids.length / 3;
  for (const a of [p, q, ids]) { const b = Buffer.from(a.buffer), pad = Buffer.alloc((4 - (b.length % 4)) % 4); chunks.push(b, pad); at += b.length + pad.length; }
}
let json = JSON.stringify(head); while ((json.length + 4) % 4) json += " "; const len = Buffer.alloc(4); len.writeUInt32LE(json.length);
writeFileSync(new URL(`../public/cars/${name.replace(".glb", ".bin")}`, import.meta.url), Buffer.concat([len, Buffer.from(json), ...chunks]));
console.log(name, { closeUp: total[0], far: total[1], radius: head.radius, wheels: head.wheels.map((w) => w.join(" ")).join(" | "), kb: Math.round((at + json.length) / 1024) });
}
