// Kuala Lumpur's buildings: real footprints and heights, with fronts drawn in the shader so they stay sharp up close.
import * as THREE from "three";
import { buildings, HALF_X, HALF_Z, repairs } from "../../shared/city.ts";
import { lit } from "./light.ts";
import { Builder, loadTexture } from "./streets.ts";

const TILE = 420;
/** Width of one window bay for each style, in metres. */
const BAY = [3, 3.4, 3.6, 4.2, 3.6, 2.6];

const COLOR = /* glsl */ `
  float style=vB.x,seed=vB.y,top=vB.z,roof=vB.w; vec2 uv=vA.xy,cell=floor(uv),f=fract(uv),aa=fwidth(uv)*.8+.0005; float px=max(aa.x,aa.y), near1=1.-smoothstep(.22,.62,px);
  vec3 glow=vec3(0.),wall; float win=0.,metal=0.,rgh=.88; vec2 tilt=vec2(0.); vec2 wuv=vec2(vA.z,vWPos.y); vec3 con=texture2D(tWaC,wuv*.22).rgb; float grime=fbm(vec2(vA.z*.35,vWPos.y*.05)+seed*40.);
  float h1=hash21(cell+seed*91.),h2=hash21(cell*1.7+seed*37.);
  #define BAND(x,a,b,w) (smoothstep((a)-(w),(a)+(w),x)-smoothstep((b)-(w),(b)+(w),x))
  if(roof>.5){ wall=con*(.45+.5*fbm(vWPos.xz*.15))*mix(vec3(.9),vec3(.75,.62,.52),step(style,3.5)*step(2.5,style)); }
  else {
    float avg; vec3 g=vec3(.05,.065,.08); float ground=step(vWPos.y,3.6);
    if(style<.5){ // glass tower
      float k=fract(seed*7.3); vec3 tint=k<.3?vec3(.55,.75,.95):k<.55?vec3(.55,.85,.78):k<.8?vec3(.8,.84,.88):vec3(.85,.72,.55);
      win=BAND(f.x,.035,.965,aa.x)*BAND(f.y,.05,.97,aa.y); float span=1.-smoothstep(.2-aa.y,.2+aa.y,f.y);
      g=texture2D(tGlass,(cell+f)*vec2(.0625,.1)).rgb*tint*1.5; g=mix(g,g*.45,span*.8); wall=vec3(.32,.34,.36); avg=.88; metal=.82; tilt=(vec2(h1,h2)-.5)*.02; win*=mix(1.,.75,span);
    } else if(style<1.5){ // stone offices
      win=BAND(f.x,.17,.83,aa.x)*BAND(f.y,.27,.86,aa.y); avg=.39; wall=con*mix(vec3(1.15,1.05,.9),vec3(1.0,1.02,1.04),fract(seed*5.))*1.05; wall*=1.-.25*BAND(f.y,.0,.05,aa.y);
      win*=1.-.8*BAND(f.x,.485,.515,aa.x);
    } else if(style<2.5){ // flats with balconies
      float bal=step(.5,fract(cell.x*.5+.25)); float recess=bal*BAND(f.x,.06,.94,aa.x)*BAND(f.y,.32,.92,aa.y); win=mix(BAND(f.x,.25,.75,aa.x)*BAND(f.y,.35,.85,aa.y),recess,bal); avg=.4;
      wall=con*mix(vec3(1.3,1.25,1.15),vec3(1.2,1.1,.95),fract(seed*9.)); wall=mix(wall,wall*vec3(.62,.6,.6),bal*BAND(f.y,.06,.3,aa.y)*BAND(f.x,.06,.94,aa.x)*step(.4,fract(seed*3.)));
      wall*=1.-.35*BAND(f.y,.0,.045,aa.y); if(bal>.5&&h2>.72) g=mix(vec3(.45,.35,.25),vec3(.25,.35,.5),h1)*.5;
      float ac=BAND(f.x,.8,.95,aa.x)*BAND(f.y,.12,.26,aa.y)*(1.-bal); wall=mix(wall,vec3(.62),ac*step(.35,h2));
    } else if(style<3.5){ // shophouses
      float w3=fract(f.x*3.-.0); win=BAND(f.x,.1,.9,aa.x)*BAND(f.y,.24,.82,aa.y)*BAND(w3,.1,.9,aa.x*3.); avg=.36; float c=floor(seed*8.);
      vec3 paint=c<1.?vec3(.86,.78,.55):c<2.?vec3(.62,.76,.72):c<3.?vec3(.85,.62,.52):c<4.?vec3(.86,.85,.8):c<5.?vec3(.62,.7,.82):c<6.?vec3(.8,.72,.62):c<7.?vec3(.74,.8,.62):vec3(.78,.78,.78);
      wall=paint*(.55+con*.9)*.85; g=mix(vec3(.12,.2,.17),vec3(.3,.2,.12),step(.5,fract(seed*13.)))*(.7+.4*step(.5,fract(f.y*14.))); wall*=1.-.3*BAND(f.y,.86,.9,aa.y); wall=mix(wall,vec3(.6),BAND(f.x,.42,.58,aa.x)*BAND(f.y,.04,.18,aa.y)*step(.6,h2));
    } else if(style<4.5){ // plain concrete with window strips
      win=BAND(f.y,.38,.82,aa.y)*BAND(f.x,.03,.97,aa.x); avg=.42; wall=con*mix(vec3(1.1),vec3(.95,.9,.85),fract(seed*4.));
    } else { // Petronas Towers: steel rings between bands of glass
      float ring=BAND(f.y,.0,.42,aa.y); win=(1.-ring)*BAND(f.x,.04,.96,aa.x); avg=.55; wall=vec3(.62,.65,.68)*(.9+.2*BAND(f.y,.16,.3,aa.y)); metal=.75; rgh=.32; g=vec3(.1,.14,.18);
    }
    // street level: shop windows under lit signs
    if(ground>.5&&style<4.5){ float v=vWPos.y/3.6; float sign1=BAND(v,.76,.97,.01+aa.y); win=BAND(f.x,.05,.95,aa.x)*BAND(v,.04,.72,aa.y); avg=.6; g=vec3(.06,.07,.08); float hue=hash21(vec2(cell.x,seed*50.));
      vec3 sc=.5+.5*cos(6.283*(hue+vec3(0.,.33,.67))); float has=step(.35,hash21(vec2(cell.x+9.,seed*20.))); float letters=step(.42,vnoise(vec2(f.x*26.,cell.x*7.+floor(v*46.)*.6)))*BAND(f.x,.12,.88,aa.x)*BAND(v,.81,.92,.01+aa.y);
      wall=mix(wall*.8,mix(sc*.55,vec3(.85),letters),sign1*has); glow+=mix(sc,vec3(1.),letters)*sign1*has*1.7*uNight; float shut=step(.62,h2); g=mix(g,vec3(.3)*(.7+.3*step(.5,fract(v*22.))),shut);
      glow+=(1.-shut)*win*mix(vec3(1.,.8,.55),vec3(.8,.92,1.),h1)*.85*uNight*(.35+.65*smoothstep(.0,.7,v)); }
    win=mix(avg,win,near1);
    // (2) window frames set into the wall
    vec2 e=vec2(dFdx(win),dFdy(win));
    float lateLit=uLit*(style<.5?.42:style<1.5?.38:style<2.5?.5:style<3.5?.42:.4), on=step(h1,lateLit)*(1.-ground); on=mix(lateLit*(1.-ground),on,near1);
    // rooms: a back wall and ceiling lights seen at the right angle through the window
    vec3 T=normalize(cross(vec3(0.,1.,0.),vNorm+vec3(1e-4,0.,0.))),V=normalize(vWPos-cameraPosition); float depth=max(.25,-dot(V,vNorm)); vec2 room=f+vec2(dot(V,T)/2.9,V.y/3.4)/depth*2.6; float ceil1=smoothstep(.75,1.1,room.y); float back=.55+.45*vnoise(floor(room*4.)+cell*3.);
    vec3 lamp=mix(vec3(1.,.62,.3),vec3(.82,.92,1.),step(style<1.5||style>4.5?.3:.78,h2)); glow+=win*on*lamp*(.35+.65*h1/max(.05,lateLit))*mix(1.,back+ceil1*.8,near1)*(style<.5?.75:1.05);
    if(style>4.5) glow+=wall*vec3(.95,1.,1.05)*uNight*(.55+.7*BAND(f.y,.0,.42,aa.y*2.));
    // lit crowns on the tall ones
    if(top>120.&&style<4.5){ float k=fract(seed*17.); vec3 cc=k<.35?vec3(.3,.5,1.):k<.6?vec3(1.,.8,.5):k<.8?vec3(.9,.2,.45):vec3(.3,1.,.8); glow+=cc*uNight*1.1*smoothstep(top-9.,top-1.,vWPos.y)*step(.35,fract(seed*23.)); }
    wall*=mix(.62,1.08,smoothstep(.2,.7,grime))*mix(1.,.8,smoothstep(8.,0.,vWPos.y));
    wall=mix(wall,g,win); metal=mix(style>4.5?metal:0.,style<.5?metal:.55,win); rgh=mix(rgh,.07+.05*h2,win);
  }
  diffuseColor.rgb=wall;`;

