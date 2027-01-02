// Kuala Lumpur's buildings: real footprints and heights, with fronts drawn in the shader so they stay sharp up close.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { batch } from "./batch.ts";
import { buildings, HALF_X, HALF_Z, near, repairs } from "../../shared/city.ts";
import { lit } from "./light.ts";
import { buildLandmarks, replaced } from "./landmarks.ts";
import { shopSigns } from "./signs.ts";
import { Builder, loadTexture } from "./streets.ts";

const TILE = 420;
/** Photographed building fronts (ambientCG, CC0), cut from one tall picture into layers. */
function layers(name: string, size: number, color = false) {
  const N = 10, grey = new Uint8Array(N * 4).fill(128), t = new THREE.DataArrayTexture(grey, 1, 1, N); t.format = THREE.RGBAFormat; if (color) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  const im = new Image(); im.src = `${import.meta.env.BASE_URL}tex/${name}.webp`;
  void im.decode().then(() => {
    const c = document.createElement("canvas"), all = new Uint8Array(size * size * 4 * N); c.width = c.height = size; const x = c.getContext("2d", { willReadFrequently: true })!; x.scale(1, -1);
    for (let k = 0; k < N; k++) { x.drawImage(im, 0, (N - 1 - k) * size, size, size, 0, -size, size, size); all.set(x.getImageData(0, 0, size, size).data, k * size * size * 4); }
    t.dispose(); t.image = { data: all, width: size, height: size, depth: N }; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  }).catch((e) => console.warn(e));
  return t;
}
/** For each front: window bays across and floors up in one picture. */
const GRID = [[8, 10], [7, 8], [8, 8], [6, 6], [6, 6], [6, 6], [8, 12], [12, 12], [8, 12], [12, 12]];
/** Width of one window bay for each style, in metres. */
const BAY = [3, 3.4, 3.6, 4.2, 3.6, 2.6];

