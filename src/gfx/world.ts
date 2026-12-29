import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { at, HALF_WIDTH, LENGTH, nearest, PADS, SAMPLES, STEP, TUBE_RADIUS } from "../../shared/track.ts";
import { NOISE, SHARED } from "./glsl.ts";
import { patch, shared } from "./patch.ts";
import { bakeSurface } from "./textures.ts";

const LAMP_COUNT = Math.round(LENGTH / 32);
export const LAMP_GAP = LENGTH / LAMP_COUNT;
const PALETTE = [[0.08, 0.85, 1], [1, 0.12, 0.45], [1, 0.55, 0.12], [0.45, 0.28, 1]].map((c) => new THREE.Color(...(c as [number, number, number])));
const RUN = 6; // lamps in a row that share a colour
export const lampColor = (i: number) => PALETTE[Math.floor((((i % LAMP_COUNT) + LAMP_COUNT) % LAMP_COUNT) / RUN) % 4];
export const lampPos = (i: number, out: THREE.Vector3) => { const p = at(i * LAMP_GAP, i % 2 ? 6 : -6); return out.set(p.x, p.y + 6.5, p.z); };

// seeded, so every player sees the same coast
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

const coast = (x: number) => -8 + Math.sin(x * 0.021) * 3.5 + Math.sin(x * 0.053 + 1) * 2;
const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const hills = (x: number, z: number) => 0.5 + 0.25 * Math.sin(x * 0.017 + 1.3) * Math.cos(z * 0.021) + 0.16 * Math.sin(x * 0.041 + z * 0.033) + 0.09 * Math.sin(z * 0.087 - x * 0.071);
function ground(x: number, z: number) {
  const inland = coast(x) - z;
  let h = inland > 0 ? Math.min(2.6, inland * 0.22) + smooth(25, 420, inland) * hills(x, z) * 62 : Math.max(-17, inland * 0.24) + hills(x * 3, z * 3) * 1.6 * smooth(10, 50, -inland);
  const n = nearest(x, z), k = 1 - smooth(12, 40, n.dist);
  h += (n.y - (SAMPLES[n.i].tunnel ? 0.9 : 0.35) - h) * k;
  return h;
}

type Profile = [lat: number, y: number][];
/** Sweeps a cross-section along the road between two samples. */
function sweep(profile: Profile, from = 0, count = SAMPLES.length, color?: (s: number) => THREE.Color, metres = 4) {
  const pos: number[] = [], uv: number[] = [], road: number[] = [], col: number[] = [], idx: number[] = [], P = profile.length;
  const vScale = Math.round(LENGTH / metres) / LENGTH;
  for (let k = 0; k <= count; k++) {
    const s = (from + k) * STEP, c = color?.(s);
    let along = 0;
    profile.forEach(([lat, y], j) => {
      const p = at(s, lat);
      if (j) along += Math.hypot(lat - profile[j - 1][0], y - profile[j - 1][1]);
      pos.push(p.x, p.y + y, p.z); uv.push(along / metres, s * vScale); road.push(lat, s);
      if (c) col.push(c.r, c.g, c.b);
    });
    if (k < count) for (let j = 0; j < P - 1; j++) { const a = k * P + j, b = a + 1, d = a + P, e = d + 1; idx.push(a, b, d, b, e, d); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("aRoad", new THREE.Float32BufferAttribute(road, 2));
  if (col.length) g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function instanced(g: THREE.BufferGeometry, m: THREE.Material, list: THREE.Matrix4[], shadow = true, colors?: THREE.Color[]) {
  const mesh = new THREE.InstancedMesh(g, m, list.length);
  list.forEach((x, i) => { mesh.setMatrixAt(i, x); if (colors) mesh.setColorAt(i, colors[i]); });
  mesh.castShadow = mesh.receiveShadow = shadow;
  mesh.computeBoundingSphere();
  return mesh;
}
const place = (x: number, y: number, z: number, ry = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz));

export const SKY = /* glsl */ `
vec3 sky(vec3 d,float t){
  float up=max(d.y,0.); vec3 c=mix(vec3(.05,.115,.19),vec3(.006,.013,.04),pow(up,.45));
  c+=vec3(.30,.07,.16)*exp(-up*9.)*(.35+.65*smoothstep(.3,-1.,d.z))*.42;
  float m=dot(d,uMoonDir); c+=vec3(.5,.65,.9)*(pow(max(m,0.),350.)*.5+pow(max(m,0.),14.)*.10);
  float disc=smoothstep(.99925,.9994,m); vec2 q=d.xz/(d.y+.22);
  float cl=smoothstep(.48,.85,fbm(q*1.7+t*.006))*smoothstep(.0,.2,d.y);
  vec3 sc=floor(d*190.); float st=step(.9972,hash31(sc+3.))*hash31(sc+9.)*smoothstep(.02,.3,d.y);
  c+=st*vec3(.8,.9,1.)*(1.-cl); c+=disc*vec3(2.6,2.8,3.)*(.75+.25*vnoise(d.xy*70.))*(1.-cl*.7);
  return mix(c,vec3(.045,.065,.11)+vec3(.35,.45,.6)*pow(max(m,0.),6.)*.35,cl*.7);
}`;

export function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { uTime: shared.uTime, uMoonDir: shared.uMoonDir },
    vertexShader: "varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: `uniform float uTime; uniform vec3 uMoonDir; varying vec3 vD; ${NOISE}${SKY} void main(){ gl_FragColor=vec4(sky(normalize(vD),uTime),1.); }`,
  });
}