const DARK = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

export function buildBuildings() {
  const group = new THREE.Group(), tiles = new Map<string, Builder>(), cols = Math.ceil((HALF_X * 2) / TILE);
  for (const b of buildings) {
    const cx = b.p.reduce((a, q) => a + q[0], 0) / b.p.length, cz = b.p.reduce((a, q) => a + q[1], 0) / b.p.length;
    const key = `${Math.floor((cx + HALF_X) / TILE) + cols * Math.floor((cz + HALF_Z) / TILE)}`; let t = tiles.get(key); if (!t) tiles.set(key, (t = new Builder()));
    const info = [b.style, b.seed, b.h, 0], bay = BAY[b.style]; let run = b.seed * 50;
    for (let k = 0; k < b.p.length; k++) {
      const p = b.p[k], q = b.p[(k + 1) % b.p.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [(q[1] - p[1]) / l, 0, -(q[0] - p[0]) / l], bays = Math.max(1, Math.round(l / bay)), u = Math.round(run);
      // walls too narrow for a window stay plain
      const w = l < 1.3 ? 0.001 : bays, y0 = b.y, y1 = b.h, v = t.vert([p[0], y0, p[1]], n, [u, y0 / 3.6, run, 0], info);
      t.vert([p[0], y1, p[1]], n, [u, y1 / 3.6, run, 0], info); t.vert([q[0], y0, q[1]], n, [u + w, y0 / 3.6, run + l, 0], info); t.vert([q[0], y1, q[1]], n, [u + w, y1 / 3.6, run + l, 0], info);
      t.i.push(v, v + 1, v + 2, v + 2, v + 1, v + 3); run += l;
    }
    const flat = THREE.ShapeUtils.triangulateShape(b.p.map(([x, z]) => new THREE.Vector2(x, z)), []);
    for (const [y, up] of b.y > 0.5 ? [[b.h, 1], [b.y, -1]] : [[b.h, 1]]) { const at = t.p.length / 3; for (const [x, z] of b.p) t.vert([x, y, z], [0, up, 0], [0, 0, 0, 0], [b.style, b.seed, b.h, 1]); for (const f of flat) if (up > 0) t.i.push(at + f[0], at + f[2], at + f[1]); else t.i.push(at + f[0], at + f[1], at + f[2]); }
  }
  // drive-through repair shops: two walls and a lit roof over the street
  const shops = new THREE.Group();
  const steel = lit(new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide }), { key: "shop" }), glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 2.2, 1.1) }), white = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.7, 1.8) });
  for (const r of repairs) {
    const g = new THREE.Group(); g.position.set(r.x, 0, r.z); g.rotation.y = r.h;
    const box = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = m === steel; g.add(o); };
    for (const e of [-1, 1]) { box(steel, 0.5, 4.6, 13, (e * r.w) / 2, 2.3, 0); box(glow, 0.12, 0.16, 13.1, e * (r.w / 2 - 0.3), 3.9, 0); box(glow, r.w + 0.6, 0.16, 0.12, 0, 4.72, e * 6.6); box(steel, r.w + 0.7, 1.1, 0.3, 0, 5.1, e * 6.5); }
    box(steel, r.w + 0.5, 0.25, 13.2, 0, 4.7, 0); for (const z of [-4, 0, 4]) box(white, r.w * 0.6, 0.06, 0.3, 0, 4.52, z);
    // a spanner sign on both ends
    for (const e of [-1, 1]) { const s = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1), sign()); s.position.set(0, 5.1, e * 6.68); s.rotation.y = e > 0 ? 0 : Math.PI; g.add(s); }
    shops.add(g);
  }
  const mat = lit(new THREE.MeshStandardMaterial(), {
    key: "facade", uniforms: { tWaC: { value: loadTexture("wall_c", true) }, tGlass: { value: loadTexture("glass_c", true) } }, vars: "varying vec4 vA,vB; varying vec3 vNorm; uniform sampler2D tWaC,tGlass;",
    vertVars: "attribute vec4 aA,aB; varying vec4 vA,vB; varying vec3 vNorm;", vertex: "vA=aA; vB=aB; vNorm=normal;", color: COLOR, rough: "roughnessFactor=rgh; ", light: "outgoingLight+=glow;",
    normal: "{ vec3 T=normalize(cross(vec3(0.,1.,0.),vNorm+vec3(1e-4,0.,0.))); vec3 wn=vNorm; if(roof<.5) wn=normalize(vNorm+T*tilt.x+vec3(0.,tilt.y,0.)); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); } metalnessFactor=metal;",
  });
  for (const t of tiles.values()) { const m = new THREE.Mesh(t.geometry(), mat); m.receiveShadow = true; group.add(m); }
  return { group, shops, shadowMaterial: DARK };
}

let signMaterial: THREE.MeshBasicMaterial | null = null;
function sign() {
  if (signMaterial) return signMaterial;
  const c = document.createElement("canvas"); c.width = 512; c.height = 92; const x = c.getContext("2d")!;
  x.fillStyle = "#06120e"; x.fillRect(0, 0, 512, 92); x.fillStyle = "#7dffd0"; x.font = "800 70px 'Saira Condensed', sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("BENGKEL  24 JAM", 256, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return (signMaterial = new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(1.8, 1.8, 1.8) }));
}
