// Packs the cars into small files the game loads one at a time: public/cars/<id>.bin, and the everyday cars into traffic.bin.
// Every triangle is sorted into paint, trim, glass or lamps; makers' badges, lettering and number plates are left out.
// The models are listed with their makers in README.md (all CC BY 4.0).
// Usage: node scripts/build-cars.ts <folder with the .glb files> <folder with the .raw textures> [id ...]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
// @ts-expect-error this file ships without types
import { MeshoptSimplifier } from "three/examples/jsm/libs/meshopt_simplifier.module.js";
import { readGlb, type Mat } from "./glb.ts";

await MeshoptSimplifier.ready;
const [, , MODELS, TEXTURES, ...only] = process.argv, OUT = new URL("../public/cars/", import.meta.url); mkdirSync(OUT, { recursive: true });

type Role = "paint" | "trim" | "seat" | "glass" | "lens" | "head" | "tail" | "w_tyre" | "w_trim";
interface Look { role: Role | null; color?: number[]; rough?: number; metal?: number }
/** centre of a triangle, in metres: x across, y up, z forwards */
type Rule = (m: Mat, at: THREE.Vector3, color: number[]) => Look | Role | null;
interface Recipe { file: string; length: number; flip?: boolean; tyre: RegExp; wheel?: RegExp; plate: [number, number]; rule: Rule }
const CHROME: Look = { role: "trim", color: [0.75, 0.76, 0.78], rough: 0.12, metal: 1 }, BLACK: Look = { role: "trim", color: [0.012, 0.012, 0.013], rough: 0.45, metal: 0 }, SHINY: Look = { role: "trim", color: [0.012, 0.012, 0.013], rough: 0.12, metal: 0.2 }, ALLOY: Look = { role: "w_trim", color: [0.5, 0.52, 0.55], rough: 0.28, metal: 0.9 }, DARK_ALLOY: Look = { role: "w_trim", color: [0.035, 0.036, 0.04], rough: 0.3, metal: 0.7 }, DISC: Look = { role: "w_trim", color: [0.3, 0.3, 0.31], rough: 0.35, metal: 0.9 }, AMBER: Look = { role: "trim", color: [0.7, 0.16, 0.01], rough: 0.2, metal: 0 };
const is = (m: Mat, ...n: string[]) => n.some((k) => m.name === k || m.name === `Material.${k}` || m.name === `material_${k}`);
/** Lamp glass drawn as a picture: red parts glow, amber and white ones do not. */
const lamp = (c: number[], at: THREE.Vector3): Look => (c[0] > 0.1 && c[1] < c[0] * 0.3 ? { role: "tail" } : c[0] > 0.25 && c[2] < c[0] * 0.4 ? AMBER : at.z > 0 ? { role: "head" } : { role: "trim", color: [0.6, 0.6, 0.6], rough: 0.2, metal: 0.3 });