export function buildWorld(reflect: Record<string, THREE.IUniform>) {
  const group = new THREE.Group();
  const asphalt = bakeSurface(512, 3, { cell: 24, octaves: 4, bump: 5, rough: [0.5, 0.95], grit: 0.3 });
  const rough = bakeSurface(512, 11, { cell: 6, octaves: 6, bump: 9, rough: [0.65, 1] });
  const surface = (t: typeof rough, scale = 1) => ({ normalMap: t.normalMap, roughnessMap: t.orm, aoMap: t.orm, normalScale: new THREE.Vector2(scale, scale) });

  // ---------- road: wet asphalt with puddles that mirror the scene ----------
  const road = new THREE.Mesh(sweep([[-HALF_WIDTH - 0.8, 0], [0, 0], [HALF_WIDTH + 0.8, 0]]), patch(new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 1, envMapIntensity: 0.25, ...surface(asphalt, 0.9) }), {
    vertVars: "attribute vec2 aRoad; varying vec2 vRoad;", vertex: "vRoad=aRoad;",
    uniforms: { ...reflect },
    vars: `varying vec2 vRoad; uniform sampler2D tRoad; uniform mat4 uRoadM; uniform vec3 uRoadP,uRoadN; float wet;
      vec3 pal(float i){ float k=mod(floor(mod(i,${LAMP_COUNT}.)/${RUN}.),4.); return k<.5?vec3(.08,.85,1.):k<1.5?vec3(1.,.12,.45):k<2.5?vec3(1.,.55,.12):vec3(.45,.28,1.); }`,
    color: `{ float lat=vRoad.x,s=vRoad.y,al=abs(lat);
      wet=smoothstep(.50-.17*uRain,.62-.12*uRain,fbm(vWPos.xz*.085))*smoothstep(8.6,6.5,al); if(vWPos.y<0.) wet*=smoothstep(-3.,0.,vWPos.y)*.8+.2;
      diffuseColor.rgb*=.55+.8*fbm(vWPos.xz*.6); diffuseColor.rgb*=1.-.22*smoothstep(1.4,.2,abs(al-3.1));
      float wear=.45+.55*smoothstep(.25,.6,vnoise(vWPos.xz*3.));
      float line=smoothstep(.09,.06,abs(al-7.35))+smoothstep(.08,.05,al)*step(fract(s/9.),.42);
      float ls=min(s,${LENGTH.toFixed(3)}-s); if(ls<1.6&&al<7.6) line=max(line,mod(floor(lat/.8)+floor((s+99.)/.8),2.));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.66,.68),clamp(line,0.,1.)*wear); diffuseColor.rgb*=1.-.45*wet; }`,
    rough: "roughnessFactor=mix(roughnessFactor,.05,wet);",
    normal: `{ vec2 rp=vWPos.xz*2.4; float e=.12,n0=vnoise(rp+uTime*.7);
      vec3 rip=normalize(vec3((n0-vnoise(rp+vec2(e,0.)+uTime*.7))*.10,1.,(n0-vnoise(rp+vec2(0.,e)+uTime*.7))*.10));
      if(uRain>0.&&vWPos.y>0.){ // rings where drops land
        vec2 g=vWPos.xz*2.2,c=floor(g); float h=hash21(c),t=fract(uTime*(1.+h*.6)+h*9.); vec2 d=fract(g)-.5-(vec2(hash21(c+floor(uTime*(1.+h*.6)+h*9.)),h)-.5)*.5; float r=length(d)+1e-3,w=r-t*.42;
        rip.xz+=d/r*sin(w*60.)*smoothstep(.09,0.,abs(w))*(1.-t)*.35*uRain; rip=normalize(rip); }
      normal=normalize(mix(normal,normalize((viewMatrix*vec4(rip,0.)).xyz),wet)); }`,
    light: `{ outgoingLight=min(outgoingLight-reflectedLight.indirectSpecular*.92,vec3(1.1)); // the planar mirror below replaces the generic surroundings
      float s=vRoad.y,i0=floor(s/${LAMP_GAP.toFixed(4)});
      for(float k=-1.;k<3.;k++){ float i=i0+k,ds=s-i*${LAMP_GAP.toFixed(4)},dl=vRoad.x-(mod(i,2.)<.5?-6.:6.);
        float q=dl*dl+ds*ds+42.; outgoingLight+=diffuseColor.rgb*pal(i)*(6.5/sqrt(q))*85./q; }
      // (7) planar reflection, blurred by roughness and bent by the surface normal
      float off=dot(vWPos-uRoadP,uRoadN); vec4 rc=uRoadM*vec4(vWPos-uRoadN*off,1.);
      vec2 ruv=rc.xy/rc.w+(wN.xz-uRoadN.xz)*mix(.05,.12,wet);
      float f=pow(1.-saturate(dot(uRoadN,wV)),5.), a=mix(.16+.55*f,.28+.72*f,wet)*smoothstep(5.,.5,abs(off))*step(0.,rc.w);
      outgoingLight+=max(textureLod(tRoad,ruv,mix(3.6,.6,wet)).rgb,0.)*a*mix(.6,1.,wet); }`,
  }));
  road.receiveShadow = true;
  group.add(road);

  // ---------- barriers with a light strip ----------
  const concrete = patch(new THREE.MeshStandardMaterial({ color: 0x59636e, side: THREE.DoubleSide, envMapIntensity: 0.5, ...surface(rough) }));
  const stripColor = (s: number) => { const f = s / LAMP_GAP, i = Math.floor(f); return lampColor(i).clone().lerp(lampColor(i + 1), f - i).multiplyScalar(2.1); };
  const strip = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  for (const d of [1, -1]) {
    const e = (HALF_WIDTH + 0.4) * d;
    const wall = new THREE.Mesh(sweep([[e + 0.3 * d, -1.5], [e + 0.24 * d, 0.95], [e + 0.06 * d, 0.95], [e, 0.5], [e - 0.12 * d, 0]], 0, SAMPLES.length, undefined, 2), concrete);
    wall.castShadow = wall.receiveShadow = true;
    group.add(wall, new THREE.Mesh(sweep([[e - 0.0 * d, 0.7], [e + 0.02 * d, 0.8]], 0, SAMPLES.length, stripColor), strip));
  }

  // ---------- land and sea bed ----------
  const X0 = -720, Z0 = -660, W = 1580, D = 1180, S = 5, nx = W / S, nz = D / S;
  const tg = new THREE.PlaneGeometry(W, D, nx, nz).rotateX(-Math.PI / 2).translate(X0 + W / 2, 0, Z0 + D / 2);
  const tp = tg.attributes.position as THREE.BufferAttribute, tuv = tg.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) { const x = tp.getX(i), z = tp.getZ(i); tp.setY(i, ground(x, z)); tuv.setXY(i, x / 9, z / 9); }
  tg.computeVertexNormals();
  const land = new THREE.Mesh(tg, patch(new THREE.MeshStandardMaterial({ color: 0xffffff, envMapIntensity: 0.4, ...surface(rough, 1.2) }), {
    color: `{ float n=fbm(vWPos.xz*.11),y=vWPos.y; vec3 sand=vec3(.34,.29,.22),grass=mix(vec3(.035,.085,.05),vec3(.09,.13,.06),n),rock=vec3(.13,.14,.16);
      vec3 c=mix(sand,grass,smoothstep(1.7,3.2,y+n*1.5)); c=mix(c,rock,smoothstep(16.,34.,y+n*8.));
      c=mix(c,mix(vec3(.14,.17,.16),vec3(.05,.09,.09),smoothstep(.4,.7,n)),smoothstep(-.5,-5.,y)); diffuseColor.rgb=c*(.7+.6*vnoise(vWPos.xz*1.7)); }`,
    rough: "roughnessFactor=mix(roughnessFactor,.35,smoothstep(1.1,.2,vWPos.y)*step(0.,vWPos.y));",
  }));
  land.receiveShadow = true;
  group.add(land);

  // ---------- lamps on land, light rings in the tunnel ----------
  const poles: THREE.Matrix4[] = [], heads: THREE.Matrix4[] = [], headCol: THREE.Color[] = [], rings: THREE.Matrix4[] = [], ringCol: THREE.Color[] = [], ribs: THREE.Matrix4[] = [];
  for (let i = 0; i < LAMP_COUNT; i++) {
    const p = at(i * LAMP_GAP), h = Math.atan2(p.tx, p.tz), side = i % 2 ? 1 : -1;
    const inTube = (d: number) => SAMPLES[at((i + d) * LAMP_GAP).i].tunnel;
    if (inTube(0)) { rings.push(place(p.x, p.y, p.z, h)); ringCol.push(lampColor(i).clone().multiplyScalar(3.4)); }
    else {
      const q = at(i * LAMP_GAP, side * 9.3);
      const m = place(q.x, q.y, q.z, h + (side > 0 ? 0 : Math.PI));
      poles.push(m); heads.push(m); headCol.push(lampColor(i).clone().multiplyScalar(6));
    }
    for (const d of [0.25, 0.5, 0.75]) if (inTube(d)) { const r = at((i + d) * LAMP_GAP); ribs.push(place(r.x, r.y, r.z, Math.atan2(r.tx, r.tz))); }
  }
  const metal = patch(new THREE.MeshStandardMaterial({ color: 0x39424d, metalness: 0.8, roughness: 0.42 }));
  // local +x points to the driver's left, so the arm reaches back over the road
  const pole = mergeGeometries([new THREE.CylinderGeometry(0.08, 0.13, 7.2, 8).translate(0, 3.4, 0), new THREE.BoxGeometry(3.4, 0.1, 0.12).translate(1.6, 6.95, 0)])!;
  group.add(instanced(pole, metal, poles), instanced(new THREE.BoxGeometry(1.7, 0.09, 0.26).translate(2.5, 6.84, 0), new THREE.MeshBasicMaterial(), heads, false, headCol));
  group.add(instanced(new THREE.TorusGeometry(TUBE_RADIUS - 0.35, 0.1, 6, 48, Math.PI), new THREE.MeshBasicMaterial(), rings, false, ringCol));
  group.add(instanced(new THREE.TorusGeometry(TUBE_RADIUS, 0.2, 6, 36, Math.PI), metal, ribs), instanced(new THREE.TorusGeometry(TUBE_RADIUS, 0.32, 6, 36, Math.PI), metal, rings));

  // ---------- glass tunnel ----------
  const first = SAMPLES.findIndex((s) => s.tunnel), count = SAMPLES.filter((s) => s.tunnel).length - 1;
  const arc: Profile = Array.from({ length: 25 }, (_, i) => [Math.cos((i / 24) * Math.PI) * TUBE_RADIUS, Math.sin((i / 24) * Math.PI) * TUBE_RADIUS]);
  const glass = new THREE.Mesh(sweep(arc, first, count), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...shared },
    vertexShader: "varying vec3 vWPos,vN; void main(){ vWPos=position; vN=normal; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }",
    fragmentShader: `${SHARED} varying vec3 vN; void main(){ vec3 N=normalize(vN),V=normalize(cameraPosition-vWPos); if(dot(N,V)<0.)N=-N;
      float f=pow(1.-dot(N,V),4.); vec3 c=vec3(.10,.34,.42)*f+lampLight(vWPos,N)*(.02+.10*f);
      if(vWPos.y<0.) c+=vec3(.1,.45,.5)*caustic(vWPos.xz/15.,uTime*.6)*.16;
      gl_FragColor=vec4(c,.05+.32*f); }`,
  }));
  glass.renderOrder = 5;
  group.add(glass);
  const floor = new THREE.Mesh(sweep([[HALF_WIDTH + 0.6, 0.05], [TUBE_RADIUS, 0.05]], first, count), concrete), floor2 = new THREE.Mesh(sweep([[-TUBE_RADIUS, 0.05], [-HALF_WIDTH - 0.6, 0.05]], first, count), concrete);
  group.add(floor, floor2);

  // ---------- city ----------
  const blocks: THREE.Matrix4[] = [];
  for (let t = 0; t < 2600 && blocks.length < 210; t++) {
    const x = -460 + rnd() * 1000, z = -400 + rnd() * 380;
    if (coast(x) - z < 26) continue;
    const w = 9 + rnd() * 13, d = 9 + rnd() * 13, n = nearest(x, z);
    if (n.dist < 14 + Math.max(w, d) * 0.72) continue;
    const tall = 10 + rnd() ** 2.5 * 62 * smooth(30, 120, coast(x) - z);
    blocks.push(place(x, ground(x, z) - 6, z, Math.atan2(n.tx, n.tz), w, tall + 6, d));
  }
  group.add(instanced(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), patch(new THREE.MeshStandardMaterial({ color: 0x10151d, roughness: 0.5, metalness: 0.2 }), {
    vertVars: "varying vec3 vL,vS,vNo; varying float vId;",
    vertex: "vS=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz)); vL=position*vS; vNo=normal; vId=fract(instanceMatrix[3].x*.137+instanceMatrix[3].z*.071);",
    vars: "varying vec3 vL,vS,vNo; varying float vId;",
    light: `outgoingLight+=diffuseColor.rgb*lampLight(vWPos,wN);
      if(abs(vNo.y)<.5){ vec2 q=vec2(abs(vNo.x)>.5?vL.z:vL.x,vL.y)/vec2(1.9,3.1),c=floor(q),g=fract(q); float r=hash21(c+floor(vId*400.)),fw=max(fwidth(q.x),fwidth(q.y));
        float win=smoothstep(.14,.14+fw,g.x)*smoothstep(.88,.88-fw,g.x)*smoothstep(.25,.25+fw,g.y)*smoothstep(.8,.8-fw,g.y);
        win=mix(win,.35,smoothstep(.4,1.2,fw)); vec3 wc=mix(vec3(1.,.62,.28),vec3(.45,.8,1.),step(.68,hash21(c+7.)));
        outgoingLight+=wc*win*step(.66,r)*(.25+1.1*hash21(c+3.));
        float neon=smoothstep(.22,.1,abs(vL.y-vS.y+.5)); vec3 nc=vId<.33?vec3(.1,.9,1.):vId<.66?vec3(1.,.15,.5):vec3(1.,.55,.15); outgoingLight+=nc*neon*2.6*step(.45,fract(vId*17.)); }`,
  }), blocks));

  // ---------- palms: (6) leaves glow when light comes from behind them ----------
  const leaf = (() => {
    const parts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 11; k++) {
      const g = new THREE.PlaneGeometry(0.95, 3.6, 2, 7).rotateX(-Math.PI / 2).translate(0, 0, 1.8), p = g.attributes.position;
      const lift = k % 2 ? 0.5 : 1.05;
      for (let i = 0; i < p.count; i++) {
        const t = p.getZ(i) / 3.6, w = Math.sin(Math.min(1, t * 1.05 + 0.08) * Math.PI) ** 0.6;
        p.setX(i, p.getX(i) * w); p.setY(i, lift * t * 1.7 - 3.1 * t * t - Math.abs(p.getX(i)) * 0.55); p.setZ(i, p.getZ(i) * (1 - 0.22 * t));
      }
      g.rotateY((k / 11) * Math.PI * 2 + (k % 3) * 0.12); parts.push(g);
    }
    const g = mergeGeometries(parts)!; g.computeVertexNormals(); return g.translate(0, 6.6, 0);
  })();
  const trunk = new THREE.CylinderGeometry(0.13, 0.24, 6.8, 8, 6).translate(0, 3.3, 0);
  const palms: THREE.Matrix4[] = [];
  for (let t = 0; t < 4000 && palms.length < 190; t++) {
    const s = rnd() * LENGTH, side = rnd() < 0.5 ? 1 : -1, p = at(s, side * (12.5 + rnd() * 17));
    if (SAMPLES[p.i].tunnel || nearest(p.x, p.z).dist < 12) continue;
    const y = ground(p.x, p.z);
    if (y < 1) continue;
    palms.push(place(p.x, y - 0.2, p.z, rnd() * 6.28, 0.85 + rnd() * 0.55));
  }
  const sway = "{ float bend=max(0.,transformed.y-1.)*.022; transformed.x+=sin(uTime*1.1+instanceMatrix[3].x)*bend; transformed.z+=cos(uTime*.9+instanceMatrix[3].z)*bend; }";
  group.add(instanced(trunk, patch(new THREE.MeshStandardMaterial({ color: 0x4d3b2b, ...surface(rough, 1.4) }), { vertex: sway }), palms));
  group.add(instanced(leaf, patch(new THREE.MeshStandardMaterial({ color: 0x1f5b31, side: THREE.DoubleSide, roughness: 0.55 }), {
    vertVars: "varying vec2 vLeaf;", vertex: "vLeaf=uv;" + sway, vars: "varying vec2 vLeaf;",
    color: "{ float rib=abs(fract(vLeaf.y*20.+abs(vLeaf.x-.5)*7.)-.5); if(rib>.40&&abs(vLeaf.x-.5)>.07) discard; diffuseColor.rgb*=.7+.6*vLeaf.y; }",
    light: `float thin=.35+.65*smoothstep(0.,.5,abs(vLeaf.x-.5)); vec3 through=vec3(.75,1.25,.35);
      outgoingLight+=diffuseColor.rgb*lampLight(vWPos,wN);
      float back=pow(saturate(dot(wV,-normalize(uMoonDir+wN*.35))),3.)+.35*saturate(dot(-wN,uMoonDir));
      outgoingLight+=diffuseColor.rgb*through*uMoonCol*back*thin*2.6;
      for(int i=0;i<6;i++){ vec3 l=uLampP[i]-vWPos; float q=dot(l,l); l/=sqrt(q); outgoingLight+=(diffuseColor.rgb+.02)*through*uLampC[i]*(pow(saturate(dot(wV,-normalize(l+wN*.3))),2.)+.4*saturate(dot(-wN,l)))*thin*60./(q+14.); }`,
  }), palms));

  // ---------- rocks ----------
  const rock = (() => { const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(0.8 + 0.22 * Math.sin(v.x * 4 + 1) * Math.cos(v.y * 5) + 0.14 * Math.sin(v.z * 7 + v.x * 3)); p.setXYZ(i, v.x, v.y * 0.7, v.z); }
    g.computeVertexNormals(); return g; })();
  const rocks: THREE.Matrix4[] = [];
  for (let t = 0; t < 3000 && rocks.length < 230; t++) {
    const x = -420 + rnd() * 980, z = coast(x) - 6 + rnd() ** 1.6 * 190, k = 0.6 + rnd() ** 2 * 3.4;
    if (nearest(x, z).dist < 13 + k) continue;
    rocks.push(place(x, ground(x, z) + k * 0.1, z, rnd() * 6.28, k, k * (0.6 + rnd() * 0.7), k));
  }
  group.add(instanced(rock, patch(new THREE.MeshStandardMaterial({ color: 0x3a4148, ...surface(rough, 1.5) })), rocks));

  // ---------- jellyfish around the tunnel, also lit from within ----------
  const bell = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const arms = [0, 1, 2, 3, 4, 5].map((k) => { const g = new THREE.PlaneGeometry(0.12, 3.4, 1, 10).translate(0, -1.7, 0); g.rotateY(k); return g.translate(Math.cos(k * 1.05) * 0.5, 0.1, Math.sin(k * 1.05) * 0.5); });
  const jelly: THREE.Matrix4[] = [];
  while (jelly.length < 80) {
    const p = at((first + 25 + rnd() * (count - 50)) * STEP, (rnd() < 0.5 ? 1 : -1) * (14 + rnd() ** 1.7 * 16)), y = p.y + 2 + rnd() * 7;
    if (nearest(p.x, p.z).dist > 13.5 && y < -2.5) jelly.push(place(p.x, y, p.z, rnd() * 6, 0.6 + rnd() * 1.1));
  }
  const jm = instanced(mergeGeometries([bell, ...arms])!, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: { ...shared },
    vertexShader: `uniform float uTime; varying vec3 vWPos,vN; varying float vK,vH; void main(){ vK=fract(instanceMatrix[3].x*.31); vec3 p=position; vH=p.y; float t=uTime*(1.1+vK)+vK*20.;
      p.xz*=1.+.13*sin(t)*step(-.3,p.y); p.x+=sin(t+p.y*1.6)*.16*max(0.,-p.y); p.z+=cos(t*.8+p.y*1.4)*.14*max(0.,-p.y);
      vec4 w=instanceMatrix*vec4(p,1.); w.y+=sin(t*.35)*.9; vWPos=w.xyz; vN=normalize(mat3(instanceMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `${SHARED} varying vec3 vN; varying float vK,vH; void main(){ vec3 N=normalize(vN),V=normalize(cameraPosition-vWPos); if(dot(N,V)<0.)N=-N;
      float edge=pow(1.-dot(N,V),2.), thick=.25+.75*edge, back=pow(max(0.,dot(V,-normalize(uMoonDir+N*.4))),2.);
      vec3 tint=mix(vec3(.25,.75,1.),vec3(1.,.35,.75),step(.5,vK)); float core=vH>-.2?1.:.5;
      gl_FragColor=vec4((tint*(thick*.85+.18+back*1.6)+lampLight(vWPos,N)*tint*.2)*core,(.12+.6*edge)*core); }`,
  }), jelly, false);
  jm.renderOrder = 3; group.add(jm);

  // ---------- corner arrows and the start gantry ----------
  const canvas = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d")!); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const arrow = canvas(128, 128, (g) => { g.fillStyle = "#0a0d12"; g.fillRect(0, 0, 128, 128); g.strokeStyle = "#ffb43a"; g.lineWidth = 24; g.beginPath(); g.moveTo(42, 18); g.lineTo(88, 64); g.lineTo(42, 110); g.stroke(); });
  const signs: { l: THREE.Matrix4[]; r: THREE.Matrix4[] } = { l: [], r: [] };
  for (let s = 0; s < LENGTH; s += 13) {
    const p = at(s); if (Math.abs(p.curv) < 0.011 || SAMPLES[p.i].tunnel) continue;
    const right = p.curv > 0, q = at(s, right ? -9.7 : 9.7);
    signs[right ? "r" : "l"].push(place(q.x, q.y + 1.9, q.z, Math.atan2(-p.tx, -p.tz) + (right ? 0.45 : -0.45), 1.7));
  }
  const signMat = new THREE.MeshBasicMaterial({ map: arrow, color: new THREE.Color(2.2, 2.2, 2.2), side: THREE.DoubleSide });
  const flip = new THREE.PlaneGeometry(1, 1); (flip.attributes.uv as THREE.BufferAttribute).array.forEach((v, i, a) => { if (i % 2 === 0) a[i] = 1 - v; });
  if (signs.r.length) group.add(instanced(new THREE.PlaneGeometry(1, 1), signMat, signs.r, false));
  if (signs.l.length) group.add(instanced(flip, signMat, signs.l, false));

  const padArt = canvas(128, 256, (g) => { g.clearRect(0, 0, 128, 256); g.strokeStyle = "#fff"; g.lineWidth = 20; for (const y of [24, 88, 152, 216]) { g.beginPath(); g.moveTo(14, y + 34); g.lineTo(64, y - 8); g.lineTo(114, y + 34); g.stroke(); } });
  padArt.wrapT = THREE.RepeatWrapping;
  const pads = instanced(new THREE.PlaneGeometry(3.8, 7).rotateX(-Math.PI / 2).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map: padArt, color: new THREE.Color(0.5, 3.2, 1.3), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    PADS.map(({ s, lat }) => { const p = at(s, lat); return new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y + 0.05, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.atan(p.ty), Math.atan2(p.tx, p.tz), 0, "YXZ")), new THREE.Vector3(1, 1, 1)); }), false);
  pads.renderOrder = 2; pads.onBeforeRender = () => { padArt.offset.y = -((shared.uTime.value * 1.6) % 1); };
  group.add(pads);

  const p0 = at(0), gate = new THREE.Group();
  gate.position.set(p0.x, p0.y, p0.z); gate.rotation.y = Math.atan2(p0.tx, p0.tz);
  const frame = new THREE.Mesh(mergeGeometries([new THREE.BoxGeometry(0.6, 9, 0.6).translate(9.6, 4.5, 0), new THREE.BoxGeometry(0.6, 9, 0.6).translate(-9.6, 4.5, 0), new THREE.BoxGeometry(19.8, 1.9, 0.5).translate(0, 8.3, 0)])!, metal);
  frame.castShadow = true;
  const sign = canvas(1024, 96, (g) => { g.fillStyle = "#05090f"; g.fillRect(0, 0, 1024, 96); g.fillStyle = "#fff"; g.font = "800 82px 'Saira Condensed', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("START / FINISH", 512, 52); });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(17, 1.6), new THREE.MeshBasicMaterial({ map: sign, color: new THREE.Color(0.5, 2.4, 2.4) }));
  board.position.set(0, 8.3, -0.27); board.rotation.y = Math.PI;
  const bars = new THREE.Mesh(mergeGeometries([9.25, -9.25].map((x) => new THREE.BoxGeometry(0.08, 7.2, 0.12).translate(x, 3.6, -0.3)))!, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 3.4, 3.8) }));
  gate.add(frame, board, bars); group.add(gate);

  // ---------- map of the sea: where the tunnel cuts through it, and how deep it is ----------
  const M = 1024, data = new Uint8Array(M * M * 4);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const gx = (i / M) * nx, gz = (j / M) * nz, a = Math.min(nx - 1, Math.floor(gx)), b = Math.min(nz - 1, Math.floor(gz)), f = gx - a, g = gz - b;
    const y = (u: number, v: number) => tp.getY((b + v) * (nx + 1) + a + u);
    const h = (y(0, 0) * (1 - f) + y(1, 0) * f) * (1 - g) + (y(0, 1) * (1 - f) + y(1, 1) * f) * g;
    data[(j * M + i) * 4 + 1] = Math.max(0, Math.min(255, (h + 20) * 6.375));
  }
  for (let k = first; k <= first + count; k++) {
    const s = SAMPLES[k]; if (s.y + TUBE_RADIUS < -0.3) continue;
    const r = TUBE_RADIUS + 2;
    for (let j = Math.floor(((s.z - r - Z0) / D) * M); j < ((s.z + r - Z0) / D) * M; j++) for (let i = Math.floor(((s.x - r - X0) / W) * M); i < ((s.x + r - X0) / W) * M; i++) {
      const n = nearest(X0 + ((i + 0.5) / M) * W, Z0 + ((j + 0.5) / M) * D, k, 6);
      const half = Math.sqrt(Math.max(0, TUBE_RADIUS ** 2 - Math.max(0, -n.y) ** 2)); // tube width where it meets the surface
      if (n.i >= first && n.i <= first + count) data[(j * M + i) * 4] = Math.max(0, Math.min(255, 128 + (half - Math.abs(n.lat)) * 80));
    }
  }
  const seaMap = new THREE.DataTexture(data, M, M); seaMap.magFilter = seaMap.minFilter = THREE.LinearFilter; seaMap.needsUpdate = true;

  const sea = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, uniforms: { ...shared, ...reflect, uMap: { value: seaMap }, uBox: { value: new THREE.Vector4(X0, Z0, W, D) } },
    vertexShader: "varying vec3 vWPos; void main(){ vWPos=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vWPos,1.); }",
    fragmentShader: `${SHARED}${SKY} uniform sampler2D uMap,tSea; uniform mat4 uSeaM; uniform vec4 uBox;
      float wave(vec2 p){ return vnoise(p*.16+uTime*.22)*1.6+vnoise(p*.41-uTime*.35)*.7+vnoise(p*1.3+uTime*.6)*.2; }
      void main(){ vec2 m=(vWPos.xz-uBox.xy)/uBox.zw; vec4 mp=all(greaterThan(m,vec2(0.)))&&all(lessThan(m,vec2(1.)))?texture2D(uMap,m):vec4(0.,.02,0.,0.);
        if(mp.r>.5) discard;
        vec3 toC=cameraPosition-vWPos; float dist=length(toC); vec3 V=toC/dist; float e=.35,fade=1./(1.+dist*.012),w0=wave(vWPos.xz);
        vec3 N=normalize(vec3((w0-wave(vWPos.xz+vec2(e,0.)))*fade*.55,1.,(w0-wave(vWPos.xz+vec2(0.,e)))*fade*.55));
        if(cameraPosition.y<0.){ // seen from inside the tunnel
          float c=caustic(vWPos.xz/22.,uTime*.5); gl_FragColor=vec4(vec3(.03,.16,.21)+vec3(.25,.75,.8)*c*.8+vec3(.4,.6,.7)*pow(max(0.,dot(-V,uMoonDir)),10.)*1.2,1.); return; }
        float depth=max(0.,20.-mp.g*40.); float f=.03+.97*pow(1.-max(0.,dot(N,V)),5.);
        vec4 rc=uSeaM*vec4(vWPos,1.); vec3 refl=rc.w>0.?max(textureLod(tSea,rc.xy/rc.w+N.xz*.16,1.).rgb,0.):sky(reflect(-V,N),uTime);
        vec3 deep=mix(vec3(.035,.15,.16),vec3(.004,.028,.05),smoothstep(0.,7.,depth)); vec3 H=normalize(V+uMoonDir);
        vec3 c=mix(deep,refl,f)+uMoonCol*pow(max(0.,dot(N,H)),420.)*5.; c+=lampLight(vWPos,N)*.035;
        float foam=smoothstep(.75,.0,depth+vnoise(vWPos.xz*.9+uTime*.3)*.5-.15-.12*sin(uTime*.9+vWPos.x*.12)); c=mix(c,vec3(.32,.40,.45),foam*.75*vnoise(vWPos.xz*4.));
        gl_FragColor=vec4(c,mix(.35,1.,max(smoothstep(0.,2.8,depth),f))); }`,
  }));
  sea.renderOrder = 1;
  group.add(sea);

  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), skyMaterial());
  dome.renderOrder = -1; dome.frustumCulled = false;
  group.add(dome);

  return { group, road, sea, glass, dome, jelly: jm };
}