const COLOR = /* glsl */ `
  const vec2 GRID[10]=vec2[10](${GRID.map(([a, b]) => `vec2(${a}.,${b}.)`).join(",")});
  float style=vB.x,seed=vB.y,top=vB.z,roof=vB.w; vec2 uv=vA.xy,cell=floor(uv),f=fract(uv),aa=fwidth(uv)*.8+.0005; float px=max(aa.x,aa.y), near1=1.-smoothstep(.22,.62,px);
  vec3 glow=vec3(0.),wall; vec3 shade3=vec3(.3); float win=0.,metal=0.,rgh=.88; vec2 tilt=vec2(0.); vec2 wuv=vec2(vA.z,vWPos.y); vec3 con=texture2D(tWaC,wuv*.22).rgb; float grime=fbm(vec2(vA.z*.35,vWPos.y*.05)+seed*40.);
  float h1=hash21(cell+seed*91.),h2=hash21(cell*1.7+seed*37.);
  vec3 T=normalize(cross(vec3(0.,1.,0.),vNorm+vec3(1e-4,0.,0.))),V=normalize(vWPos-cameraPosition); float into=max(.22,-dot(V,vNorm));
  float pick=fract(seed*13.7),front=style<.5?(pick<.4?0.:pick<.75?1.:2.):style<1.5?3.+floor(pick*4.99):style<2.5?(pick<.5?-1.:pick<.75?8.:9.):style<3.5?-1.:style<4.5?7.+floor(pick*2.99):-1.;
  #define BAND(x,a,b,w) (smoothstep((a)-(w),(a)+(w),x)-smoothstep((b)-(w),(b)+(w),x))
  if(roof>1.5){ // a sign hung out over the pavement, read from top to bottom
    float id=floor(seed*31.99); vec3 sg=texture2D(tShop,(vec2(mod(id,4.),7.-floor(id/4.))+clamp(vA.xy,.01,.99))/vec2(4.,8.)).rgb; wall=sg*.85; glow=sg*(.04+1.3*uNight); rgh=.45; } else if(roof>1.1){ wall=con*mix(vec3(1.2,1.16,1.08),vec3(.98,.98,1.),step(.5,fract(seed*3.3)))*(.72+.4*fbm(vWPos.xz*.3+vWPos.y*.2)); if(vNorm.y<-.5) wall*=.6; } else if(roof>.5){ wall=con*(.45+.5*fbm(vWPos.xz*.15))*mix(vec3(.9),vec3(.75,.62,.52),step(style,3.5)*step(2.5,style)); }
  else {
    float avg; vec3 g=vec3(.05,.065,.08); float ground=step(vWPos.y,3.6);
    if(front>-.5){ // a photographed front, with its windows set back into the wall
      vec2 grid=GRID[int(front+.5)],at=uv/grid,deep=vec2(-dot(V,T)/3.2,V.y/3.6)/into*(style<.5?.07:.24)/grid; float m0=texture(tFaM,vec3(at,front)).r,m1=texture(tFaM,vec3(at+deep,front)).r,side=step(.55,m0)*step(m1,.55)*near1; if(m1>.55) at+=deep;
      vec3 c=texture(tFaC,vec3(at,front)).rgb,rl=texture(tFaN,vec3(at,front)).rgb; win=smoothstep(.62,.88,m1); rgh=1.-m1; tilt=(rl.xy*2.-1.)*vec2(-1.,1.)*near1; float k=fract(seed*7.3);
      // no pane of glass is perfectly flat, so each one bends the reflection a little
      tilt+=win*((vec2(h1,h2)-.5)*.03+(vec2(vnoise(wuv*.7),vnoise(wuv*.7+31.))-.5)*.035);
      vec3 stone=k<.3?vec3(1.25,1.22,1.16):k<.55?vec3(1.02,1.05,1.1):k<.8?vec3(1.3,1.18,1.02):vec3(.85,.87,.9),blue=k<.35?vec3(.62,.95,1.25):k<.6?vec3(.6,1.02,1.02):k<.85?vec3(.85,1.,1.15):vec3(1.,.92,.8);
      shade3=c; float lum=dot(c,vec3(.3,.6,.1)); wall=mix(vec3(lum),c,.55)*stone*(style<.5?1.9:front>5.5?2.6:1.9)*(.35+.65*rl.b); wall=min(wall,vec3(.6))*(1.-.55*side); g=c*blue*(style<.5?1.7:1.15); metal=style<.5?.8:.55; avg=win;
    } else if(style<.5){ // glass tower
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
    // street level: shops you can look into, under their signs
    if(ground>.5&&style<4.5){ float v=vWPos.y/3.6, r1=hash21(vec2(cell.x,seed*50.)), has=step(.18,hash21(vec2(cell.x+9.,seed*20.))), shut=step(.74,h2), bayW=clamp(abs(dFdx(vA.z)+dFdy(vA.z))/max(1e-5,abs(dFdx(vA.x)+dFdy(vA.x))),2.4,4.4);
      float board=BAND(v,.76,.985,.008+aa.y)*BAND(f.x,.03,.97,aa.x), door=BAND(f.x,.60,.90,aa.x), post=BAND(f.x,.485,.51,aa.x)+BAND(f.x,.59,.605,aa.x); win=BAND(f.x,.05,.95,aa.x)*BAND(v,mix(.13,.015,door),.73,aa.y)*(1.-.9*min(1.,post)); avg=.55; front=-1.; tilt=vec2(0.); rgh=.8;
      vec2 su=vec2(1.-(f.x-.03)/.94,(v-.76)/.225); float id=floor(r1*31.99); vec3 sg=textureGrad(tShop,(vec2(mod(id,4.),7.-floor(id/4.))+clamp(su,.01,.99))/vec2(4.,8.),vec2(dFdx(uv.x)/4.,dFdx(v)/2.),vec2(dFdy(uv.x)/4.,dFdy(v)/2.)).rgb;
      wall=con*mix(vec3(.95,.93,.9),vec3(.5,.5,.52),step(.5,fract(seed*21.))); wall=mix(wall,sg*.85,board*has); glow+=sg*board*has*(.05+1.5*uNight);
      // the shop itself: back wall with shelves, tiled floor, strip lights on the ceiling
      vec2 eye=vec2(-dot(V,T),V.y)/into; float deep=3.+3.*r1,tx=1e3,wx=f.x*bayW,hy=vWPos.y; float tz=deep; if(eye.y>1e-3) tz=min(tz,(3.1-hy)/eye.y); if(eye.y<-1e-3) tz=min(tz,(.1-hy)/eye.y); if(abs(eye.x)>1e-3) tx=eye.x>0.?(bayW-wx)/eye.x:-wx/eye.x; float t=min(tz,tx); vec3 q=vec3(wx+eye.x*t,hy+eye.y*t,t); vec3 tone=mix(vec3(1.,.84,.62),vec3(.9,.97,1.),step(.45,h1)), in1;
      if(q.y>3.05) in1=vec3(.5)+2.2*BAND(fract(q.z*.55),.35,.6,.03)*BAND(q.x/bayW,.2,.8,.03); else if(q.y<.15) in1=vec3(.34,.31,.28)*(.8+.3*step(.5,fract(floor(q.x*2.)*.5+floor(q.z*2.)*.5)));
      else { vec2 w2=t<tx?vec2(q.x,q.y):vec2(q.z,q.y),sh=vec2(w2.x*5.,w2.y*2.6),ci=floor(sh); float kind2=fract(r1*7.); vec3 goods=mix(vec3(.42,.36,.3),.5+.5*cos(6.283*(hash21(ci+seed*9.)+vec3(0.,.3,.6))),.42)*(.45+.6*hash21(ci+11.)); float item=step(.3,hash21(ci+3.))*BAND(fract(sh.x),.1,.9,.06)*BAND(fract(sh.y),.08,.4+.45*hash21(ci+5.),.05)*step(w2.y,2.3); vec3 back=kind2<.4?vec3(.5,.47,.42):kind2<.7?vec3(.3,.19,.12):vec3(.22,.3,.3); in1=mix(back*(1.-.5*BAND(fract(sh.y),.0,.07,.04)*step(w2.y,2.3)),goods*.7,item*.9*step(kind2,.62)); if(kind2>.62) in1=mix(in1,vec3(.75,.7,.6),BAND(fract(w2.x*.7),.2,.8,.03)*BAND(w2.y,1.3,2.2,.03)*.7)*(.7+.3*step(1.05,w2.y)); }
      in1*=tone*(1.-.09*t)*mix(1.,.6,smoothstep(1.,0.,q.y)); in1=mix(vec3(.3,.29,.27)*tone,in1,near1); g=mix(vec3(.05,.055,.06),vec3(.42)*(.65+.35*smoothstep(.2,.5,abs(fract(v*20.)-.5)*2.)),shut); if(shut>.5) rgh=.55;
      glow+=(1.-shut)*win*in1*(.11+.75*uNight); wall=mix(wall,con*.4,BAND(v,.0,.03,aa.y)); }
    win=mix(avg,win,near1);
    // (2) window frames set into the wall
    vec2 e=vec2(dFdx(win),dFdy(win));
    float lateLit=uLit*(style<.5?.3:style<1.5?.38:style<2.5?.5:style<3.5?.42:.4), on=step(h1,lateLit)*(1.-ground); on=mix(lateLit*.7*(1.-ground),on,near1);
    // rooms: a back wall and ceiling lights seen at the right angle through the window
    vec2 room=f+vec2(-dot(V,T)/2.9,V.y/3.4)/into*2.6; float ceil1=smoothstep(.75,1.1,room.y); float back=.55+.45*vnoise(floor(room*4.)+cell*3.);
    // warm homes, whiter offices, and blinds and frames that hold some of the light back
    vec3 lamp=mix(vec3(1.,.6,.28),vec3(.86,.9,.92),step(style<1.5||style>4.5?.55:.85,h2))*(front>-.5?.35+1.5*min(vec3(.6),shade3):vec3(1.)); glow+=win*on*lamp*(.16+.5*fract(h2*7.3+h1))*mix(1.,back*.8+ceil1*.9,near1)*(style<.5?.62:.85);
    if(style>4.5) glow+=wall*vec3(.95,1.,1.05)*uNight*(.2+.3*BAND(f.y,.0,.42,aa.y*2.));
    // lit crowns on the tall ones
    if(top>120.&&style<4.5){ float k=fract(seed*17.); vec3 cc=k<.35?vec3(.3,.5,1.):k<.6?vec3(1.,.8,.5):k<.8?vec3(.9,.2,.45):vec3(.3,1.,.8); glow+=cc*uNight*1.1*smoothstep(top-9.,top-1.,vWPos.y)*step(.35,fract(seed*23.)); }
    wall*=mix(.62,1.08,smoothstep(.2,.7,grime))*mix(1.,.8,smoothstep(8.,0.,vWPos.y));
    wall=mix(wall,g,win); metal=mix(style>4.5?metal:0.,style<.5?metal:.55,win); if(ground>.5&&style<4.5){ float pane=win*step(h2,.74); metal=.5*pane; wall=mix(wall,vec3(.085,.1,.105),pane*.8); } // shop windows hold some of the sky rgh=mix(rgh,ground>.5&&h2>.74&&style<4.5?.5:.05+.05*h2,win);
  }
  diffuseColor.rgb=wall;`;

