// The three towers everybody knows Kuala Lumpur by, modelled one by one: the Petronas Towers, KL Tower and Merdeka 118.
// They stand on their real footprints from the map; the plain blocks there are left out by buildings.ts.
import * as THREE from "three";
import { buildings, type Building } from "../../shared/city.ts";
import { lit } from "./light.ts";
import { Builder } from "./streets.ts";

const mid = (b: Building) => [b.p.reduce((a, q) => a + q[0], 0) / b.p.length, b.p.reduce((a, q) => a + q[1], 0) / b.p.length];
const close = (b: Building, x: number, z: number, d: number) => { const m = mid(b); return Math.hypot(m[0] - x, m[1] - z) < d; };
export const KL_TOWER = [-471.5, -150.5], MERDEKA = [-811, 1090];
/** The map's own rough shapes of these towers, which the models replace. */
export const replaced = (b: Building) => b.style === 5 || (close(b, KL_TOWER[0], KL_TOWER[1], 6) && b.h > 10.5) || (close(b, MERDEKA[0], MERDEKA[1], 26) && b.h > 120);

// kinds of surface: 0 steel rings and glass, 1 plain steel, 2 fluted concrete, 3 the pod's windows, 4 cut glass
const COLOR = /* glsl */ `
  float kind=vA.z, metal=0., rgh=.5; vec3 wall=vec3(.5), glow=vec3(0.); vec2 tilt=vec2(0.); float px=max(fwidth(vA.x),fwidth(vA.y))*.8+.0005, close1=1.-smoothstep(.25,.7,px);
  #define BAND(x,a,b,w) (smoothstep((a)-(w),(a)+(w),x)-smoothstep((b)-(w),(b)+(w),x))
  vec2 cell=floor(vA.xy),f=fract(vA.xy); float h1=hash21(cell+vA.w*17.),h2=hash21(cell*1.7+vA.w*31.);
  if(kind<.5){ // a rounded steel sunshade over every row of windows
    float ring=BAND(f.y,.0,.36,px), t=clamp(f.y/.36,0.,1.)*2.-1., shade=BAND(f.y,.80,1.,px), glass=1.-ring, mull=BAND(f.x,.0,.05,px); ring=mix(.4,ring,close1); wall=mix(vec3(.05,.075,.095)*(1.-.6*shade),vec3(.62,.65,.68),ring); wall=mix(wall,vec3(.4,.42,.44),mull*(1.-ring)*close1); metal=mix(.5,.9,ring); rgh=mix(.08,.26,ring); tilt.y=t*.75*ring*close1;
    float on=step(h1,uLit*.3)*close1+uLit*.2*(1.-close1); glow=vec3(1.,.86,.62)*on*(1.-ring)*.5; float up=exp(-mod(vA.y-vB.x,60.)*.045); glow+=vec3(.92,.97,1.)*wall*uNight*(ring*(.75+1.5*up)+.05+.25*up);
  } else if(kind<1.5){ wall=vec3(.62,.65,.68)*(.9+.2*vnoise(vA.xy*3.)); metal=.85; rgh=.3; glow=vec3(.92,.97,1.)*wall*uNight*(.5+vB.x); }
  else if(kind<2.5){ float rib=abs(f.x-.5)*2.; wall=vec3(.4,.385,.36)*(.75+.35*fbm(vA.xy*vec2(.9,.12)))*mix(.8,smoothstep(.0,.35,rib)*.35+.65,close1); wall*=1.-.2*BAND(f.y,.0,.04,px); tilt.x=(f.x-.5)*.9*close1; rgh=.85; glow=mix(vec3(.55,.2,1.),vec3(.1,.55,1.),.5+.5*sin(uTime*.12+vA.y*.03))*wall*uNight*(.35+.9*exp(-vWPos.y*.02)+.7*smoothstep(200.,300.,vWPos.y)); }
  else if(kind<3.5){ float win=BAND(f.y,.24,.9,px)*BAND(f.x,.04,.96,px); wall=mix(vec3(.62,.62,.6),vec3(.05,.07,.09),win); metal=win*.6; rgh=mix(.5,.07,win); glow=win*vec3(1.,.78,.5)*uNight*(.35+.5*h1)+(1.-win)*vec3(.7,.35,1.)*uNight*.5; }
  else { // Merdeka 118: triangles of glass meeting at bright edges
    float e=min(vB.x,min(vB.y,vB.z)), w=fwidth(e)*1.2+.12, edge=1.-smoothstep(.45-w,.45+w,e), line1=1.-BAND(f.y,.12,.98,px)*BAND(f.x,.05,.97,px); wall=mix(vec3(.09,.13,.165)*(.85+.3*h2*close1+.12),vec3(.24,.26,.28),line1*close1*.8); metal=.8; rgh=.07+.1*line1*close1; tilt=(vec2(h1,h2)-.5)*.025*close1; wall=mix(wall,vec3(.6),edge); rgh=mix(rgh,.35,edge);
    float on=step(h1,uLit*.34)*close1*(1.-line1)+uLit*.22*(1.-close1); glow=mix(vec3(1.,.85,.6),vec3(.85,.94,1.),h2)*on*.5+edge*uNight*mix(vec3(1.4,1.5,1.7),vec3(1.7,.5,.25),.5+.5*sin(uTime*.2+vWPos.y*.012)); }
  diffuseColor.rgb=wall;`;

