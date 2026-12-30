// Reads a .glb file into plain triangles with their materials, all in world space.
import { readFileSync } from "node:fs";
import * as THREE from "three";

export interface Mat { name: string; color: number[]; metal: number; rough: number; alpha: number; emit: number[]; image: number; blend: boolean }
export interface Part { node: string; mat: number; pos: Float32Array; nor: Float32Array; uv: Float32Array | null; index: Uint32Array }
const KINDS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array } as Record<number, new (b: ArrayBuffer) => ArrayLike<number> & { BYTES_PER_ELEMENT: number }>;
const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export function readGlb(file: string) {
  const buf = readFileSync(file), n = buf.readUInt32LE(12), g = JSON.parse(buf.toString("utf8", 20, 20 + n)), bin = 28 + n;
  const read = (i: number) => {
    const a = g.accessors[i], v = g.bufferViews[a.bufferView], K = KINDS[a.componentType], c = SIZE[a.type], bytes = (K as unknown as { BYTES_PER_ELEMENT: number }).BYTES_PER_ELEMENT, stride = v.byteStride ?? bytes * c, at = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), out = new Float64Array(a.count * c);
    for (let k = 0; k < a.count; k++) { const one = new K(buf.buffer.slice(buf.byteOffset + at + k * stride, buf.byteOffset + at + k * stride + bytes * c) as ArrayBuffer); for (let j = 0; j < c; j++) out[k * c + j] = one[j]; }
    return out;
  };
  const mats: Mat[] = (g.materials ?? []).map((m: any) => { const p = m.pbrMetallicRoughness ?? {}, s = m.extensions?.KHR_materials_pbrSpecularGlossiness, c = p.baseColorFactor ?? s?.diffuseFactor ?? [1, 1, 1, 1], t = p.baseColorTexture ?? s?.diffuseTexture; return { name: m.name ?? "", color: c.slice(0, 3), metal: p.metallicFactor ?? (s ? 0 : 1), rough: p.roughnessFactor ?? (s ? 1 - (s.glossinessFactor ?? 1) : 1), alpha: c[3] ?? 1, emit: m.emissiveFactor ?? [0, 0, 0], image: t ? g.textures[t.index].source : -1, blend: m.alphaMode === "BLEND" }; });
  const parts: Part[] = [];
  const walk = (i: number, up: THREE.Matrix4, name: string) => {
    const o = g.nodes[i], m = new THREE.Matrix4(); if (o.matrix) m.fromArray(o.matrix); else m.compose(new THREE.Vector3(...(o.translation ?? [0, 0, 0])), new THREE.Quaternion(...(o.rotation ?? [0, 0, 0, 1])), new THREE.Vector3(...(o.scale ?? [1, 1, 1]))); m.premultiply(up); const label = o.name ?? name;
    if (o.mesh !== undefined) for (const p of g.meshes[o.mesh].primitives) {
      if ((p.mode ?? 4) !== 4) continue; const q = new THREE.BufferGeometry(); q.setAttribute("position", new THREE.BufferAttribute(new Float32Array(read(p.attributes.POSITION)), 3)); const count = q.attributes.position.count; if (p.indices !== undefined) q.setIndex(new THREE.BufferAttribute(new Uint32Array(read(p.indices)), 1)); else q.setIndex(new THREE.BufferAttribute(new Uint32Array(count).map((_, k) => k), 1));
      if (p.attributes.NORMAL !== undefined) q.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(read(p.attributes.NORMAL)), 3)); else q.computeVertexNormals(); q.applyMatrix4(m); const index = q.index!.array as Uint32Array; if (m.determinant() < 0) for (let k = 0; k < index.length; k += 3) { const t = index[k]; index[k] = index[k + 1]; index[k + 1] = t; }
      parts.push({ node: label, mat: p.material ?? 0, pos: q.attributes.position.array as Float32Array, nor: q.attributes.normal.array as Float32Array, uv: p.attributes.TEXCOORD_0 === undefined ? null : new Float32Array(read(p.attributes.TEXCOORD_0)), index });
    }
    for (const c of o.children ?? []) walk(c, m, label);
  };
  for (const r of g.scenes[g.scene ?? 0].nodes) walk(r, new THREE.Matrix4(), "");
  const image = (i: number) => { const im = g.images[i], v = g.bufferViews[im.bufferView]; return { type: im.mimeType as string, data: buf.subarray(bin + (v.byteOffset ?? 0), bin + (v.byteOffset ?? 0) + v.byteLength) }; };
  return { mats, parts, image, images: g.images?.length ?? 0 };
}