const CARS: Record<string, Recipe> = {
  semut: { file: "ae86", length: 4.2, tyre: /^Material\.004$/, wheel: /^Material\.(003|020)$/, plate: [0.62, 0.36], rule: (m, at) => is(m, "001") ? "paint" : is(m, "010", "tofu_shop.002", "fpostersmallwall_textureproduct750x1000") ? null : is(m, "003") ? ALLOY : is(m, "020") ? DISC : is(m, "011") ? "glass" : is(m, "007") ? AMBER : is(m, "005", "012") ? (at.z > 0 ? "head" : CHROME) : is(m, "006", "014") ? "tail" : is(m, "013") ? BLACK : SHINY },
  tupai: { file: "miata", length: 3.95, tyre: /^Material\.014$/, wheel: /^Material\.015$/, plate: [0.62, 0.3], rule: (m, at, c) => is(m, "002") ? "paint" : is(m, "015") ? ALLOY : is(m, "004", "010") ? "glass" : is(m, "008") ? "lens" : is(m, "009") ? "head" : is(m, "012") ? lamp(c, at) : is(m, "013") ? { role: "seat", color: [0.2, 0.2, 0.21], rough: 0.4, metal: 0.8 } : is(m, "001") ? { role: "seat", color: [0.02, 0.02, 0.022], rough: 0.7, metal: 0 } : BLACK },
  belalang: { file: "e36", length: 4.43, tyre: /^Tire/, wheel: /^(MainColor|SeconadryColor|Textures)/, plate: [0.72, 0.36], rule: (m, at, c) => m.name === "Scene" || m.name === "LicencePlate" ? null : m.name === "CarPaint" ? "paint" : m.name === "Windows" ? "glass" : m.name === "Light" ? "head" : m.name === "HeadLights" ? (c[0] > c[2] * 1.6 ? AMBER : "lens") : m.name === "RearLights" ? (c[1] > 0.4 ? { role: "trim", color: [0.7, 0.7, 0.7], rough: 0.2, metal: 0 } : "tail") : m.name === "Mirror" ? CHROME : m.name.startsWith("Main") ? { ...ALLOY, color: [0.6, 0.62, 0.65] } : m.name.startsWith("Sec") ? { role: "w_trim", color: [0.55, 0.42, 0.2], rough: 0.25, metal: 1 } : m.name.startsWith("Tex") ? DISC : m.name === "Exhaust" ? CHROME : BLACK },
  ribut: { file: "rx7", length: 4.28, tyre: /^Material\.011$/, wheel: /^Material\.(014|015)$/, plate: [0.6, 0.3], rule: (m, at, c) => is(m, "007") ? "paint" : is(m, "009") ? (Math.abs(at.x) < 0.72 && Math.abs(at.z) > 1.4 ? null : at.y > 0.6 ? CHROME : BLACK) : is(m, "014") ? ALLOY : is(m, "015") ? DISC : is(m, "003") ? (at.y > 0.78 ? "glass" : SHINY) : is(m, "016", "008") ? "lens" : is(m, "018") ? (at.z > 0 ? "head" : "tail") : is(m, "017") ? "tail" : is(m, "002") ? "head" : is(m, "019") ? lamp(c, at) : BLACK },
  taring: { file: "r34", length: 4.6, tyre: /^Material\.010$/, wheel: /^Material\.012$/, plate: [0.5, 0.38], rule: (m, at, c) => is(m, "032", "013", "015") ? null : is(m, "001") ? "paint" : is(m, "012") ? { ...ALLOY, color: [0.32, 0.33, 0.35] } : is(m, "006") ? "glass" : m.name === "Material" ? "lens" : is(m, "009") ? (c[0] < 0.1 ? SHINY : lamp(c, at)) : is(m, "011") ? lamp(c, at) : is(m, "004") ? (at.z > 1.5 && at.y > 0.45 ? "head" : at.z < -1.5 ? CHROME : { role: "trim", color: [0.3, 0.3, 0.31], rough: 0.35, metal: 0.9 }) : is(m, "005") ? CHROME : BLACK },
  helang: { file: "challenger", length: 5.0, tyre: /^Tire$/, wheel: /^(RIMS_BLACK|visse|plaquette|Material\.012)/, plate: [0.42, 0.36], rule: (m) => m.name === "Carosserie" ? "paint" : is(m, "001") ? "glass" : m.name === "Glace" ? "lens" : is(m, "003") ? "head" : is(m, "006", "004") ? "tail" : is(m, "015") ? null : m.name === "RIMS_BLACK" ? DARK_ALLOY : is(m, "012") ? ALLOY : /^(visse|plaq)/.test(m.name) ? DISC : is(m, "009") ? { role: "trim", color: [0.45, 0.01, 0.01], rough: 0.4, metal: 0.2 } : m.name === "Miror" || m.name === "Chrom" ? CHROME : m.name === "Material" ? DISC && { role: "trim", color: [0.3, 0.3, 0.3], rough: 0.4, metal: 0.8 } : m.name === "Light_RED" ? SHINY : BLACK },
  todak: { file: "nsx", length: 4.42, tyre: /^Material\.011$/, wheel: /^Material\.(023|021|018)$/, plate: [0.42, 0.36], rule: (m, at) => is(m, "016") ? null : is(m, "003") ? "paint" : is(m, "023") ? { ...ALLOY, color: [0.62, 0.64, 0.66] } : is(m, "021", "018") ? DISC : is(m, "004", "005") ? "glass" : is(m, "007", "014") ? "lens" : is(m, "009") ? (Math.abs(at.x) > 0.7 && at.y > 0.86 ? AMBER : "tail") : is(m, "013", "008") || m.name === "material_0" ? (m.name === "material_0" ? AMBER : "head") : is(m, "001", "017") ? CHROME : BLACK },
  harimau: { file: "gt3", length: 4.55, tyre: /^EXT_Tyre/, wheel: /^(EXT_Rim|EXT_Disc)/, plate: [0.52, 0.3], rule: (m, at) => /Logo|LOGO|Sticker|DECALS|Stich|_AT|DAMAGE|INT_(Glass|Windows|Custom|Belts|Carpaint)/.test(m.name) ? null : /^EXT_Carpaint\.0/.test(m.name) ? "paint" : /^EXT_Glass_Windows/.test(m.name) ? "glass" : /^EXT_Glass_Light_INT/.test(m.name) ? "tail" : /^EXT_Glass_light/.test(m.name) ? (at.z > 0 ? "lens" : "tail") : /^EXT_Front_Light_chrome/.test(m.name) || m.name === "Material.001" ? "head" : /^EXT_Front_Light/.test(m.name) ? (at.z > 0 ? { role: "trim", color: [0.35, 0.36, 0.38], rough: 0.2, metal: 0.8 } : SHINY) : /^EXT_Rim/.test(m.name) ? DARK_ALLOY : /^EXT_Disc/.test(m.name) ? DISC : /Caliper/.test(m.name) ? { role: "trim", color: [0.5, 0.35, 0.02], rough: 0.4, metal: 0.1 } : /MIRROR/.test(m.name) ? CHROME : /aluminium|Alumin/.test(m.name) ? { role: "trim", color: [0.35, 0.35, 0.36], rough: 0.3, metal: 0.9 } : m.name.startsWith("INT_") ? { role: "seat", color: m.color.map((v) => v * 0.6), rough: 0.7, metal: 0 } : BLACK },
  naga: { file: "c8", length: 4.63, flip: true, tyre: /^Tire_/, wheel: /^(material|Brake_Disc|Painted_Black)$/, plate: [0.62, 0.24], rule: (m, at, c) => /Badge|License|supergt|Decals|Gauges|Display|Bolt|Indicator_|Unimportant|Carpet|Speakers|Interior_(Buttons|Trim|Display)/.test(m.name) ? null : m.name === "Body_Color" ? "paint" : m.name === "material" || m.name === "Painted_Black" ? DARK_ALLOY : m.name === "Brake_Disc" ? DISC : m.name === "Windshield" || m.name === "Dark_Engine_View_Glass" ? "glass" : m.name === "Other_Glasses_than_Windshield" ? (at.y > 0.78 ? "glass" : "lens") : /^(Taillights|Brake_Lights)$/.test(m.name) ? "tail" : /^(Day_Lights|Headlights)$/.test(m.name) ? "head" : /_Indicator$/.test(m.name) ? (at.z < -1.5 ? "tail" : AMBER) : m.name === "Lights" ? { role: "trim", color: [0.1, 0.1, 0.11], rough: 0.2, metal: 0.6 } : m.name === "Mirror" || m.name === "Chrome" ? CHROME : /^(Interior|Seats)/.test(m.name) ? { role: "seat", color: c.map((v) => v * 0.5), rough: 0.7, metal: 0 } : /^Misc/.test(m.name) ? { role: "trim", color: [0.03, 0.03, 0.03], rough: 0.5, metal: 0.3 } : BLACK },
  garuda: { file: "centenario", length: 4.92, tyre: /^pneu/, wheel: /^(CRBN_JANTE|TIRE32|material|Material\.004|Material\.003)$/, plate: [0.45, 0.3], rule: (m, at) => /LOGO|Logo|CENTENARIO|GLS_AR|^(Display|Vents|Plastic_Dash|Seat_Belt|Body_Colour)$/.test(m.name) || is(m, "24") ? null : is(m, "020", "019") ? "paint" : is(m, "33") ? "glass" : m.name === "Glass" ? "lens" : m.name === "LIGT_BLC" ? "head" : m.name === "LIGT_RED" ? "tail" : m.name === "CRBN_JANTE" ? DARK_ALLOY : m.name === "TIRE32" ? DARK_ALLOY : m.name === "material" ? DARK_ALLOY : is(m, "004", "003") ? DISC : m.name === "MIROR" || m.name === "Metal_C" ? CHROME : m.name === "chrome" ? { role: "trim", color: [0.35, 0.36, 0.38], rough: 0.35, metal: 0.9 } : /^(CUIR|PLAS)$/.test(m.name) || is(m, "19", "21", "016", "27", "012", "014", "25", "013") ? { role: "seat", color: [0.02, 0.021, 0.024], rough: 0.7, metal: 0 } : /^Carbon/.test(m.name) ? { role: "trim", color: [0.025, 0.026, 0.028], rough: 0.2, metal: 0.4 } : BLACK },
  polis: { file: "police", length: 5.25, tyre: /^wheel$/, plate: [0.55, 0.36], rule: (m, at, c) => m.name === "glass" ? "glass" : m.name === "interior" ? { role: "seat", color: [0.02, 0.02, 0.022], rough: 0.8, metal: 0 } : /^roof_light/.test(m.name) ? (m.name === "roof_lights" ? null : { role: "trim", color: [0.02, 0.02, 0.022], rough: 0.3, metal: 0.2 }) : m.name === "brake" ? DISC : at.z > 2.4 && Math.max(...c) < 0.03 ? BLACK : c[0] > 0.12 && c[1] < c[0] * 0.35 && at.z < -1.9 ? "tail" : at.z > 2.05 && at.y > 0.55 && at.y < 0.8 && Math.abs(at.x) > 0.5 && c[0] > 0.04 && c[0] < 0.6 ? "head" : at.y < 0.27 ? BLACK : "paint" },
};
/** The most triangles each part keeps, and how far simplifying may move the surface (share of the car's length). */
const KEEP: Record<Role, [number, number]> = { paint: [18000, 0.0012], trim: [15000, 0.003], seat: [3500, 0.02], glass: [2600, 0.002], lens: [1400, 0.003], head: [1800, 0.004], tail: [1800, 0.003], w_tyre: [1100, 0.02], w_trim: [3600, 0.012] };

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const raws = new Map<string, Uint8Array | null>();
function colorOf(file: string, m: Mat, u: number, v: number) {
  if (m.image < 0) return m.color; const k = `${file}_${m.image}`; let r = raws.get(k); if (r === undefined) { const f = `${TEXTURES}/${k}.raw`; r = existsSync(f) ? readFileSync(f) : null; raws.set(k, r); } if (!r) return m.color;
  const x = Math.floor((u - Math.floor(u)) * 255.99), y = Math.floor((v - Math.floor(v)) * 255.99), i = (y * 256 + x) * 4; return [0, 1, 2].map((c) => linear(r[i + c] / 255) * m.color[c]);
}
class Soup {
  pos: number[] = []; nor: number[] = []; tint: number[] = []; uv: number[] = [];
  geometry(uv = false) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.pos), 3)); g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.nor), 3)); if (this.tint.length) g.setAttribute("tint", new THREE.BufferAttribute(new Float32Array(this.tint), 4)); if (uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(this.uv), 2)); return mergeVertices(g, 1e-4); }
}
function simplify(g: THREE.BufferGeometry, most: number, error: number) {
  let idx = new Uint32Array(g.index!.array); const pos = g.attributes.position.array as Float32Array, nor = g.attributes.normal.array as Float32Array, was = idx.length / 3; if (was <= most) return idx;
  for (const e of [error, error * 3, error * 8]) { [idx] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(g.index!.array), pos, 3, nor, 3, [0.35, 0.35, 0.35], null, most * 3, e, []) as [Uint32Array<ArrayBuffer>]; if (idx.length / 3 < most * 1.25) return idx; }
  if (idx.length / 3 > most * 2.2) [idx] = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, most * 3, 0.05) as [Uint32Array<ArrayBuffer>]; return idx;
}
interface Head { [k: string]: unknown; parts: { role: string; v: number; i: number; at: number; tint?: boolean; uv?: boolean }[] }
function writer(head: Head) {
  const chunks: Buffer[] = []; let at = 0; const put = (a: ArrayBufferView) => { const b = Buffer.from(a.buffer as ArrayBuffer), pad = Buffer.alloc((4 - (b.length % 4)) % 4); chunks.push(b, pad); at += b.length + pad.length; };
  return {
    part(role: string, g: THREE.BufferGeometry, idx: Uint32Array) {
      const map = new Map<number, number>(), order: number[] = [], ids = new Uint16Array(idx.length); idx.forEach((v, k) => { let q = map.get(v); if (q === undefined) { q = order.length; map.set(v, q); order.push(v); } ids[k] = q; }); if (order.length > 65535) throw new Error(`${role} has too many points`);
      const { position, normal, tint, uv } = g.attributes, p = new Int16Array(order.length * 3), n = new Int8Array(order.length * 4), t = new Uint8Array(order.length * 4), w = new Uint16Array(order.length * 2);
      order.forEach((v, k) => { for (let c = 0; c < 3; c++) { p[k * 3 + c] = Math.round(((position.array[v * 3 + c] as number) / 3) * 32767); n[k * 4 + c] = Math.round((normal.array[v * 3 + c] as number) * 127); if (tint) t[k * 4 + c] = Math.round(Math.sqrt(Math.min(1, tint.array[v * 4 + c] as number)) * 255); } if (tint) { const f = tint.array[v * 4 + 3] as number; t[k * 4 + 3] = Math.round((f % 2) * 255); n[k * 4 + 3] = Math.floor(f / 2); } if (uv) for (let c = 0; c < 2; c++) w[k * 2 + c] = Math.round((uv.array[v * 2 + c] as number) * 65535); });
      head.parts.push({ role, v: order.length, i: ids.length, at, ...(tint ? { tint: true } : {}), ...(uv ? { uv: true } : {}) }); put(p); put(n); if (tint) put(t); if (uv) put(w); put(ids); return ids.length / 3;
    },
    save(name: string) { let json = JSON.stringify(head); while ((json.length + 4) % 4) json += " "; const len = Buffer.alloc(4); len.writeUInt32LE(json.length); writeFileSync(new URL(name, OUT), Buffer.concat([len, Buffer.from(json), ...chunks])); return Math.round((at + json.length) / 1024); },
  };
}
const r3 = (v: number) => +v.toFixed(3);

