// Draws the city: shadows, wet-road mirror, scene, then ambient occlusion, haze, bloom and tone mapping.
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { HALF_X, HALF_Z } from "../../shared/city.ts";
import type { Quality } from "../gfx/engine.ts";
import { directOnly, seesDirect, seesMirrored, within } from "./batch.ts";
import { buildBuildings } from "./buildings.ts";
import { LIVE } from "./cars.ts";
import { exposure, LIGHT_GLSL, U } from "./light.ts";
import { Fliers } from "./fliers.ts";
import { Dressing } from "./dressing.ts";
import { roadSigns } from "./signs.ts";
import { buildProps } from "./props.ts";
import { buildGround } from "./streets.ts";

export type Level = Quality | "ultra";
const LEVELS = {
  // for a separate graphics card: every pixel of the screen, longer shadows and mirrors, more trees in full
  ultra: { ratio: 2, sharp: 1, msaa: 0, mirror: 0.7, shadow: 4096, steps: 14, ao: 14, reach: 460 },
  high: { ratio: 1.2, sharp: 0.8, msaa: 0, mirror: 0.45, shadow: 2048, steps: 9, ao: 8, reach: 330 },
  medium: { ratio: 1, sharp: 0.8, msaa: 0, mirror: 0.4, shadow: 2048, steps: 8, ao: 7, reach: 260 },
  low: { ratio: 0.9, sharp: 0.8, msaa: 0, mirror: 0.3, shadow: 1024, steps: 6, ao: 5, reach: 160 },
};
const VERT = "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }";
const DEPTH = /* glsl */ `varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 uInvProj;
vec3 viewAt(vec2 uv){ vec4 p=uInvProj*vec4(vec3(uv,texture2D(tDepth,uv).r)*2.-1.,1.); return p.xyz/p.w; }
float dither(){ vec2 p=mod(floor(gl_FragCoord.xy),4.); return (mod(p.x*4.+p.y*5.,16.)+.5)/16.; }`;
/** Colours brighter than white in half the memory, for pictures that need no see-through part. */
const LEAN = { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } as const;
const half = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
const FAR = 700;
/** The scene is never drawn at less than this share of the finished picture. */
const SOFT = 0.66;

function skyDome() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthFunc: THREE.LessEqualDepth, uniforms: U, vertexShader: "varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*modelViewMatrix*vec4(position*4000.,1.); gl_Position=p; }",
    fragmentShader: `varying vec3 vD; ${LIGHT_GLSL}
      void main(){ vec3 d=normalize(vD); vec3 c=skyBase(d); float m=max(dot(d,uDiscDir),0.), up=max(d.y,0.);
        // stars and moon
        if(uNight>.05&&d.y>.02){ vec3 s=d*170.; vec3 id=floor(s); float h=hash31(id); vec3 o=fract(s)-.5; c+=vec3(.8,.9,1.)*step(.9965,h)*smoothstep(.32,.0,length(o))*uNight*.5*smoothstep(.02,.35,d.y); }
        float disc=smoothstep(.99985,.99993,m)*step(.02,uDiscDir.y+.06); vec3 sun=uNight>.9?vec3(.9,.95,1.)*1.4*(.75+.4*vnoise(d.xy*90.)):mix(vec3(1.,.86,.66)*22.,vec3(3.2,1.05,.3),uHaze);
        // drifting clouds, brighter towards the sun
        // heaped up, bright on the side facing the sun and grey underneath
        vec2 q=d.xz/(d.y+.13)*.8+uTime*.0025, to=normalize(uDiscDir.xz+1e-4)*.10; float n0=fbm(q),n=n0+(fbm(q*3.3+4.)-.47)*.40+(fbm(q*9.+7.)-.47)*.13, cover=mix(.64,.30,uCloud), a=smoothstep(cover,cover+.13,n)*smoothstep(.0,.07,d.y);
        float toSun=fbm(q+to)+(fbm((q+to)*3.3+4.)-.47)*.40, thick=smoothstep(cover+.04,cover+.36,n), shade=clamp(.62+(n-toSun)*2.4-.34*thick,0.,1.);
        vec3 lightC=uHorizon*.55+uZenith*.4+uSunCol*.13*(uNight>.9?.6:1.)+uGlow*pow(m,4.)*.3+vec3(.03,.022,.02)*uNight; vec3 cl=mix(uHorizon*.42+uZenith*.35+lightC*.12,lightC,shade)*mix(1.,.62,uRain);
        c+=sun*disc*(1.-a)*(1.-uRain); c=mix(c,cl,a*.93*(1.-.8*uHaze)*(1.-.5*uMist));
        // the hills that ring the city
        float az=atan(d.z,d.x), ridge=.028+.05*fbm(vec2(az*2.2+4.,1.))*smoothstep(-.2,.9,cos(az+.6)); c=mix(c,mix(uHorizon*vec3(.42,.5,.55),uHorizon,.35),smoothstep(ridge+.002,ridge-.002,d.y));
        gl_FragColor=vec4(c,1.); }`,
  }));
  m.frustumCulled = false; m.renderOrder = 10; /* after everything solid, so hidden sky costs nothing */ return m;
}