type V = [number, number, number];
const cross = (a: V, b: V, c: V): V => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n: V = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };

/** The Petronas floor plan: two squares crossed into an eight-pointed star, with a rounded bay in each inner corner. */
export function star(a: number) {
  const s = Math.PI / 4, p = (((a % s) + s) % s) - s / 2, q = s / 2 - Math.abs(p), sq = Math.SQRT1_2 / Math.cos(s - Math.abs(q)), d = 0.765, r = 0.15, k = r * r - (d * Math.sin(p)) ** 2;
  return Math.max(sq, k > 0 ? d * Math.cos(p) + Math.sqrt(k) : 0);
}

export function buildLandmarks() {
  const b = new Builder();
  /** A wall round a centre between two heights. `shape` gives the radius for each angle; `bay` and `floor` size the windows. */
  const wall = (x: number, z: number, y0: number, r0: number, y1: number, r1: number, sides: number, kind: number, o: { shape?: (a: number) => number; bay?: number; floor?: number; glow?: number; smooth?: boolean; turn?: number } = {}) => {
    const shape = o.shape ?? (() => 1), bay = o.bay ?? 3, floor = o.floor ?? 4.1, at = (i: number, r: number, y: number): V => { const a = (i / sides) * Math.PI * 2 + (o.turn ?? 0); return [x + Math.cos(a) * r * shape(a), y, z + Math.sin(a) * r * shape(a)]; }; let u = 0;
    for (let i = 0; i < sides; i++) {
      const p = at(i, r0, y0), q = at(i + 1, r0, y0), s = at(i, r1, y1), t = at(i + 1, r1, y1), n = cross(p, s, q), l = Math.hypot(q[0] - p[0], q[2] - p[2]) || Math.hypot(t[0] - s[0], t[2] - s[2]), slope = (r0 - r1) / (y1 - y0 || 1), round = (i2: number): V => { const a = (i2 / sides) * Math.PI * 2 + (o.turn ?? 0), k = Math.hypot(1, slope); return [Math.cos(a) / k, slope / k, Math.sin(a) / k]; }, n0 = o.smooth ? round(i) : n, n1 = o.smooth ? round(i + 1) : n, B = [o.glow ?? y0 / floor, 0, 0, 0];
      const v = b.vert(p, n0, [u / bay, y0 / floor, kind, x], B); b.vert(q, n1, [(u + l) / bay, y0 / floor, kind, x], B); b.vert(s, n0, [u / bay, y1 / floor, kind, x], B); b.vert(t, n1, [(u + l) / bay, y1 / floor, kind, x], B); b.i.push(v, v + 2, v + 1, v + 1, v + 2, v + 3); u += l;
    }
  };
  const lid = (x: number, z: number, y: number, r: number, sides: number, shape: (a: number) => number = () => 1, up = 1) => { const c = b.vert([x, y, z], [0, up, 0], [0, 0, 1, x], [0, 0, 0, 0]); for (let i = 0; i <= sides; i++) { const a = (i / sides) * Math.PI * 2; b.vert([x + Math.cos(a) * r * shape(a), y, z + Math.sin(a) * r * shape(a)], [0, up, 0], [0, 0, 1, x], [0, 0, 0, 0]); if (i) up > 0 ? b.i.push(c, c + i + 1, c + i) : b.i.push(c, c + i, c + i + 1); } };
  /** A round bar between two points. */
  const bar = (p: V, q: V, r: number, r2 = r) => { const d = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]), g = new THREE.CylinderGeometry(r2, r, d.length(), 10).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2), P = g.attributes.position, N = g.attributes.normal, s = b.p.length / 3; for (let i = 0; i < P.count; i++) b.vert([P.getX(i), P.getY(i), P.getZ(i)], [N.getX(i), N.getY(i), N.getZ(i)], [0, 0, 1, 0], [0.3, 0, 0, 0]); for (const i of g.index!.array) b.i.push(s + i); };

  // ---------- Petronas Towers, 452 m ----------
  const tops = buildings.filter((q) => q.style === 5 && q.h > 405).map(mid), side = buildings.filter((q) => q.style === 5 && Math.abs(q.h - 185) < 1).map(mid);
  for (const [x, z] of tops) {
    const tiers: [number, number, number][] = [[0, 246, 27], [246, 296, 25], [296, 328, 22.6], [328, 353, 18.4], [353, 370, 13.2]];
    tiers.forEach(([y0, y1, r], i) => { wall(x, z, y0, r, y1, r - (i > 1 ? 0.8 : 0), 96, 0, { shape: star, bay: 1.5 }); wall(x, z, y1 - 0.2, r + 0.5, y1 + 1.3, r + 0.5, 96, 1, { shape: star, glow: 0.8 }); lid(x, z, y1 + 1.3, r + 0.5, 96, star); lid(x, z, y1 - 0.2, r + 0.5, 96, star, -1); });
    // the crown: a cone, a ball of rings, and the spire
    wall(x, z, 371, 8.6, 384, 6.6, 32, 0, { smooth: true, bay: 1.5 }); wall(x, z, 384, 7.2, 385, 7.2, 32, 1, { smooth: true }); lid(x, z, 385, 7.2, 32); wall(x, z, 385, 4.6, 396, 3.1, 24, 0, { smooth: true, bay: 1.5, floor: 2.2 }); lid(x, z, 396, 3.1, 24); wall(x, z, 396, 1.5, 428, 0.75, 16, 1, { smooth: true, glow: 1 });
    for (let k = 0; k < 14; k++) { const a0 = -1.45 + (k * 2.9) / 14, a1 = a0 + 2.9 / 14; wall(x, z, 430 + Math.sin(a0) * 2.5, Math.cos(a0) * 2.5, 430 + Math.sin(a1) * 2.5, Math.cos(a1) * 2.5, 20, 1, { smooth: true, glow: 1.4 }); } wall(x, z, 432, 0.55, 452, 0.08, 10, 1, { smooth: true, glow: 1 });
  }
  for (const [x, z] of side) { wall(x, z, 0, 11.6, 178, 11.6, 48, 0, { smooth: true, bay: 1.5 }); wall(x, z, 178, 12, 179.4, 12, 48, 1, { smooth: true, glow: 0.8 }); lid(x, z, 179.4, 12, 48); }
  if (tops.length === 2) {
    // the bridge between the towers, held up by two long legs
    const [p, q] = tops, l = Math.hypot(q[0] - p[0], q[1] - p[1]), ux = (q[0] - p[0]) / l, uz = (q[1] - p[1]) / l, at = (s: number, w: number, y: number): V => [p[0] + ux * s - uz * w, y, p[1] + uz * s + ux * w], a = 23, e = l - 23;
    const quad = (c: V[], kind: number) => { const n = cross(c[0], c[2], c[1]), v = b.p.length / 3; c.forEach((o, i) => b.vert(o, n, [i % 2 ? (e - a) / 2.4 : 0, i > 1 ? 2 : 0, kind, 3], [0, 0, 0, 0])); b.i.push(v, v + 2, v + 1, v + 1, v + 2, v + 3); };
    quad([at(e, 2.6, 170), at(a, 2.6, 170), at(e, 2.6, 179), at(a, 2.6, 179)], 0); quad([at(a, -2.6, 170), at(e, -2.6, 170), at(a, -2.6, 179), at(e, -2.6, 179)], 0); quad([at(a, 2.6, 179), at(a, -2.6, 179), at(e, 2.6, 179), at(e, -2.6, 179)], 1); quad([at(a, -2.6, 170), at(a, 2.6, 170), at(e, -2.6, 170), at(e, 2.6, 170)], 1);
    for (const w of [-1.4, 1.4]) { bar(at(a + 1.5, w, 119), at(l / 2, w, 169.5), 0.75); bar(at(e - 1.5, w, 119), at(l / 2, w, 169.5), 0.75); } bar(at(l / 2, -2.2, 169.3), at(l / 2, 2.2, 169.3), 1.1);
  }

  // ---------- KL Tower, 421 m: a fluted shaft carrying a pod shaped like a spinning top ----------
  const [kx, kz] = KL_TOWER, flute = (a: number) => 1 + 0.05 * Math.cos(a * 12), S = { shape: flute, bay: 2.2 };
  for (const [y0, r0, y1, r1] of [[0, 15, 12, 12.4], [12, 12.4, 40, 9.8], [40, 9.8, 90, 8.2], [90, 8.2, 190, 7.4], [190, 7.4, 284, 7]]) wall(kx, kz, y0, r0, y1, r1, 72, 2, S);
  for (const [y0, r0, y1, r1, k] of [[284, 7, 292, 9.5, 2], [292, 9.5, 300, 15.5, 2], [300, 15.5, 305, 20.5, 2], [305, 21.2, 313, 23, 3], [313, 23.4, 314, 23.4, 1], [314, 22.4, 322, 21, 3], [322, 21.6, 323, 21.6, 1], [323, 17.4, 330, 15.6, 3], [330, 16, 331, 16, 1], [331, 10, 338, 7.4, 2], [338, 4.2, 356, 3.4, 2], [356, 2.6, 380, 1.7, 1], [380, 1.5, 404, 0.9, 1], [404, 0.6, 421, 0.12, 1]]) wall(kx, kz, y0, r0, y1, r1, 48, k, { smooth: true, bay: 2.4, floor: 3.9, glow: 0.6 });
  for (const [y, r] of [[314, 23.4], [323, 21.6], [331, 16], [338, 7.4], [356, 3.4]]) lid(kx, kz, y, r, 48); lid(kx, kz, 305, 21.2, 48, undefined, -1);

  // ---------- Merdeka 118, 679 m: triangles of glass that turn a little at every stage ----------
  const [mx, mz] = MERDEKA, SIDES = 8, stage = [[0, 25], [118, 24.4], [246, 23.4], [372, 21.8], [482, 18.6]], turn = Math.PI / SIDES, spot = (i: number, k: number): V => { const a = (i / SIDES) * Math.PI * 2 + k * turn * 1 + 0.2, r = stage[k][1] * (1 + 0.06 * Math.cos(2 * a)); return [mx + Math.cos(a) * r, stage[k][0], mz + Math.sin(a) * r]; };
  const facet = (t: V[]) => { let n = cross(t[0], t[1], t[2]); const cx = (t[0][0] + t[1][0] + t[2][0]) / 3 - mx, cz = (t[0][2] + t[1][2] + t[2][2]) / 3 - mz; if (n[0] * cx + n[2] * cz < 0) { t = [t[0], t[2], t[1]]; n = [-n[0], -n[1], -n[2]]; } const tx = -n[2], tz = n[0], tl = Math.hypot(tx, tz) || 1, v = b.p.length / 3; t.forEach((p, i) => { const o = t[(i + 1) % 3], q = t[(i + 2) % 3], e = [q[0] - o[0], q[1] - o[1], q[2] - o[2]], w = [p[0] - o[0], p[1] - o[1], p[2] - o[2]], h = Math.hypot(e[1] * w[2] - e[2] * w[1], e[2] * w[0] - e[0] * w[2], e[0] * w[1] - e[1] * w[0]) / Math.hypot(...(e as V)), B = [0, 0, 0, 0]; B[i] = h; b.vert(p, n, [(((p[0] - mx) * tx + (p[2] - mz) * tz) / tl + 60) / 1.6, p[1] / 4.2, 4, 0.37], B); }); b.i.push(v, v + 1, v + 2); };
  for (let k = 0; k + 1 < stage.length; k++) for (let i = 0; i < SIDES; i++) { facet([spot(i, k), spot(i + 1, k), spot(i, k + 1)]); facet([spot(i + 1, k), spot(i + 1, k + 1), spot(i, k + 1)]); }
  // the top is sliced at a slant and the spire grows out of its high side
  const last = stage.length - 1, rim = Array.from({ length: SIDES }, (_, i): V => { const p = spot(i, last), k = 0.5 + 0.5 * Math.cos((i / SIDES) * Math.PI * 2 + 0.4); return [mx + (p[0] - mx) * 0.86, 494 + k * 25, mz + (p[2] - mz) * 0.86]; }), hub: V = [mx + (rim[0][0] - mx) * 0.55, 527, mz + (rim[0][2] - mz) * 0.55];
  for (let i = 0; i < SIDES; i++) { const j = (i + 1) % SIDES; facet([spot(i, last), spot(j, last), rim[i]]); facet([spot(j, last), rim[j], rim[i]]); facet([rim[i], rim[j], hub]); }
  const q: V = [hub[0], 0, hub[2]]; for (const [y0, r0, y1, r1] of [[505, 5.2, 560, 3.2], [560, 3.2, 620, 1.7], [620, 1.7, 679, 0.12]]) wall(q[0], q[2], y0, r0, y1, r1, 6, 1, { glow: 0.9 });

  const mat = lit(new THREE.MeshStandardMaterial(), { key: "landmark", vars: "varying vec4 vA,vB; varying vec3 vNorm;", vertVars: "attribute vec4 aA,aB; varying vec4 vA,vB; varying vec3 vNorm;", vertex: "vA=aA; vB=aB; vNorm=normal;", color: COLOR, rough: "roughnessFactor=rgh;", light: "outgoingLight+=glow;",
    normal: "{ vec3 T=normalize(cross(vec3(0.,1.,0.),vNorm+vec3(1e-4,0.,0.))); vec3 wn=abs(vNorm.y)>.95?vNorm:normalize(vNorm+T*tilt.x+vec3(0.,tilt.y,0.)); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); } metalnessFactor=metal;" });
  const m = new THREE.Mesh(b.geometry(), mat); m.receiveShadow = true; m.frustumCulled = false; return m;
}