function pack(id: string, car: Recipe) {
  const { mats, parts } = readGlb(`${MODELS}/${car.file}.glb`), box = new THREE.Box3(), p = new THREE.Vector3(), floor = new THREE.Box3();
  // the painted parts give the length; the tyres give the ground
  const probe = new THREE.Vector3(); for (const a of parts) { const m = mats[a.mat], tyre = car.tyre.test(m.name); probe.set(0, 5, 0); const look = car.rule(m, probe, [1, 1, 1]), body = look === "paint"; if (!tyre && !body) continue; for (let i = 0; i < a.pos.length; i += 3) { p.fromArray(a.pos, i); (tyre ? floor : box).expandByPoint(p); } }
  const size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3()), k = car.length / size.z, turn = car.flip ? -1 : 1, place = new THREE.Matrix4().makeScale(k * turn, k, k * turn).multiply(new THREE.Matrix4().makeTranslation(-mid.x, -floor.min.y, -mid.z));
  const hubs = [0, 1, 2, 3].map(() => new THREE.Box3()), corner = (v: THREE.Vector3) => (v.z > 0 ? 0 : 2) + (v.x > 0 ? 1 : 0);
  for (const a of parts) { const q = new THREE.BufferAttribute(a.pos, 3); q.applyMatrix4(place); if (car.flip) for (let i = 0; i < a.nor.length; i += 3) { a.nor[i] *= -1; a.nor[i + 2] *= -1; } if (car.tyre.test(mats[a.mat].name)) for (let i = 0; i < a.pos.length; i += 3) { p.fromArray(a.pos, i); hubs[corner(p)].expandByPoint(p); } }
  const centre = hubs.map((h) => h.getCenter(new THREE.Vector3())), width = hubs.map((h) => h.max.x - h.min.x), radius = hubs.map((h) => (h.max.y - h.min.y) / 2), soups = new Map<Role, Soup>(), wheel = (m: Mat) => car.tyre.test(m.name) || (car.wheel?.test(m.name) ?? false);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), at = new THREE.Vector3();
  for (const a of parts) {
    const m = mats[a.mat];
    for (let t = 0; t < a.index.length; t += 3) {
      const [i, j, l] = [a.index[t], a.index[t + 1], a.index[t + 2]]; A.fromArray(a.pos, i * 3); B.fromArray(a.pos, j * 3); C.fromArray(a.pos, l * 3); at.copy(A).add(B).add(C).divideScalar(3);
      const c = a.uv ? colorOf(car.file, m, (a.uv[i * 2] + a.uv[j * 2] + a.uv[l * 2]) / 3, (a.uv[i * 2 + 1] + a.uv[j * 2 + 1] + a.uv[l * 2 + 1]) / 3) : m.color, w = corner(at), rolls = wheel(m) && Math.hypot(at.y - centre[w].y, at.z - centre[w].z) < radius[w] * 1.06 && Math.abs(at.x) > Math.abs(centre[w].x) - width[w] * 1.1;
      if (rolls && w !== 1) continue; // the front wheel on the +x side stands in for all four
      let look = rolls && car.tyre.test(m.name) && !car.wheel ? (Math.hypot(at.y - centre[w].y, at.z - centre[w].z) > radius[w] * 0.66 ? { role: "w_tyre" as Role } : { ...DARK_ALLOY }) : car.tyre.test(m.name) ? { role: "w_tyre" as Role } : car.rule(m, at, c); if (!look) continue; if (typeof look === "string") look = { role: look }; let role = look.role!;
      if (rolls && role === "trim") role = "w_trim"; if (!rolls && role.startsWith("w_")) role = "trim";
      let s = soups.get(role); if (!s) soups.set(role, (s = new Soup())); const tinted = role === "trim" || role === "seat" || role === "w_trim", tint = tinted ? [...(look.color ?? c), (look.rough ?? 0.5) * 0.999 + 2 * Math.round((look.metal ?? 0) * 100)] : [];
      for (const v of [i, j, l]) { s.pos.push(a.pos[v * 3] - (rolls ? centre[1].x : 0), a.pos[v * 3 + 1] - (rolls ? centre[1].y : 0), a.pos[v * 3 + 2] - (rolls ? centre[1].z : 0)); s.nor.push(a.nor[v * 3], a.nor[v * 3 + 1], a.nor[v * 3 + 2]); s.tint.push(...tint); }
    }
  }
  /** Where the bodywork is at the front or back, at this height. */
  const skin = (y: number, end: 1 | -1) => { let best = 0; for (const r of ["paint", "trim"] as Role[]) { const q = soups.get(r)!.pos; for (let i = 0; i < q.length; i += 9) for (const x of [-0.2, 0.02, 0.2]) { const [ax, ay, az, bx, by, bz, cx, cy, cz] = q.slice(i, i + 9), d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(d) < 1e-9) continue; const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d; if (u < 0 || v < 0 || u + v > 1) continue; const z = u * az + v * bz + (1 - u - v) * cz; if (z * end > best) best = z * end; } } return best * end; };
  const plates = car.plate.map((y, i) => { const e = i ? 1 : -1, lo = skin(y - 0.05, e), hi = skin(y + 0.05, e); return [y, r3(e > 0 ? Math.max(lo, hi) : Math.min(lo, hi)), r3(Math.max(-0.5, Math.min(0.5, Math.atan2(hi - lo, 0.1))))]; });
  const glass = new THREE.Box3().setFromArray(soups.get("glass")!.pos), shell = new THREE.Box3().setFromArray(soups.get("paint")!.pos);
  const head: Head = { radius: r3(radius[1]), wheels: centre.map((c, i) => [r3(c.x), r3(c.y), r3(c.z), r3(radius[i] / radius[1]), r3(width[i] / width[1])]), plates, size: [r3(shell.max.x - shell.min.x), r3(Math.max(shell.max.y, glass.max.y)), r3(shell.max.z - shell.min.z)], parts: [] }, out = writer(head), log: string[] = []; let total = 0;
  for (const [role, s] of soups) { const g = s.geometry(), n = out.part(role, g, simplify(g, ...KEEP[role])); total += n * (role.startsWith("w_") ? 4 : 1); log.push(`${role} ${n}`); }
  const kb = out.save(`${id}.bin`); console.log(id, total | 0, "triangles", kb, "KB size", (head.size as number[]).join(" x "), "wheels", centre.map((c, i) => `${c.x.toFixed(2)},${c.z.toFixed(2)} r${radius[i].toFixed(2)}`).join(" "), "plates", JSON.stringify(plates), "|", log.join(", "));
}