const DARK = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

export function buildBuildings() {
  const group = new THREE.Group(), tiles = new Map<string, Builder>(), fine = new Map<string, Builder>(), cols = Math.ceil((HALF_X * 2) / TILE);
  for (const b of buildings) {
    if (replaced(b)) continue;
    const cx = b.p.reduce((a, q) => a + q[0], 0) / b.p.length, cz = b.p.reduce((a, q) => a + q[1], 0) / b.p.length;
    const key = `${Math.floor((cx + HALF_X) / TILE) + cols * Math.floor((cz + HALF_Z) / TILE)}`; let t = tiles.get(key); if (!t) tiles.set(key, (t = new Builder())); let near1 = fine.get(key); if (!near1) fine.set(key, (near1 = new Builder()));
    const info = [b.style, b.seed, b.h, 0], bay = BAY[b.style]; let run = b.seed * 50;
    for (let k = 0; k < b.p.length; k++) {
      const p = b.p[k], q = b.p[(k + 1) % b.p.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [(q[1] - p[1]) / l, 0, -(q[0] - p[0]) / l], bays = Math.max(1, Math.round(l / bay)), u = Math.round(run);
      // walls too narrow for a window stay plain
      const w = l < 1.3 ? 0.001 : bays, y0 = b.y, y1 = b.h, v = t.vert([p[0], y0, p[1]], n, [u, y0 / 3.6, run, 0], info);
      t.vert([p[0], y1, p[1]], n, [u, y1 / 3.6, run, 0], info); t.vert([q[0], y0, q[1]], n, [u + w, y0 / 3.6, run + l, 0], info); t.vert([q[0], y1, q[1]], n, [u + w, y1 / 3.6, run + l, 0], info);
      t.i.push(v, v + 1, v + 2, v + 2, v + 1, v + 3); run += l;
      // walls along a street get a concrete canopy over the pavement, and signs hung out from the front
      if (l < 6 || y0 > 0.5 || y1 < 7 || b.style > 4) continue; const mx = (p[0] + q[0]) / 2 + n[0] * 3, mz = (p[1] + q[1]) / 2 + n[2] * 3; if (!near(mx, mz).some((o) => o.y < 1)) continue; const tile = near1, dx = (q[0] - p[0]) / l, dz = (q[1] - p[1]) / l;
      const box = (s0: number, s1: number, d0: number, d1: number, lo: number, hi: number, inf: number[], sign: boolean) => {
        const at = (s: number, d: number, y: number) => [p[0] + dx * s + n[0] * d, y, p[1] + dz * s + n[2] * d]; const face = (c: number[][], m: number[]) => { const e = tile.p.length / 3; c.forEach((o, i) => tile.vert(o, m, sign ? [i % 2, i > 1 ? 1 : 0, 0, 0] : [0, 0, 0, 0], inf)); const w1 = [c[1][0] - c[0][0], c[1][1] - c[0][1], c[1][2] - c[0][2]], w2 = [c[2][0] - c[0][0], c[2][1] - c[0][1], c[2][2] - c[0][2]], out = (w1[1] * w2[2] - w1[2] * w2[1]) * m[0] + (w1[2] * w2[0] - w1[0] * w2[2]) * m[1] + (w1[0] * w2[1] - w1[1] * w2[0]) * m[2]; if (out > 0) tile.i.push(e, e + 1, e + 2, e + 2, e + 1, e + 3); else tile.i.push(e, e + 2, e + 1, e + 1, e + 2, e + 3); };
        face([at(s0, d1, lo), at(s0, d1, hi), at(s1, d1, lo), at(s1, d1, hi)], n); face([at(s0, d0, hi), at(s1, d0, hi), at(s0, d1, hi), at(s1, d1, hi)], [0, 1, 0]); face([at(s0, d0, lo), at(s1, d0, lo), at(s0, d1, lo), at(s1, d1, lo)], [0, -1, 0]);
        face([at(s0, d1, hi), at(s0, d1, lo), at(s0, d0, hi), at(s0, d0, lo)], [-dx, 0, -dz]); face([at(s1, d0, hi), at(s1, d0, lo), at(s1, d1, hi), at(s1, d1, lo)], [dx, 0, dz]);
      };
      box(0.1, l - 0.1, 0, 1.5, 3.62, 3.86, info.slice(0, 2).concat(3.86, 1), false);
      // raised trim: floor ledges, pillars, balconies and a cornice, so walls catch the light and cast shadows
      const trim = [b.style, b.seed, 0, 1.3], floors = Math.min(9, Math.floor(y1 / 3.6 + 0.01)), step = l / bays;
      if (y1 < 90) box(-0.12, l + 0.12, 0, b.style === 3 ? 0.55 : 0.32, y1 - 0.45, y1 + (b.style === 3 ? 0.35 : 0.7), trim, false);
      if (b.style === 2 && (b.seed * 13.7) % 1 < 0.5) { for (let f = 1; f < floors; f++) for (let i = 0; i < bays; i++) if ((u + i) % 2) box((i + 0.05) * step, (i + 0.95) * step, 0, 1.15, f * 3.6 - 0.12, f * 3.6 + 1.02, trim, false); }
      else if (b.style > 0) {
        for (let f = 2; f < floors; f++) box(0, l, 0, b.style === 3 ? 0.3 : 0.2, f * 3.6 - 0.16, f * 3.6 + 0.14, trim, false);
        if (b.style !== 2) for (let i = 0; i <= bays; i += b.style === 3 ? 1 : 2) box(Math.max(0, i * step - 0.24), Math.min(l, i * step + 0.24), 0, 0.3, 3.86, Math.min(y1 - 0.45, floors * 3.6), trim, false);
      } else for (let f = 1; f < Math.min(3, floors); f++) box(0, l, 0, 0.45, f * 3.6 + 3.3, f * 3.6 + 3.6, trim, false); const r1 = (i: number) => { const v = Math.sin(b.seed * 531 + k * 17.3 + i * 9.1) * 43758.5; return v - Math.floor(v); };
      if (b.style > 0 && b.style < 4) for (let s = 3 + r1(0) * 4, i = 1; s < l - 2; s += 7 + r1(i) * 9, i++) if (r1(i + 20) > 0.35) { const h = 2.6 + r1(i + 40) * 1.6, lo = 4.6 + r1(i + 60); if (lo + h < y1) box(s, s + 0.16, 0.15, 1.05, lo, lo + h, [b.style, r1(i + 80), 0, 2], true); }
    }
    // rooftops: a set-back top floor on tall blocks, lift rooms, cooling units and masts
    let clear = 1e9, inside = false; for (let k = 0; k < b.p.length; k++) { const p = b.p[k], q = b.p[(k + 1) % b.p.length], ex = q[0] - p[0], ez = q[1] - p[1], f = Math.max(0, Math.min(1, ((cx - p[0]) * ex + (cz - p[1]) * ez) / (ex * ex + ez * ez))); clear = Math.min(clear, Math.hypot(p[0] + ex * f - cx, p[1] + ez * f - cz)); if (p[1] > cz !== q[1] > cz && cx < ((q[0] - p[0]) * (cz - p[1])) / (q[1] - p[1]) + p[0]) inside = !inside; }
    if (inside && clear > 3.5 && b.h > 12 && b.style < 4.5 && b.style !== 3) {
      let e = 0, best = 0; for (let k = 0; k < b.p.length; k++) { const p = b.p[k], q = b.p[(k + 1) % b.p.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > best) { best = l; e = Math.atan2(q[1] - p[1], q[0] - p[0]); } }
      const rnd = (n: number) => { const v = Math.sin(b.seed * 917 + n * 78.2) * 43758.5; return v - Math.floor(v); }, ca = Math.cos(e), sa = Math.sin(e), tile = t, r = Math.min(clear, 14);
      const block = (dx: number, dz: number, w: number, d: number, y0: number, h: number, plain: number) => {
        const at = (u: number, v: number) => [cx + (dx + u * w) * ca - (dz + v * d) * sa, cz + (dx + u * w) * sa + (dz + v * d) * ca], c = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], inf = [b.style, b.seed, y0 + h, plain];
        for (let k = 0; k < 4; k++) { const p = c[k], q = c[(k + 1) % 4], l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [(q[1] - p[1]) / l, 0, -(q[0] - p[0]) / l], bays = Math.max(1, Math.round(l / bay)), v = tile.vert([p[0], y0, p[1]], n, [0, y0 / 3.6, 0, 0], inf); tile.vert([p[0], y0 + h, p[1]], n, [0, (y0 + h) / 3.6, 0, 0], inf); tile.vert([q[0], y0, q[1]], n, [bays, y0 / 3.6, l, 0], inf); tile.vert([q[0], y0 + h, q[1]], n, [bays, (y0 + h) / 3.6, l, 0], inf); tile.i.push(v, v + 1, v + 2, v + 2, v + 1, v + 3); }
        const v = tile.p.length / 3; for (const p of c) tile.vert([p[0], y0 + h, p[1]], [0, 1, 0], [0, 0, 0, 0], [b.style, b.seed, y0 + h, 1]); tile.i.push(v, v + 2, v + 1, v, v + 3, v + 2);
      };
      let y = b.h; if (b.h > 60 && clear > 7 && rnd(1) > 0.35) { const h = 3.6 * Math.round(2 + rnd(2) * b.h * 0.02); block(0, 0, r * 0.66, r * 0.6, y, h, 0); y += h; }
      block((rnd(3) - 0.5) * r * 0.3, (rnd(4) - 0.5) * r * 0.3, r * (0.18 + rnd(5) * 0.16), r * (0.16 + rnd(6) * 0.14), y, 2.6 + rnd(7) * 2.6, 1);
      for (let n = 0; n < 3; n++) block((n - 1) * r * 0.36, r * (rnd(8 + n) > 0.5 ? 0.5 : -0.5) * 0.8, 0.9 + rnd(11 + n), 0.8 + rnd(14 + n) * 0.8, y === b.h ? b.h : y - 0.1, 1.1 + rnd(17 + n), 1);
      if (b.h > 110 && rnd(20) > 0.4) block(0, 0, 0.28, 0.28, y, 12 + rnd(21) * 22, 1);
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
  // every shop's parts of one material become a single object
  { shops.updateMatrixWorld(true); const by = new Map<THREE.Material, THREE.BufferGeometry[]>(); shops.traverse((o) => { if (o instanceof THREE.Mesh) { const geo = (o.geometry as THREE.BufferGeometry).applyMatrix4(o.matrixWorld), l = by.get(o.material); if (l) l.push(geo); else by.set(o.material, [geo]); } });
    shops.clear(); for (const [m, l] of by) { const o = new THREE.Mesh(mergeGeometries(l), m); o.castShadow = o.receiveShadow = m === steel; shops.add(o); } }
  const mat = lit(new THREE.MeshStandardMaterial(), {
    key: "facade", uniforms: { tShop: { value: shopSigns() }, tWaC: { value: loadTexture("wall_c", true) }, tGlass: { value: loadTexture("glass_c", true) }, tFaC: { value: layers("facade_c", 1024, true) }, tFaN: { value: layers("facade_n", 512) }, tFaM: { value: layers("facade_m", 512) } }, vars: "varying vec4 vA,vB; varying vec3 vNorm; uniform sampler2D tWaC,tGlass,tShop; uniform mediump sampler2DArray tFaC,tFaN,tFaM;",
    vertVars: "attribute vec4 aA,aB; varying vec4 vA,vB; varying vec3 vNorm;", vertex: "vA=aA; vB=aB; vNorm=normal;", color: COLOR, rough: "roughnessFactor=rgh; ", light: "outgoingLight+=glow;",
    normal: "{ vec3 T=normalize(cross(vec3(0.,1.,0.),vNorm+vec3(1e-4,0.,0.))); vec3 wn=vNorm; if(roof<.5) wn=normalize(vNorm+T*tilt.x+vec3(0.,tilt.y,0.)); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); } metalnessFactor=metal;",
  });
  group.add(batch([...tiles.values()].map((t) => t.geometry()), mat), buildLandmarks());
  // the raised trim is only drawn close by
  const parts = [...fine].filter(([, t]) => t.i.length), trimmed = batch(parts.map(([, t]) => t.geometry()), mat); trimmed.castShadow = true; group.add(trimmed);
  const trims = parts.map(([key]) => { const k = Number(key), i = ((k % cols) + cols) % cols, j = Math.floor(k / cols); return { on: true, x: (i + 0.5) * TILE - HALF_X, z: (j + 0.5) * TILE - HALF_Z }; });
  const update = (x: number, z: number) => { trims.forEach((t, n) => { const on = Math.hypot(Math.max(0, Math.abs(t.x - x) - TILE / 2), Math.max(0, Math.abs(t.z - z) - TILE / 2)) < 110; if (on !== t.on) trimmed.setVisibleAt(n, (t.on = on)); }); };
  return { update, group, shops, shadowMaterial: DARK };
}

let signMaterial: THREE.MeshBasicMaterial | null = null;
function sign() {
  if (signMaterial) return signMaterial;
  const c = document.createElement("canvas"); c.width = 512; c.height = 92; const x = c.getContext("2d")!;
  x.fillStyle = "#06120e"; x.fillRect(0, 0, 512, 92); x.fillStyle = "#7dffd0"; x.font = "800 70px 'Saira Condensed', sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("BENGKEL  24 JAM", 256, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return (signMaterial = new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(1.8, 1.8, 1.8) }));
}
