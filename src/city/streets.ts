// Everything flat: ground, parks, water, streets with their markings, and the flyovers.
import * as THREE from "three";
import { batch } from "./batch.ts";
import { areas, near, roads, type Road } from "../../shared/city.ts";
import { lit, U } from "./light.ts";

export const loadTexture = (() => {
  const loader = new THREE.TextureLoader();
  return (name: string, color = false) => { const t = loader.load(`${import.meta.env.BASE_URL}tex/${name}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (color) t.colorSpace = THREE.SRGBColorSpace; return t; };
})();
export class Builder {
  p: number[] = []; n: number[] = []; a: number[] = []; b: number[] = []; i: number[] = [];
  vert(p: number[], n: number[], a: number[], b: number[]) { this.p.push(...p); this.n.push(...n); this.a.push(...a); this.b.push(...b); return this.p.length / 3 - 1; }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("aA", new THREE.Float32BufferAttribute(this.a, 4)); g.setAttribute("aB", new THREE.Float32BufferAttribute(this.b, 4)); g.setIndex(this.i);
    return g;
  }
}
const UP = [0, 1, 0];
const ONCE = { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp };

/** A road cut into short pieces, with how far each point is from the nearest junction. */
interface Station { x: number; z: number; y: number; s: number; nx: number; nz: number; j: number }
function stations(r: Road): Station[] {
  const out: Station[] = [];
  for (let k = 0; k < r.p.length; k++) {
    const a = r.p[Math.max(0, k - 1)], b = r.p[k], c = r.p[Math.min(r.p.length - 1, k + 1)];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, l2 = Math.hypot(c[0] - b[0], c[1] - b[1]) || 1;
    let tx = (b[0] - a[0]) / l1 + (c[0] - b[0]) / l2, tz = (b[1] - a[1]) / l1 + (c[1] - b[1]) / l2; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    // widen the join on bends so the edges stay parallel
    const cos = k && k < r.p.length - 1 ? Math.max(0.55, tx * ((b[0] - a[0]) / l1) + tz * ((b[1] - a[1]) / l1)) : 1;
    const here = { x: b[0], z: b[1], y: r.y[k], s: r.at[k], nx: -tz / cos, nz: tx / cos, j: 99 }, last = out.at(-1);
    if (last) {
      const n = Math.ceil(l1 / 5), ex = -(b[1] - a[1]) / l1, ez = (b[0] - a[0]) / l1;
      for (let i = 1; i < n; i++) { const f = i / n; out.push({ x: last.x + (here.x - last.x) * f, z: last.z + (here.z - last.z) * f, y: last.y + (here.y - last.y) * f, s: last.s + (here.s - last.s) * f, nx: ex, nz: ez, j: 99 }); }
    }
    out.push(here);
  }
  if (r.c > 4) return out.map((o) => ({ ...o, j: 0 }));
  for (const o of out) for (const q of near(o.x, o.z)) {
    if (q.r === r || q.r.c > 4 || Math.abs(q.y - o.y) > 1.5 || q.dist > q.r.w / 2 + 1) continue;
    // the same road carrying on is not a junction
    const cross = Math.abs(q.tx * o.nx + q.tz * o.nz); if (cross > 0.4) o.j = 0;
  }
  for (let i = 1; i < out.length; i++) out[i].j = Math.min(out[i].j, out[i - 1].j + out[i].s - out[i - 1].s);
  for (let i = out.length - 2; i >= 0; i--) out[i].j = Math.min(out[i].j, out[i + 1].j + out[i + 1].s - out[i].s);
  return out;
}

const VARS = "varying vec4 vA,vB; uniform sampler2D tAsC,tAsN,tAsR,tPaC,tPaN,tGrC,tGrN;";
const VERT = { vertVars: "attribute vec4 aA,aB; varying vec4 vA,vB;", vertex: "vA=aA; vB=aB;" };
const flatNormal = "normal=normalize((viewMatrix*vec4(normalize(vec3(bumpN.x,1.,-bumpN.y)),0.)).xyz);";
// (7) mirrored scene for wet ground: the rougher the surface, the blurrier the picture
const MIRROR = /* glsl */ `
vec3 mirrored(vec3 P,vec2 n,float blur){ vec4 q=uMirrorM*vec4(P,1.); return textureLod(tMirror,q.xy/q.w+n*.05,blur).rgb; }`;
const wetLight = /* glsl */ `
  { float fres=.03+.97*pow(1.-max(0.,dot(wV,wN)),5.), k=wetness*uMirrorOn*(1.-smoothstep(.25,.9,abs(vWPos.y-uMirrorY)));
    outgoingLight=mix(outgoingLight,mirrored(vWPos,bumpN,(1.-wetness)*3.5+smoothstep(20.,160.,distance(cameraPosition,vWPos))*1.5),k*clamp(fres*1.35+.05,0.,.92)); }`;
const ROAD_COLOR = /* glsl */ `
  float lat=vA.x,along=vA.y,wide=vA.z,kind=vA.w,oneway=vB.x,cls=vB.y,junc=vB.z; vec2 P=vWPos.xz; vec2 bumpN; float wetness=0.,rgh=.9;
  float far1=smoothstep(30.,140.,distance(cameraPosition,vWPos));
  if(kind<.5){ // pavement with a painted kerb, black and white as in the city
    float edge=abs(lat)-wide*.5; diffuseColor.rgb=texture2D(tPaC,P*.31).rgb*vec3(.95,.92,.88)*(.75+.4*vnoise(P*.17)); bumpN=(texture2D(tPaN,P*.31).xy*2.-1.)*.8; rgh=.82;
    float kerb=1.-smoothstep(.26,.3,edge); float seg=step(.5,fract(along*.5)); diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.035),vec3(.62),seg)*(.6+.5*vnoise(P*3.)),kerb*step(cls,3.5));
    wetness=smoothstep(.55,1.,uWet)*.35*smoothstep(.4,.7,fbm(P*.4));
  } else {
    vec2 uv=P*.23; vec3 base=mix(texture2D(tAsC,uv).rgb,texture2D(tAsC,uv*.37+.3).rgb,.45);
    float patches=fbm(P*.09),stain=fbm(vec2(lat*1.1,along*.05)+cls); diffuseColor.rgb=mix(vec3(dot(base,vec3(.33))),base,.45)*vec3(1.05,1.,.95)*(.74+.5*patches)*mix(.86,1.12,stain);
    float lane=(wide-1.)/max(1.,floor((wide-.6)/3.3)); float track=abs(fract((lat+wide*.5-.5)/lane)-.5); diffuseColor.rgb*=1.-.16*smoothstep(.16,.24,track)*(1.-smoothstep(.3,.38,track));
    // repairs and cracks
    vec2 cell=floor(vec2(lat*.4,along*.07)); if(hash21(cell+cls)>.86) diffuseColor.rgb*=.74;
    float crack=abs(vnoise(P*.55+vnoise(P*2.)*.7)-.5); diffuseColor.rgb*=mix(.55,1.,smoothstep(.0,.018,crack)+far1*.9);
    bumpN=(texture2D(tAsN,uv).xy*2.-1.)*mix(1.1,.2,far1); rgh=mix(.78,.97,texture2D(tAsR,uv).r);
    // lane lines, edges and crossings
    float w=fwidth(lat)*.75+.004, wa=fwidth(along)*.75+.004, wear=smoothstep(.2,.55,fbm(P*1.3)+.12), ln=0.; vec3 paint=vec3(.72);
    float clear1=smoothstep(4.5,5.5,junc)*step(cls,4.5);
    #define LINE(c,h) (1.-smoothstep(h-w,h+w,abs(lat-(c))))
    if(clear1>0.&&wide>6.){ float n=floor((wide-.6)/3.3), dash=smoothstep(-.02-wa*.12,.02+wa*.12,.5-abs(fract(along/9.)-.5)-.22);
      if(oneway>.5){ for(float i=1.;i<n;i++) ln=max(ln,LINE(-wide*.5+.5+i*(wide-1.)/n,.06)*dash); }
      else { float h=floor(n*.5); if(h>1.) ln=max(ln,max(LINE(.12,.05),LINE(-.12,.05))); else ln=max(ln,LINE(0.,.06)*dash);
        for(float i=1.;i<h;i++) ln=max(ln,max(LINE(i*(wide*.5-.5)/h,.06),LINE(-i*(wide*.5-.5)/h,.06))*dash); }
      float e=1.-smoothstep(.05-w,.05+w,abs(abs(lat)-wide*.5+.38)); paint=mix(paint,vec3(.62,.42,.05),step(2.5,cls)*e); ln=max(ln,e); }
    ln*=clear1;
    if(cls<3.5&&wide>6.5&&junc>.02){ float z=smoothstep(1.-wa,1.+wa,junc)*(1.-smoothstep(4.-wa,4.+wa,junc))*smoothstep(-w*2.,w*2.,.25-abs(fract(lat)-.5))*step(abs(lat),wide*.5-.5);
      ln=max(ln,z); ln=max(ln,smoothstep(5.-wa,5.+wa,junc)*(1.-smoothstep(5.35-wa,5.35+wa,junc))*step(abs(lat),wide*.5-.5)); }
    diffuseColor.rgb=mix(diffuseColor.rgb,paint,ln*wear*.88); rgh=mix(rgh,.62,ln*wear);
    // (1) noise-shaped puddles in the low spots, (3) far smoother than the tarmac
    float low=fbm(P*.13)*.62+fbm(P*.45)*.3+.1*smoothstep(.3,.5,abs(lat)/wide), pud=smoothstep(.0,.13,low-mix(.64,.45,uWet));
    float damp=smoothstep(.0,.35,low-mix(.6,.16,uWet)); wetness=max(pud,damp*.3*smoothstep(.35,.9,uWet));
    diffuseColor.rgb*=mix(1.,.42,max(pud,damp*.75)); vec2 rip=vec2(0.);
    if(uRain>.05&&far1<1.){ vec2 g=P*2.2; vec2 id=floor(g); float t0=fract(uTime*1.3+hash21(id)); vec2 c0=fract(g)-.5-(vec2(hash21(id+3.),hash21(id+7.))-.5)*.5; float dd=length(c0); rip=normalize(c0+1e-4)*sin((dd-t0*.5)*46.)*exp(-pow((dd-t0*.5)*14.,2.))*(1.-t0)*uRain*(1.-far1); }
    bumpN=mix(bumpN,(vec2(vnoise(P*2.5+uTime*.7),vnoise(P*2.5+9.-uTime*.6))-.5)*.03,wetness)+rip*.5*wetness; rgh=mix(rgh,.05,wetness);
  }`;

function ground(): THREE.Group {
  const g = new THREE.Group(), tex = { tAsC: { value: loadTexture("asphalt_c", true) }, tAsN: { value: loadTexture("asphalt_n") }, tAsR: { value: loadTexture("asphalt_r") }, tPaC: { value: loadTexture("pave_c", true) }, tPaN: { value: loadTexture("pave_n") }, tGrC: { value: loadTexture("grass_c", true) }, tGrN: { value: loadTexture("grass_n") } };
  const add = (geo: THREE.BufferGeometry, m: THREE.MeshStandardMaterial, order: number) => { const o = new THREE.Mesh(geo, m); o.receiveShadow = true; o.renderOrder = order; g.add(o); return o; };
  const base = new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2);
  add(base, lit(new THREE.MeshStandardMaterial({ roughness: 0.95, ...ONCE }), {
    key: "base", uniforms: tex, vars: VARS.replace("varying vec4 vA,vB;", ""), color: `vec2 P=vWPos.xz,bumpN; float gr=smoothstep(.5,.6,fbm(P*.021)+.12*vnoise(P*.6)-.06);
      vec3 pav=texture2D(tPaC,P*.23).rgb*vec3(.8,.77,.72)*(.55+.6*fbm(P*.12)); vec3 grs=texture2D(tGrC,P*.4).rgb*vec3(.5,.62,.4); diffuseColor.rgb=mix(pav,grs,gr);
      bumpN=mix(texture2D(tPaN,P*.23).xy,texture2D(tGrN,P*.4).xy,gr)*2.-1.;`, rough: "roughnessFactor=mix(.95,.6,smoothstep(.5,1.,uWet));", normal: flatNormal,
  }), 8);

  const land = new Builder(), water = new Builder();
  for (const a of areas) {
    const b = a.kind === "water" ? water : land, at = b.p.length / 3;
    for (const [x, z] of a.p) b.vert([x, 0, z], UP, [0, 0, 0, a.kind === "forest" ? 1 : 0], [0, 0, 0, 0]);
    for (const t of THREE.ShapeUtils.triangulateShape(a.p.map(([x, z]) => new THREE.Vector2(x, z)), [])) b.i.push(at + t[0], at + t[2], at + t[1]);
  }
  const under = (n: number) => ({ ...ONCE, polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n * 4, side: THREE.DoubleSide });
  add(land.geometry(), lit(new THREE.MeshStandardMaterial({ roughness: 0.92, ...under(1) }), {
    key: "land", uniforms: tex, vars: VARS, ...VERT, color: `vec2 P=vWPos.xz,bumpN=texture2D(tGrN,P*.45).xy*2.-1.; diffuseColor.rgb=mix(texture2D(tGrC,P*.45).rgb,texture2D(tGrC,P*.11).rgb,.4)*mix(vec3(.48,.62,.36),vec3(.36,.46,.28),vA.w)*(.6+.7*fbm(P*.06));`, normal: flatNormal,
  }), 7);
  add(water.geometry(), lit(new THREE.MeshStandardMaterial({ roughness: 0.04, ...under(2) }), {
    key: "water", uniforms: tex, vars: VARS + MIRROR, ...VERT, color: `vec2 P=vWPos.xz; float t=uTime; vec2 bumpN=(vec2(vnoise(P*.9+t*.5),vnoise(P*.9+17.-t*.4))+vec2(vnoise(P*2.7-t*.8),vnoise(P*2.7+5.+t*.9))*.5-.75)*.14;
      // a shallow tiled pool: (8) light focused by the ripples dances over the floor
      vec2 F=P+bumpN*2.-normalize(cameraPosition-vWPos).xz*.8; vec2 tl=abs(fract(F*1.6)-.5); vec3 floorC=mix(vec3(.10,.30,.33),vec3(.05,.16,.18),step(.46,max(tl.x,tl.y)))*(.7+.5*vnoise(floor(F*1.6)));
      float cs=caustic(F*.19,t*.55); diffuseColor.rgb=floorC*.75;`, normal: flatNormal,
    light: `float wetness=1.; outgoingLight+=vec3(.5,1.,.95)*cs*(.10*uSunCol*farShadow(vWPos)+.35*lampLight(vWPos,vec3(0.,1.,0.))+vec3(.02,.12,.13)*uNight);${wetLight}`,
  }), 6);

  // streets are painted over one another, smallest first, so junctions never flicker
  const flat = new Builder(), deck = new Builder(), side = new Builder();
  /** Cuts a big mesh into squares of the city, so only the ones in view are drawn. */
  const squares = (b: Builder, order: (kind: number, cls: number) => number, m: THREE.MeshStandardMaterial) => {
    const cells = new Map<string, { b: Builder; seen: Map<number, number>; order: number }>(), S = 480;
    for (let k = 0; k < b.i.length; k += 3) {
      const v = b.i[k], o = order(b.a[v * 4 + 3], b.b[v * 4 + 1]), key = `${Math.floor(b.p[v * 3] / S)},${Math.floor(b.p[v * 3 + 2] / S)},${o}`; let c = cells.get(key); if (!c) cells.set(key, (c = { b: new Builder(), seen: new Map(), order: o }));
      for (let j = 0; j < 3; j++) { const w = b.i[k + j]; let n = c.seen.get(w); if (n === undefined) { n = c.b.vert(b.p.slice(w * 3, w * 3 + 3), b.n.slice(w * 3, w * 3 + 3), b.a.slice(w * 4, w * 4 + 4), b.b.slice(w * 4, w * 4 + 4)); c.seen.set(w, n); } c.b.i.push(n); }
    }
    const layers = new Map<number, THREE.BufferGeometry[]>(); for (const c of cells.values()) { const l = layers.get(c.order); if (l) l.push(c.b.geometry()); else layers.set(c.order, [c.b.geometry()]); }
    return [...layers].map(([o, l]) => { const mesh = batch(l, m); mesh.renderOrder = o; g.add(mesh); return mesh; });
  };
  const all = roads.map((r) => ({ r, st: stations(r), high: Math.max(...r.y) > 0.05 })).sort((a, b) => b.r.c - a.r.c);
  /** Leaves out the points on straight stretches, where nothing painted on the road changes either. */
  const straight = (st: Station[]) => { const out = [st[0]]; for (let k = 1, from = 0; k < st.length - 1; k++) { const a = st[from], c = st[k + 1], l = c.s - a.s; let ok = l < 60; for (let n = from + 1; ok && n <= k; n++) { const o = st[n], f = (o.s - a.s) / (l || 1), off = (p: keyof Station) => Math.abs(a[p] + (c[p] - a[p]) * f - o[p]); ok = off("x") < 0.02 && off("z") < 0.02 && off("y") < 0.01 && off("nx") < 0.003 && off("nz") < 0.003 && (off("j") < 0.02 || Math.min(a.j, o.j, c.j) > 6); } if (!ok) { out.push(st[k]); from = k; } } if (st.length > 1) out.push(st.at(-1)!); return out; };
  const ribbon = (b: Builder, r: Road, all1: Station[], half: number, kind: number, lift = 0) => {
    const st = straight(all1), N = r.c > 3 ? 8 : 14;
    const info = (o: Station) => [r.oneway ? 1 : 0, r.c, o.j, r.id % 97]; let last = -1;
    if (kind) for (const [o, h] of [[st[0], 1], [st.at(-1)!, 1]] as const) { // round ends close the gaps where roads meet at an angle
      const c = b.vert([o.x, o.y + lift, o.z], UP, [0, o.s, r.w, 1], [1, r.c, 0, 0]); for (let k = 0; k < N; k++) b.vert([o.x + Math.cos((k / N) * Math.PI * 2) * half * h, o.y + lift, o.z + Math.sin((k / N) * Math.PI * 2) * half * h], UP, [Math.cos((k / N) * Math.PI * 2) * half, o.s, r.w, 1], [1, r.c, 0, 0]);
      for (let k = 0; k < N; k++) b.i.push(c, c + 1 + ((k + 1) % N), c + 1 + k);
    }
    for (const o of st) {
      const v = b.vert([o.x - o.nx * half, o.y + lift, o.z - o.nz * half], UP, [-half, o.s, r.w, kind], info(o)); b.vert([o.x + o.nx * half, o.y + lift, o.z + o.nz * half], UP, [half, o.s, r.w, kind], info(o));
      if (last >= 0) b.i.push(last, last + 1, v, v, last + 1, v + 1);
      last = v;
    }
  };
  for (const { r, st, high } of all) if (!high) ribbon(flat, r, st, r.w / 2 + (r.c === 5 ? 0.5 : r.c === 4 ? 1.8 : 3), 0);
  for (const { r, st, high } of all) if (!high) ribbon(flat, r, st, r.w / 2, 1);
  const road = (extra: object, key: string) => lit(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...extra }), { key, uniforms: tex, vars: VARS + MIRROR, ...VERT, color: ROAD_COLOR, rough: "roughnessFactor=rgh;", normal: flatNormal, light: wetLight });
  const turned: number[] = []; for (let k = flat.i.length - 3; k >= 0; k -= 3) turned.push(flat.i[k], flat.i[k + 1], flat.i[k + 2]); flat.i = turned;
  const street = road(under(3), "street"); squares(flat, (kind, cls) => (kind ? 5 + cls * 0.05 : 5.5), street); // widest streets first, pavements last

  // flyovers: a deck, walls along both edges and pillars underneath
  const wall = (a: Station, b: Station, r: Road, e: number, lo: (o: Station) => number, hi: (o: Station) => number, off: number) => {
    const h = r.w / 2 + off, n = [a.nx * e, 0, a.nz * e], p = (o: Station, y: number) => [o.x + o.nx * h * e, y, o.z + o.nz * h * e];
    const v = side.vert(p(a, lo(a)), n, [a.s, lo(a), 0, 0], [0, 0, 0, 0]); side.vert(p(a, hi(a)), n, [a.s, hi(a), 0, 0], [0, 0, 0, 0]); side.vert(p(b, lo(b)), n, [b.s, lo(b), 0, 0], [0, 0, 0, 0]); side.vert(p(b, hi(b)), n, [b.s, hi(b), 0, 0], [0, 0, 0, 0]);
    side.i.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
  };
  const open = (o: Station, r: Road, e: number) => near(o.x + o.nx * (r.w / 2 + 0.3) * e, o.z + o.nz * (r.w / 2 + 0.3) * e).some((q) => q.r !== r && Math.abs(q.y - o.y) < 1.7 && q.dist < q.r.w / 2);
  for (const { r, st, high } of all) {
    if (!high) continue;
    ribbon(deck, r, st, r.w / 2, 1, 0.03 + (r.id % 5) * 0.006);
    let since = 0;
    for (let k = 1; k < st.length; k++) {
      const a = st[k - 1], b = st[k];
      for (const e of [-1, 1]) {
        if (a.y > 0.4 && !open(a, r, e) && !open(b, r, e)) { wall(a, b, r, e, (o) => o.y, (o) => o.y + 0.95, 0.02); wall(a, b, r, e, (o) => o.y, (o) => o.y + 0.95, 0.28); }
        wall(a, b, r, e, (o) => (o.y < 3.6 ? 0 : o.y - 1.1), (o) => o.y + 0.02, 0.28);
      }
      if (b.y > 3.4) { // underside
        const h = r.w / 2 + 0.28, D = [0, -1, 0], v = side.p.length / 3;
        for (const o of [a, b]) for (const e of [-1, 1]) side.vert([o.x + o.nx * h * e, o.y - 1.1, o.z + o.nz * h * e], D, [o.s, e * h, 0, 1], [0, 0, 0, 0]);
        side.i.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
      }
      since += b.s - a.s;
      if (since > 24 && b.y > 4 && !near(b.x, b.z).some((q) => q.y < b.y - 2 && q.dist < q.r.w / 2 + 1.2)) {
        since = 0; const v = side.p.length / 3, R = 0.95;
        for (let q = 0; q <= 12; q++) { const c = Math.cos((q / 12) * Math.PI * 2), s = Math.sin((q / 12) * Math.PI * 2); side.vert([b.x + c * R, 0, b.z + s * R], [c, 0, s], [q * 0.5, 0, 0, 0], [0, 0, 0, 0]); side.vert([b.x + c * R, b.y - 1, b.z + s * R], [c, 0, s], [q * 0.5, b.y, 0, 0], [0, 0, 0, 0]); if (q) side.i.push(v + q * 2 - 2, v + q * 2 - 1, v + q * 2, v + q * 2, v + q * 2 - 1, v + q * 2 + 1); }
      }
    }
  }
  const deckM = road({}, "deck"), top = squares(deck, () => 0, deckM);
  const wallC = { value: loadTexture("wall_c", true) }, wallN = { value: loadTexture("wall_n") };
  const conM = lit(new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), {
    key: "concrete", uniforms: { tWaC: wallC, tWaN: wallN }, vars: "varying vec4 vA,vB; uniform sampler2D tWaC,tWaN;", ...VERT,
    color: "vec2 uv=vA.xy*.3; diffuseColor.rgb=texture2D(tWaC,uv).rgb*(.55+.4*fbm(vec2(vA.x*.8,vA.y*.12)));",
  }), con = squares(side, () => 0, conM);
  g.userData = { solid: new Set([...top, ...con]), con: new Set(con), small: g.children.filter((o) => o.renderOrder >= 5.19 && o.renderOrder <= 5.5) };
  return g;
}
export const buildGround = ground;
export { U };