/** The everyday cars share one picture and are drawn many at a time. */
function traffic() {
  const { mats, parts } = readGlb(`${MODELS}/pack.glb`), NAMES = ["Compact", "Hatchback", "minivan", "Pickup", "Sedan", "Wagon", "Coupe"], CELLS = [4, 11, 17, 25, 27, 37, 7, 6, 2, 9, 13, 15, 23, 29], head: Head = { names: NAMES, sizes: [], parts: [] }, out = writer(head), log: string[] = [];
  const middle = (a: { pos: Float32Array }) => new THREE.Box3().setFromArray(a.pos).getCenter(new THREE.Vector3()), wheels = parts.filter((a) => a.node.startsWith("Wheel_") && mats[a.mat].name.startsWith("Whee"));
  for (const name of NAMES) {
    const mine = parts.filter((a) => a.node.startsWith(name)), body = middle(mine[0]), four = wheels.map((w) => ({ w, c: middle(w) })).sort((a, b) => Math.hypot(a.c.x - body.x, a.c.z - body.z) - Math.hypot(b.c.x - body.x, b.c.z - body.z)).slice(0, 4), c = four.reduce((s, q) => s.add(q.c), new THREE.Vector3()).divideScalar(4);
    // along the car: the longer side between the wheels, away from the red lamps
    const others = four.slice(1).map((q) => q.c.clone().sub(four[0].c)).sort((a, b) => a.length() - b.length()), way = others[1].clone().setY(0).normalize(), red = new THREE.Vector3(); let reds = 0;
    const lights = mine.find((a) => mats[a.mat].name.startsWith("Optics"))!; for (let i = 0; i < lights.pos.length / 3; i++) { const u = lights.uv![i * 2], v = lights.uv![i * 2 + 1]; if (u > 0.64 && v > 0.65 && v < 0.85) { red.add(new THREE.Vector3().fromArray(lights.pos, i * 3)); reds++; } } if (red.divideScalar(reds || 1).sub(c).dot(way) > 0) way.negate();
    const turn = new THREE.Matrix4().makeRotationY(-Math.atan2(way.x, way.z)).multiply(new THREE.Matrix4().makeTranslation(-c.x, -Math.min(...four.map((q) => new THREE.Box3().setFromArray(q.w.pos).min.y)), -c.z)), soup = new Soup(), box = new THREE.Box3(), n = new THREE.Vector3();
    for (const a of [...mine, ...four.map((q) => q.w)]) { const m = mats[a.mat], cell = CELLS.indexOf(m.image), glass = m.name.startsWith("Glass"), lampPart = m.name.startsWith("Optics"), q = new THREE.BufferAttribute(a.pos.slice(), 3); q.applyMatrix4(turn); for (const v of a.index) { const x = q.getX(v), y = q.getY(v), z = q.getZ(v); box.expandByPoint(n.set(x, y, z)); soup.pos.push(x, y, z); n.fromArray(a.nor, v * 3).transformDirection(turn); soup.nor.push(n.x, n.y, n.z); const f = (t: number) => Math.min(0.997, Math.max(0.003, t < 0 || t > 1 ? t - Math.floor(t) : t)); soup.uv.push(glass ? 0 : ((cell % 4) + f(a.uv![v * 2])) / 4, glass ? 0 : (Math.floor(cell / 4) + f(a.uv![v * 2 + 1])) / 4); soup.tint.push(glass ? 1 : 0, lampPart && z > 0 ? 1 : 0, lampPart && z < 0 ? 1 : 0, 0); } }
    const mz = (box.max.z + box.min.z) / 2; for (let i = 2; i < soup.pos.length; i += 3) soup.pos[i] -= mz; const s = box.getSize(new THREE.Vector3()); (head.sizes as number[][]).push([r3(s.x), r3(s.y), r3(s.z)]); const g = soup.geometry(true), light = simplify(g, 900, 0.02); log.push(`${name} ${out.part(name, g, new Uint32Array(g.index!.array))}/${out.part(`${name}-far`, g, light)} (${s.x.toFixed(2)} x ${s.y.toFixed(2)} x ${s.z.toFixed(2)})`);
  }
  console.log("traffic", out.save("traffic.bin"), "KB |", log.join(", "));
}
/** Barriers, tyres and other street objects, made ready by scripts/street-props.py. */
function furniture() {
  const { parts } = readGlb(`${MODELS}/furniture.glb`), out = writer({ parts: [] }), log: string[] = [];
  for (const a of parts) { const s = new Soup(); for (const v of a.index) { s.pos.push(a.pos[v * 3], a.pos[v * 3 + 1], a.pos[v * 3 + 2]); s.nor.push(a.nor[v * 3], a.nor[v * 3 + 1], a.nor[v * 3 + 2]); s.uv.push(a.uv![v * 2], a.uv![v * 2 + 1]); } const g = s.geometry(true); log.push(`${a.node} ${out.part(a.node, g, new Uint32Array(g.index!.array))}`); }
  console.log("furniture", out.save("furniture.bin"), "KB |", log.join(", "));
}
for (const [id, car] of Object.entries(CARS)) if (!only.length || only.includes(id)) pack(id, car);
if (!only.length || only.includes("traffic")) traffic();
if (!only.length || only.includes("furniture")) furniture();