export class CityEngine {
  renderer: THREE.WebGLRenderer; scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(60, 1, 0.3, 6000);
  dressing = new Dressing();
  headlight = new THREE.SpotLight(0xfff0d8, 0, 90, 0.55, 0.75, 1.6);
  quality: Level = "medium"; rush = 0;
  /** share of the finished picture's size the scene is drawn at; the smoothing step rebuilds the rest from the frames before */
  scale = 0.8; height = 1;
  /** water on the lens, how much the wind blows it off, and lightning */
  drops = 0; flow = 0; flash = 0;
  private sun = new THREE.DirectionalLight(0xffffff, 1);
  private ground = buildGround(); private city = buildBuildings(); private props = buildProps(); private dome = skyDome();
  private main = new THREE.WebGLRenderTarget(1, 1, { ...LEAN });
  private lit = new THREE.WebGLRenderTarget(1, 1, { ...LEAN, depthBuffer: false }); private aoRT = half(); private fogRT = half();
  /** how far the eye has opened: wider in a shaded street, narrower in full sun */ private eyes = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false })); private eyeMat: THREE.ShaderMaterial;
  private mirror = new THREE.WebGLRenderTarget(1, 1, { ...LEAN, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private mirrorCam = new THREE.PerspectiveCamera();
  private farRT = new THREE.WebGLRenderTarget(2048, 2048); private farCam = new THREE.OrthographicCamera(-FAR, FAR, FAR, -FAR, 1, 3200); private farAt = new THREE.Vector3(1e9, 0, 0); private farSun = new THREE.Vector3();
  private live = new THREE.WebGLCubeRenderTarget(128, { stencilBuffer: true, ...LEAN, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); private liveCam = new THREE.CubeCamera(0.5, 900, this.live); private side = 0; private tick = 0;
  /** the car whose paint mirrors the street; it is left out of its own reflection */
  shiny: THREE.Object3D | null = null;
  private outW = 0; private outH = 0; private past = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { ...LEAN, depthBuffer: false })); private turn = 0; private frame = 0; private lastView = new THREE.Matrix4(); private lastCar = new THREE.Matrix4(); private taaMat: THREE.ShaderMaterial; /** forget the last picture, after the camera has jumped */ cut = true; private lastAt = new THREE.Vector3(); private lanes = new THREE.Vector3(1e9, 0, 0);
  fliers = new Fliers(); private quad = new FullScreenQuad(); private bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.34, 0.55, 1.0);
  private pm: THREE.PMREMGenerator; private envScene = new THREE.Scene(); private envRT: THREE.WebGLRenderTarget | null = null; private envKey = "";
  private depthU = { tDepth: { value: null as THREE.Texture | null }, uInvProj: { value: new THREE.Matrix4() } };
  private camU = { uView: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() } };
  private aoMat!: THREE.ShaderMaterial; private fogMat!: THREE.ShaderMaterial; private mixMat: THREE.ShaderMaterial; private outMat: THREE.ShaderMaterial;

  constructor(canvas: HTMLCanvasElement) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" }));
    r.toneMapping = THREE.NoToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    this.main.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type); this.main.depthTexture.format = THREE.DepthStencilFormat; this.main.stencilBuffer = true; this.depthU.tDepth.value = this.main.depthTexture;
    const d = (this.farRT.depthTexture = new THREE.DepthTexture(2048, 2048, THREE.UnsignedIntType)); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; U.tFar.value = d;
    U.tMirror.value = this.mirror.texture;
    this.scene.matrixWorldAutoUpdate = false; /* done once a frame, not once for every view */ this.bloom.blendMaterial.visible = false; /* the glow is added in the last step instead */
    this.scene.add(this.dome, this.ground, this.city.group, this.city.shops, this.props.group, this.dressing, directOnly(this.fliers), roadSigns(), this.sun, this.sun.target, this.headlight, this.headlight.target);
    this.sun.castShadow = true; const c = this.sun.shadow.camera; c.left = c.bottom = -60; c.right = c.top = 60; c.near = 1; c.far = 260;
    this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.14; this.sun.shadow.radius = 2.5;
    this.pm = new THREE.PMREMGenerator(r);
    // what shiny things reflect: the sky, dark ground, and a ring of rooftops
    const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 24).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: U, vertexShader: "void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: `${LIGHT_GLSL} void main(){ gl_FragColor=vec4((uHorizon*.45+uSunCol*.14*max(0.,uSunDir.y))*vec3(.6,.55,.48)+vec3(.05,.035,.02)*uNight,1.); }` })); floor.position.y = -2;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(50, 50, 40, 60, 1, true), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, uniforms: U, vertexShader: "varying vec2 vU; varying float vY; void main(){ vU=uv; vY=position.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `varying vec2 vU; varying float vY; ${LIGHT_GLSL} void main(){ float k=floor(vU.x*60.),h=3.+18.*pow(hash21(vec2(k,3.)),2.5); if(vY>h) discard; vec2 w=vec2(vU.x*420.,vY*1.5); float on=step(.62,hash21(floor(w)))*step(.25,fract(w.x))*step(.3,fract(w.y)); gl_FragColor=vec4(mix(uHorizon*.45+uSunCol*.05,uHorizon,.15)*(.55+.4*hash21(vec2(k,9.)))+vec3(1.,.72,.42)*on*uNight*1.6,1.); }` }));
    this.envScene.add(skyDome(), floor, ring);
    this.lampMap(); seesDirect(this.camera); seesMirrored(this.mirrorCam); this.liveCam.children.forEach((c) => seesMirrored(c as THREE.Camera));

    this.mixMat = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: this.main.texture }, tAO: { value: this.aoRT.texture }, tFog: { value: this.fogRT.texture }, uPx: { value: new THREE.Vector2() } }, vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: `varying vec2 vUv; uniform sampler2D tScene,tAO,tFog; uniform vec2 uPx;
        vec4 soft(sampler2D t){ vec2 b=floor(vUv/uPx+.5)*uPx; return .25*(texture2D(t,b-uPx)+texture2D(t,b+uPx*vec2(1.,-1.))+texture2D(t,b+uPx*vec2(-1.,1.))+texture2D(t,b+uPx)); }
        void main(){ vec3 c=min(max(texture2D(tScene,vUv).rgb,0.),vec3(40.)); float ao=soft(tAO).r; vec4 f=soft(tFog); c*=mix(ao,1.,smoothstep(1.2,3.,max(c.r,max(c.g,c.b)))); gl_FragColor=vec4(c*f.a+f.rgb,1.); }`,
    });
    // each picture is taken a fraction of a pixel to one side and laid over the last ones, which smooths every edge and all fine detail
    this.taaMat = new THREE.ShaderMaterial({
      uniforms: { ...this.depthU, tNow: { value: this.lit.texture }, tWas: { value: null }, uBack: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() }, uKeep: { value: 0 }, uJit: { value: new THREE.Vector2() }, uCarIn: { value: new THREE.Matrix4() }, uCarBack: { value: new THREE.Matrix4() }, uMovers: { value: 0 }, uMovIn: { value: [0, 1, 2, 3].map(() => new THREE.Matrix4()) }, uMovBack: { value: [0, 1, 2, 3].map(() => new THREE.Matrix4()) } }, vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: `varying vec2 vUv; uniform sampler2D tNow,tWas,tDepth; uniform mat4 uInvProj,uBack,uCarIn,uCarBack,uMovIn[4],uMovBack[4]; uniform int uMovers; uniform vec2 uPx,uJit; uniform float uKeep;
        vec3 sq(vec3 c){ return c/(1.+max(c.r,max(c.g,c.b))); } vec3 un(vec3 c){ return c/max(1e-3,1.-max(c.r,max(c.g,c.b))); }
        vec3 clip1(vec3 h,vec3 m,vec3 s){ vec3 d=h-m,a=abs(d/max(s,1e-4)); float k=max(a.r,max(a.g,a.b)); return k>1.?m+d/k:h; }
        // reading the last picture with a sharp filter keeps it from going soft over time
        vec3 old(vec2 uv){ vec2 S=vec2(textureSize(tWas,0)),p=uv*S,c=floor(p-.5)+.5,f=p-c,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w=w1+w2; vec2 a=(c-1.)/S,b=(c+w2/w)/S,d=(c+2.)/S;
          vec4 r=vec4(texture2D(tWas,vec2(b.x,a.y)).rgb,1.)*(w.x*w0.y)+vec4(texture2D(tWas,vec2(a.x,b.y)).rgb,1.)*(w0.x*w.y)+vec4(texture2D(tWas,b).rgb,1.)*(w.x*w.y)+vec4(texture2D(tWas,vec2(d.x,b.y)).rgb,1.)*(w3.x*w.y)+vec4(texture2D(tWas,vec2(b.x,d.y)).rgb,1.)*(w.x*w3.y); return max(r.rgb/r.a,0.); }
        void main(){ // the scene has fewer pixels than the picture: weigh the five nearest by how close they really fell
          vec2 q=vUv/uPx-uJit,id=floor(q)+.5; vec3 c=vec3(0.),m=c,v=c; float W=0.,z=1.,best=0.; vec2 at=id*uPx;
          for(int i=0;i<5;i++){ vec2 o=i==0?vec2(0.):i<3?vec2(float(i)*2.-3.,0.):vec2(0.,float(i)*2.-7.),u=(id+o)*uPx; vec3 k=sq(texture2D(tNow,u).rgb); vec2 d=id+o-q; float w=exp(-2.2*dot(d,d)); c+=k*w; W+=w; best=max(best,w); m+=k; v+=k*k; float e=texture2D(tDepth,u).r; if(e<z){ z=e; at=u; } }
          c/=W; m/=5.; vec3 s=sqrt(max(v/5.-m*m,0.))*1.35+.002;
          vec4 p=uInvProj*vec4(at*2.-1.,z*2.-1.,1.); p/=p.w; vec3 b=abs((uCarIn*vec4(p.xyz,1.)).xyz-vec3(0.,.86,0.)); bool mine=b.x<1.2&&b.y<.8&&b.z<2.75; /* your own car moves with the camera: follow it exactly */ mat4 back=uBack; if(mine) back=uCarBack; else for(int i=0;i<uMovers;i++){ vec3 o=abs((uMovIn[i]*vec4(p.xyz,1.)).xyz-vec3(0.,1.02,0.)); if(o.x<1.2&&o.y<.97&&o.z<2.8){ back=uMovBack[i]; break; } } /* and other cars along their own way */ vec4 w=back*vec4(p.xyz,1.); vec2 was=w.xy/w.w*.5+.5+(vUv-at-uJit*uPx);
          vec3 h=sq(old(was)); float keep=uKeep*step(0.,was.x)*step(was.x,1.)*step(0.,was.y)*step(was.y,1.);
          float far1=length(clip1(h,m,s)-h); h=clip1(h,m,s); float bad=min(.45,far1*2.5); keep=mix(keep,1.-(1.-keep)*best,step(.01,keep))*(1.-bad); // where the old picture does not fit, soften the hard edge instead
          c=mix(c,m,clamp((uKeep-keep)/.9,0.,1.)*.8*smoothstep(.05,.25,s.r+s.g+s.b)); c=un(mix(c,h,keep)); float n=fract(52.9829189*fract(dot(gl_FragCoord.xy+uJit*97.,vec2(.06711056,.00583715))))-.5; gl_FragColor=vec4(c*(1.+n*vec3(.0156,.0156,.0312)),1.); } // a grain too fine to see keeps the small number format from leaving steps`,
    });
    this.eyeMat = new THREE.ShaderMaterial({
      uniforms: { tIn: { value: null }, tWas: { value: null }, uExp: { value: 1 }, uRate: { value: 1 }, uNight: U.uNight }, vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D tIn,tWas; uniform float uExp,uRate,uNight; void main(){ float s=0.,w=0.; for(int y=0;y<7;y++) for(int x=0;x<9;x++){ vec2 u=(vec2(x,y)+.5)/vec2(9.,7.); float k=1.-.6*abs(u.x-.5)-.5*abs(u.y-.42); s+=k*log(clamp(dot(texture2D(tIn,u).rgb,vec3(.3,.6,.1)),.01,1.6)); w+=k; }
        float e=mix(clamp(.225/(exp(s/w)*uExp),.82,1.6),1.,uNight); gl_FragColor=vec4(mix(texture2D(tWas,vec2(.5)).r,e,uRate)); }`,
    });
    this.outMat = new THREE.ShaderMaterial({
      uniforms: { tIn: { value: this.lit.texture }, tEye: { value: null }, tGlow: { value: this.bloom.renderTargetsHorizontal[0].texture }, uTexel: { value: new THREE.Vector2() }, uRush: { value: 0 }, uExp: { value: 1 }, uHurt: { value: 0 }, uDrops: { value: 0 }, uFlow: { value: 0 }, uHeat: { value: new THREE.Vector2() }, uTime: U.uTime, uAspect: { value: 1.7 } }, vertexShader: VERT, depthTest: false, depthWrite: false,
      // (12) ACES filmic tone mapping (Stephen Hill's fit of the reference transform)
      fragmentShader: `varying vec2 vUv; uniform sampler2D tIn,tGlow,tEye; uniform float uRush,uExp,uDrops,uFlow,uTime,uAspect; uniform vec2 uTexel,uHeat;
        float hs(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
        // water on the glass: beads that sit, shrink and dry, and bigger ones that run. x and y bend the picture, z darkens the rim
        vec3 beads(vec2 u,float n,float seed,float stay){ vec2 g=u*n,c=floor(g),f=fract(g)-.5; float r=hs(c+seed),t=uTime*(.12+.2*r)/stay+r*9.,k=fract(t),on=step(hs(c+seed+floor(t)*1.7),uDrops*.4); vec2 o=(vec2(hs(c+floor(t)+3.),hs(c+floor(t)+7.))-.5)*.55,d=f-o; float R=(.07+.14*r)*(1.-.55*k)*on,l=length(d*vec2(1.,.86)); float m=smoothstep(R,R*.55,l); return vec3(d/max(R,.01)*m,m*smoothstep(R*.3,R,l)); }
        vec3 runs(vec2 u){ vec2 g=u*vec2(9.,2.2); float c=floor(g.x),r=hs(vec2(c,5.)); g.y+=uTime*(.35+.5*r)+r*7.; float id=floor(g.y),q=hs(vec2(c,id)),on=step(q,uDrops*.4); vec2 f=vec2(fract(g.x)-.5-(q-.5)*.5-.06*sin(u.y*30.+q*9.),fract(g.y)-.2); vec2 d=f*vec2(1.,.55*9./2.2*.45); float m=smoothstep(.13,.06,length(d))*on,tail=smoothstep(.05,.0,abs(f.x))*step(0.,f.y)*smoothstep(.75,.0,f.y)*on*.45; return vec3(d/.13*m+vec2(f.x*8.,0.)*tail,m*.4); }
        vec3 aces(vec3 v){ v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v; vec3 a=v*(v+.0245786)-.000090537,b=v*(.983729*v+.4329510)+.238081; v=a/b;
          return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
        
        void main(){ vec2 d=vUv-.5, uv=vUv; float rim=0.,X=uExp*texture2D(tEye,vec2(.5)).r;
          // hot air over the road makes the distance shimmer
          if(uHeat.x>.01) uv+=vec2(sin(vUv.y*260.-uTime*9.+vUv.x*14.),sin(vUv.x*70.+uTime*6.+vUv.y*150.)*.7)*.00045*uHeat.x*exp(-pow((vUv.y-uHeat.y)*24.,2.));
          if(uDrops>.01){ vec2 a=(vUv-.5)*vec2(uAspect,1.); a-=normalize(a+1e-4)*0.; vec3 w=beads(a,7.,1.,1.)+beads(a+3.,13.,4.,.6)*.8+beads(a+7.,26.,8.,.4)*.5+runs(a)*(1.-uFlow); uv-=w.xy*vec2(.026,.034); rim=w.z; }
          vec3 glow=texture2D(tGlow,uv).rgb,c=(texture2D(tIn,clamp(uv,.001,.999)).rgb+glow)*(1.-rim*.16);
          if(uRush>.01){ float k=uRush*smoothstep(.12,.6,length(d))*.05; for(float i=1.;i<7.;i++) c+=texture2D(tIn,vUv-d*k*i/2.).rgb; c/=7.; }
          c*=1.-.2*pow(length(d)*1.25,2.6);
          // sharpen by how much room there is between the darkest and brightest neighbour, so edges stay clean
          #define SQ(v) ((v)*X/(1.+X*max((v).r,max((v).g,(v).b))))
          vec3 n=SQ((texture2D(tIn,vUv+vec2(0.,uTexel.y)).rgb+glow)),s=SQ((texture2D(tIn,vUv-vec2(0.,uTexel.y)).rgb+glow)),e=SQ((texture2D(tIn,vUv+vec2(uTexel.x,0.)).rgb+glow)),w=SQ((texture2D(tIn,vUv-vec2(uTexel.x,0.)).rgb+glow)); c=SQ(c);
          vec3 lo=min(c,min(min(n,s),min(e,w))),hi=max(c,max(max(n,s),max(e,w))),k=-sqrt(clamp(min(lo,1.-hi)/max(hi,1e-3),0.,1.))*.2*(1.-min(1.,uRush*2.)); c=clamp((c+(n+s+e+w)*k)/(1.+4.*k),0.,.995); c=aces(c/(1.-max(c.r,max(c.g,c.b)))*1.35);
          // grade: a little more contrast and colour
          float l=dot(c,vec3(.3,.6,.1)); c=max(mix(vec3(l),c,1.14),0.); c=mix(c,c*c*(3.-2.*c),.3);
          c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c)); float g=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); gl_FragColor=vec4(c+(g-.5)/255.,1.); }`,
    });
    this.setQuality("medium"); addEventListener("resize", () => this.resize());
  }

  /** Every street lamp's pool of light, painted once into a map of the city seen from above. */
  private lampMap() {
    const l = this.props.lamps, g = new THREE.BufferGeometry(), W = 2048, H = Math.round((W * HALF_Z) / HALF_X), rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
    g.setAttribute("position", new THREE.Float32BufferAttribute(l.flatMap((p) => [p.x / HALF_X, p.z / HALF_Z, p.y > 0.9 ? 1 : 0]), 3));
    const pts = new THREE.Points(g, new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, vertexShader: `varying float vH; void main(){ vH=position.z; gl_Position=vec4(position.xy,0.,1.); gl_PointSize=${((40 / (HALF_X * 2)) * W).toFixed(2)}; }`, fragmentShader: "varying float vH; void main(){ float d=length(gl_PointCoord-.5)*40.; float v=1.5*pow(64./(64.+d*d),1.5)*smoothstep(20.,10.,d); gl_FragColor=vec4(v*(1.-vH),v*vH,0.,1.); }" }));
    pts.frustumCulled = false; const s = new THREE.Scene(); s.add(pts); this.renderer.setRenderTarget(rt); this.renderer.setClearColor(0, 0); this.renderer.clear(); this.renderer.render(s, new THREE.Camera()); this.renderer.setRenderTarget(null); U.tLamp.value = rt.texture;
  }

  /** shimmer of hot air, 0 to 1 */ heat = 0; private ahead = new THREE.Vector3();
  private busy = 0; private rest = 0; /** frame time before the picture was last made smaller */ private before = 0; private calm = 0; private futile = 0;
  /** 0 to 2: how many of the extras that nobody misses are drawn less often */ thrift = 0;
  /**
   * Keeps the game smooth when the computer cannot keep up. Reflections and far trees are eased off first, and the
   * picture is made a little smaller last. If a smaller picture turns out not to be quicker, it goes straight back to sharp.
   */
  adapt(ms: number, dt: number) {
    const SHARP = LEVELS[this.quality].sharp;
    this.futile -= dt; if ((this.rest -= dt) > 0) { if (this.rest < 1.2) this.busy = this.busy * 0.94 + Math.min(ms, 60) * 0.06; return; } this.busy = this.busy * 0.94 + Math.min(ms, 60) * 0.06;
    const size = (v: number) => { this.scale = v; this.rest = 2.4; this.resize(); };
    if (this.before) { const helped = this.busy < this.before * 0.965; this.before = 0; if (!helped) { this.futile = 40; size(Math.min(SHARP, this.scale + 0.07)); return; } }
    if (this.busy > 18.8) { this.calm = 0; if (this.thrift < 2) { this.thrift++; this.rest = 2; } else if (this.scale > SOFT + 0.01 && this.futile <= 0) { this.before = this.busy; size(Math.max(SOFT, this.scale - 0.07)); } }
    else if (this.busy < 17.4 && (this.calm += dt) > 6) { this.calm = 0; if (this.scale < SHARP) size(Math.min(SHARP, this.scale + 0.07)); else if (this.thrift) { this.thrift--; this.rest = 2; } }
  }

  setQuality(q: Level) {
    this.quality = q; this.scale = LEVELS[q].sharp; this.thrift = 0; const l = LEVELS[q]; this.aoMat?.dispose(); this.fogMat?.dispose();
    // (4) ambient occlusion from the depth buffer
    this.aoMat = new THREE.ShaderMaterial({
      uniforms: { ...this.depthU, uScale: { value: 1 }, uAspect: { value: 1 }, uPx: { value: new THREE.Vector2() } }, vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: `${DEPTH} uniform float uScale,uAspect; uniform vec2 uPx; void main(){ vec3 P=viewAt(vUv); if(P.z<-160.){ gl_FragColor=vec4(1.); return; }
        vec3 r=viewAt(vUv+vec2(uPx.x,0.))-P,l=P-viewAt(vUv-vec2(uPx.x,0.)),u=viewAt(vUv+vec2(0.,uPx.y))-P,d=P-viewAt(vUv-vec2(0.,uPx.y)); vec3 N=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(u.z)<abs(d.z)?u:d));
        float R=1.6,rad=min(.16,R*uScale/-P.z),j=dither(),o=0.;
        for(int i=0;i<${l.ao};i++){ float a=(float(i)+j)/${l.ao}.,t=(float(i)*2.399+j*6.283); vec3 v=viewAt(vUv+vec2(cos(t)/uAspect,sin(t))*rad*a)-P; float q=dot(v,v); o+=max(0.,dot(v,N)-.02-.002*-P.z)/(q+.05)*pow(max(0.,1.-q/(R*R)),2.); }
        gl_FragColor=vec4(mix(max(0.,1.-o*1.5/${l.ao}.),1.,smoothstep(80.,160.,-P.z))); }`,
    });
    // (10) haze: walk along each view ray, gathering sunlight between the buildings and lamplight at night
    this.fogMat = new THREE.ShaderMaterial({
      uniforms: { ...this.depthU, ...this.camU, ...U }, vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: `${DEPTH} uniform mat4 uView; uniform vec3 uCam; ${LIGHT_GLSL}
        void main(){ vec3 P=viewAt(vUv); float dist=length(P); bool isSky=texture2D(tDepth,vUv).r>=.99999; vec3 D=normalize((uView*vec4(P,0.)).xyz); float reach=min(dist,420.),T=1.,m=max(0.,dot(D,uSunDir)); vec3 S=vec3(0.);
          float phase=.07+.24*pow(m,6.); vec3 amb=(uHorizon*.55+uZenith*.3)*.9;
          for(int i=0;i<${l.steps};i++){ float f=(float(i)+dither())/${l.steps}.,a=reach*f*f,ds=reach*2.*f/${l.steps}.; vec3 p=uCam+D*a; float n=vnoise3(p*vec3(.04,.09,.04)+vec3(uTime*.1,0.,uTime*.05));
            float den=(.00034+.0011*uRain+.0003*uNight+.0009*uHaze+.0042*uMist*exp(-max(0.,p.y-2.)*.05))*exp(-max(0.,p.y-4.)*.022)*(.5+n); vec3 L=amb+uSunCol*phase*farShadow1(p)+lampLight(p,vec3(0.,1.,0.))*(1.+1.2*uRain); float e=exp(-den*ds); S+=T*(1.-e)*L; T*=e; }
          if(!isSky){ float k=1.-exp(-max(0.,dist-60.)*(.00011+.0008*uRain+.0001*uCloud+.0013*uHaze+.0016*uMist)); vec3 h=normalize(vec3(D.x,max(D.y,.02),D.z)); S+=T*k*mix(skyBase(h),uHorizon,.4)*.9; T*=1.-k; } gl_FragColor=vec4(S,T); }`,
    });
    this.main.dispose(); this.main.samples = l.msaa; this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; this.sun.shadow.mapSize.set(l.shadow, l.shadow); this.resize();
  }
  resize() {
    const l = LEVELS[this.quality]; const full = Math.min(devicePixelRatio, l.ratio);
    this.renderer.setPixelRatio(full); this.renderer.setSize(innerWidth, innerHeight, false);
    const o = this.renderer.getDrawingBufferSize(new THREE.Vector2()), s = o.clone().multiplyScalar(this.scale).round(); this.height = s.y; const hw = Math.max(1, s.x >> 1), hh = Math.max(1, s.y >> 1);
    this.main.setSize(s.x, s.y); this.lit.setSize(s.x, s.y); for (const p of this.past) p.setSize(o.x, o.y); this.taaMat.uniforms.uPx.value.set(1 / s.x, 1 / s.y); if (this.outW !== o.x || this.outH !== o.y) this.cut = true; this.outW = o.x; this.outH = o.y; this.aoRT.setSize(hw, hh); this.fogRT.setSize(hw, hh); this.mirror.setSize(Math.max(64, Math.round(s.x * l.mirror)), Math.max(64, Math.round(s.y * l.mirror)));
    this.bloom.setSize(hw, hh); /* (11) */ this.outMat.uniforms.uTexel.value.set(1 / o.x, 1 / o.y);
    this.mixMat.uniforms.uPx.value.set(1 / hw, 1 / hh); this.aoMat.uniforms.uPx.value.set(1 / s.x, 1 / s.y); this.outMat.uniforms.uAspect.value = innerWidth / innerHeight; this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
  }

  /** Shadows of buildings over a wide area. They hardly change, so they are only redrawn now and then. */
  private farShadows(focus: THREE.Vector3) {
    if (focus.distanceTo(this.farAt) < 90 && this.farSun.distanceTo(U.uSunDir.value) < 0.012) return;
    const d = U.uSunDir.value, c = this.farCam; this.farAt.copy(focus); this.farSun.copy(d);
    c.up.set(0, 0, 1); c.position.copy(focus).setY(0).addScaledVector(d, 1500); c.lookAt(focus.x, 0, focus.z); c.updateMatrixWorld();
    U.uFarM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const s = this.scene, u = this.ground.userData as { solid: Set<THREE.Object3D> }, hidden = s.children.filter((o) => o !== this.city.group && o !== this.ground && o.visible && !(o as THREE.Light).isLight /* without its lights the scene would need other shadow programs, built on the spot */), flat = this.ground.children.filter((o) => !u.solid.has(o));
    for (const o of [...hidden, ...flat]) o.visible = false; s.overrideMaterial = this.city.shadowMaterial;
    const auto = this.renderer.shadowMap.enabled; this.renderer.shadowMap.enabled = false; this.renderer.setRenderTarget(this.farRT); this.renderer.clear(); this.renderer.render(s, c); this.renderer.shadowMap.enabled = auto;
    s.overrideMaterial = null; for (const o of [...hidden, ...flat]) o.visible = true;
  }
  /** (7) The scene mirrored in the ground, for puddles and wet tarmac. */
  private reflect(y: number) {
    const cam = this.camera, v = this.mirrorCam; U.uMirrorY.value = y; U.uMirrorOn.value = cam.position.y > y + 0.1 ? 1 : 0; if (!U.uMirrorOn.value) return;
    const flip = (p: THREE.Vector3) => p.setY(2 * y - p.y), look = flip(cam.getWorldDirection(new THREE.Vector3()).add(cam.position)); v.position.copy(cam.position); flip(v.position);
    v.up.set(0, 1, 0).applyQuaternion(cam.quaternion); v.up.y *= -1; v.lookAt(look); v.updateMatrixWorld(); v.projectionMatrix.copy(cam.projectionMatrix);
    U.uMirrorM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y).applyMatrix4(v.matrixWorldInverse), c = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), e = v.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); c.multiplyScalar(2 / c.dot(q)); e[2] = c.x; e[6] = c.y; e[10] = c.z + 1 - 0.003; e[14] = c.w; v.projectionMatrixInverse.copy(v.projectionMatrix).invert();
    const flat = this.ground.children.filter((o) => !(this.ground.userData as { con: Set<THREE.Object3D> }).con.has(o)); for (const o of flat) o.visible = false;
    this.dome.position.copy(v.position); this.dome.updateMatrixWorld(); const auto = this.renderer.shadowMap.needsUpdate; this.renderer.shadowMap.needsUpdate = false; /* the last shadows will do, and the real view draws its own */ this.renderer.setRenderTarget(this.mirror); this.renderer.render(this.scene, v); this.renderer.shadowMap.needsUpdate = auto; for (const o of flat) o.visible = true;
  }

  /** The street round the car, for the reflections on its paint: one side of the cube at a time. */
  private mirrorStreet(focus: THREE.Vector3) {
    LIVE.tLive.value = this.live.texture; LIVE.uLive.value = this.shiny ? 1 : 0; if (!this.shiny) { this.side = 0; return; }
    const first = this.tick === 0, r = this.renderer, c = this.liveCam; this.tick++; c.position.copy(focus).setY(focus.y + 0.9); if (c.coordinateSystem !== r.coordinateSystem) { c.coordinateSystem = r.coordinateSystem; c.updateCoordinateSystem(); } c.updateMatrixWorld(true);
    const was = this.shiny.visible, halo = this.props.halo.visible; this.shiny.visible = false; this.props.halo.visible = false; this.dome.position.copy(c.position); this.dome.updateMatrixWorld(); const on = U.uMirrorOn.value; U.uMirrorOn.value = 0;
    const auto = r.shadowMap.needsUpdate; r.shadowMap.needsUpdate = false; LIVE.tLive.value = null; // other cars must not read the picture while it is being painted
    for (let k = first ? 6 : 1; k > 0; k--) { this.live.texture.generateMipmaps = this.side === 5; r.setRenderTarget(this.live, this.side); r.render(this.scene, c.children[this.side] as THREE.PerspectiveCamera); this.side = (this.side + 1) % 6; }
    LIVE.tLive.value = this.live.texture; r.shadowMap.needsUpdate = auto; U.uMirrorOn.value = on; this.shiny.visible = was; this.props.halo.visible = halo;
  }

  /**
   * Gets everything ready that is not on screen yet, such as police cars, rain and speed traps. Without this, the game
   * stops for a moment when each of them is first seen. `spares` stay in the scene, hidden, so their materials are kept.
   */
  async warm(spares: THREE.Object3D[]) {
    const r = this.renderer, s = this.scene; for (const o of spares) { o.visible = false; s.add(o); }
    r.setRenderTarget(this.main); const built = r.compileAsync(s, this.camera); r.setRenderTarget(null); await built;
    // and drawn once, into a picture that the next frame paints over
    const hidden: THREE.Object3D[] = [], culled: THREE.Object3D[] = []; s.traverse((o) => { if (!o.visible && !(o as THREE.Light).isLight) { hidden.push(o); o.visible = true; } }); for (const o of spares) o.traverse((c) => { if (c.frustumCulled) { culled.push(c); c.frustumCulled = false; } });
    s.updateMatrixWorld(); r.shadowMap.needsUpdate = true; /* their shadows too */ r.setRenderTarget(this.main); r.render(s, this.camera); r.setRenderTarget(null); for (const o of hidden) o.visible = false; for (const o of culled) o.frustumCulled = true;
  }

  render(time: number, focus: THREE.Vector3) {
    const r = this.renderer, cam = this.camera, l = LEVELS[this.quality]; r.info.reset(); U.uTime.value = time % 3600; cam.updateMatrixWorld();
    // a new place inside the pixel every frame
    const k0 = (this.frame++ % 16) + 1, halton = (n: number, b: number) => { let f = 1, v = 0; while (n) { f /= b; v += f * (n % b); n = Math.floor(n / b); } return v - 0.5; }, jx = halton(k0, 2), jy = halton(k0, 3); this.taaMat.uniforms.uJit.value.set(jx, -jy); cam.setViewOffset(this.main.width, this.main.height, jx, jy, this.main.width, this.main.height);
    if (cam.position.distanceTo(this.lastAt) > 9) this.cut = true; this.lastAt.copy(cam.position);
    const sun = U.uSunDir.value, key = `${sun.x.toFixed(2)},${U.uNight.value.toFixed(1)},${U.uCloud.value.toFixed(1)},${U.uHaze.value.toFixed(1)},${U.uMist.value.toFixed(1)},${U.uDiscDir.value.x.toFixed(2)}`;
    if (key !== this.envKey) { this.envKey = key; const old = this.envRT; this.envRT = this.pm.fromScene(this.envScene, 0.01, 0.1, 5000, { size: 128 }); this.scene.environment = this.envRT.texture; old?.dispose(); }
    this.sun.color.copy(U.uSunCol.value); this.sun.intensity = 1; this.scene.environmentIntensity = 1.5 - 0.5 * U.uNight.value; this.props.update(cam.position.x, cam.position.z, l.reach * (1 - 0.14 * this.thrift)); this.city.update(cam.position.x, cam.position.z);
    if (this.lanes.distanceTo(cam.position) > 50) { this.lanes.copy(cam.position); for (const o of (this.ground.userData as { small: THREE.BatchedMesh[] }).small) within(o, cam.position.x, cam.position.z, 650); } // small streets and kerbs far off are hidden by everything in front of them
    (this.props.halo.material as THREE.ShaderMaterial).uniforms.uH.value = this.height;
    // move the near shadow area in whole texels, otherwise edges shimmer
    const texel = 120 / l.shadow, right = new THREE.Vector3().crossVectors(sun, new THREE.Vector3(0, 0, 1)).normalize(), up = new THREE.Vector3().crossVectors(right, sun), snap = (a: THREE.Vector3) => Math.round(focus.dot(a) / texel) * texel;
    const t = this.sun.target.position.copy(right).multiplyScalar(snap(right)).addScaledVector(up, snap(up)).addScaledVector(sun, focus.dot(sun)); this.sun.position.copy(t).addScaledVector(sun, 130); this.dome.position.copy(cam.position); this.scene.updateMatrixWorld(); this.farShadows(focus);
    r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true; // the wet road's mirror keeps its own viewpoint and the car's reflections are soft, so they take turns: never both in one frame
    const every = (U.uWet.value > 0.6 ? 2 : 4) + 2 * this.thrift, turn = this.frame % every; if (turn === 0 || this.cut) this.reflect(focus.y); if (turn === every >> 1 || !this.shiny || !this.tick) this.mirrorStreet(focus);
    this.dome.position.copy(cam.position); this.dome.updateMatrixWorld(); r.setRenderTarget(this.main); r.render(this.scene, cam);
    this.depthU.uInvProj.value.copy(cam.projectionMatrixInverse); this.camU.uView.value.copy(cam.matrixWorld); this.camU.uCam.value.copy(cam.position);
    this.aoMat.uniforms.uScale.value = cam.projectionMatrix.elements[5] * 0.5; this.aoMat.uniforms.uAspect.value = cam.aspect;
    this.pass(this.aoMat, this.aoRT); this.pass(this.fogMat, this.fogRT); this.pass(this.mixMat, this.lit);
    const tu = this.taaMat.uniforms, from = this.past[this.turn], to = this.past[(this.turn ^= 1)]; tu.tWas.value = from.texture; tu.uKeep.value = this.cut ? 0 : 0.9; this.eyeMat.uniforms.uRate.value = this.cut ? 1 : 0.035; this.cut = false; tu.uBack.value.multiplyMatrices(this.lastView, cam.matrixWorld); const own = this.shiny?.matrixWorld ?? this.lastCar; tu.uCarIn.value.copy(own).invert().multiply(cam.matrixWorld); tu.uCarBack.value.multiplyMatrices(this.lastView, this.lastCar).multiply(tu.uCarIn.value); this.lastCar.copy(own); this.follow(tu); this.pass(this.taaMat, to);
    cam.clearViewOffset(); this.lastView.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.outMat.uniforms.tIn.value = to.texture; this.bloom.render(r, to, to, 0, false);
    this.outMat.uniforms.uRush.value = this.rush; this.outMat.uniforms.uDrops.value = this.drops; cam.getWorldDirection(this.ahead); this.outMat.uniforms.uHeat.value.set(this.heat, 0.485 - (0.5 * this.ahead.y) / Math.max(0.1, Math.hypot(this.ahead.x, this.ahead.z)) / Math.tan((cam.fov * Math.PI) / 360)); this.outMat.uniforms.uFlow.value = this.flow; this.outMat.uniforms.uExp.value = exposure * (1 + this.flash); const ey = this.eyeMat.uniforms, now = this.eyes[this.turn]; ey.tIn.value = to.texture; ey.tWas.value = this.eyes[this.turn ^ 1].texture; ey.uExp.value = exposure; this.pass(this.eyeMat, now); this.outMat.uniforms.tEye.value = now.texture; this.pass(this.outMat, null);
  }
  /** the cars driving near the player, so that the smoothing step can follow them instead of smearing their edges */
  movers: { x: number; y?: number; z: number; h: number; vx: number; vz: number }[] = []; private wasAt = new WeakMap<object, THREE.Matrix4>(); private m1 = new THREE.Matrix4();
  private follow(u: Record<string, THREE.IUniform>) {
    const c = this.camera.position, d = this.camera.getWorldDirection(this.ahead), near: { k: number; now: THREE.Matrix4; was: THREE.Matrix4 }[] = [];
    for (const o of this.movers) {
      const dx = o.x - c.x, dz = o.z - c.z, k = dx * dx + dz * dz; if (k > 6400) { this.wasAt.delete(o); continue; }
      const now = new THREE.Matrix4().makeRotationY(o.h).setPosition(o.x, o.y ?? 0, o.z), was = this.wasAt.get(o); this.wasAt.set(o, now);
      if (was && dx * d.x + dz * d.z > -3 && o.vx * o.vx + o.vz * o.vz > 0.2) near.push({ k, now, was });
    }
    near.sort((a, b) => a.k - b.k).length = Math.min(4, near.length); u.uMovers.value = near.length;
    near.forEach((o, i) => { const into = (u.uMovIn.value as THREE.Matrix4[])[i].copy(o.now).invert().multiply(this.camera.matrixWorld); (u.uMovBack.value as THREE.Matrix4[])[i].copy(this.m1.multiplyMatrices(this.lastView, o.was)).multiply(into); });
  }
  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) { this.quad.material = m; this.renderer.setRenderTarget(to); this.quad.render(this.renderer); }
}
