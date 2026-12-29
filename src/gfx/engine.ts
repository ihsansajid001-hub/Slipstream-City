import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { at, LENGTH } from "../../shared/track.ts";
import { LAMPS, NOISE } from "./glsl.ts";
import { MOON, shared } from "./patch.ts";
import { buildWorld, lampColor, LAMP_GAP, lampPos, skyMaterial } from "./world.ts";

export type Quality = "high" | "medium" | "low";
const LEVELS = {
  high: { ratio: 1.5, msaa: 4, reflect: 0.5, shadow: 2048, steps: 16, ao: 12 },
  medium: { ratio: 1, msaa: 2, reflect: 0.36, shadow: 1024, steps: 10, ao: 8 },
  low: { ratio: 0.8, msaa: 2, reflect: 0.25, shadow: 1024, steps: 6, ao: 5 },
};

const VERT = "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }";
const DEPTH = /* glsl */ `varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 uInvProj;
vec3 viewAt(vec2 uv){ vec4 p=uInvProj*vec4(vec3(uv,texture2D(tDepth,uv).r)*2.-1.,1.); return p.xyz/p.w; }
float dither(){ vec2 p=mod(floor(gl_FragCoord.xy),4.); return (mod(p.x*4.+p.y*5.,16.)+.5)/16.; }`;

const half = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });

export class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.3, 1400);
  headlight = new THREE.SpotLight(0xdfeaff, 260, 75, 0.5, 0.7, 1.7);
  quality: Quality = "high";
  rush = 0; // 0..1 speed blur
  private moon = new THREE.DirectionalLight(0xa9c8ff, 1.5);
  private world: ReturnType<typeof buildWorld>;
  private main = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  private lit = half(); private aoRT = half(); private fogRT = half();
  private mirror = { road: this.mirrorTarget(), sea: this.mirrorTarget() };
  private mirrorCam = new THREE.PerspectiveCamera();
  private refl = {
    tRoad: { value: this.mirror.road.texture }, uRoadM: { value: new THREE.Matrix4() }, uRoadP: { value: new THREE.Vector3() }, uRoadN: { value: new THREE.Vector3(0, 1, 0) },
    tSea: { value: this.mirror.sea.texture }, uSeaM: { value: new THREE.Matrix4() },
  };
  private quad = new FullScreenQuad();
  private bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.6, 1.0);
  private frame = 0;
  private depthU = { tDepth: { value: null as THREE.Texture | null }, uInvProj: { value: new THREE.Matrix4() } };
  private camU = { uView: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() } };
  private aoMat!: THREE.ShaderMaterial; private fogMat!: THREE.ShaderMaterial;
  private mixMat: THREE.ShaderMaterial; private outMat: THREE.ShaderMaterial;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.NoToneMapping; // done in the last pass
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // (5) soft edges
    this.renderer.info.autoReset = false;
    this.main.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.depthU.tDepth.value = this.main.depthTexture;

    this.world = buildWorld(this.refl);
    this.scene.add(this.world.group, this.moon, this.moon.target, new THREE.HemisphereLight(0x5b7fb5, 0x1c2430, 0.55), this.headlight, this.headlight.target);
    this.moon.castShadow = true;
    const c = this.moon.shadow.camera; c.left = c.bottom = -75; c.right = c.top = 75; c.near = 1; c.far = 320;
    this.moon.shadow.bias = -0.0006; this.moon.shadow.normalBias = 0.06; this.moon.shadow.radius = 3.5;

    // surroundings for glossy surfaces: the night sky plus a few long neon tubes
    const env = new THREE.Scene(), pm = new THREE.PMREMGenerator(this.renderer);
    env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMaterial()));
    for (const [i, x] of [-14, 14, -26, 26].entries()) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 50), new THREE.MeshBasicMaterial({ color: lampColor(i * 6).clone().multiplyScalar(9) })); m.position.set(x, 11, 0); env.add(m); }
    this.scene.environment = pm.fromScene(env, 0.02).texture; this.scene.environmentIntensity = 0.75;
    pm.dispose();

    this.mixMat = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: this.main.texture }, tAO: { value: this.aoRT.texture }, tFog: { value: this.fogRT.texture }, uPx: { value: new THREE.Vector2() } }, vertexShader: VERT, depthTest: false, depthWrite: false,
      // four bilinear taps cover the 4x4 dither pattern, which cancels its noise
      fragmentShader: `varying vec2 vUv; uniform sampler2D tScene,tAO,tFog; uniform vec2 uPx;
        vec4 soft(sampler2D t){ vec2 b=floor(vUv/uPx+.5)*uPx; return .25*(texture2D(t,b-uPx)+texture2D(t,b+uPx*vec2(1.,-1.))+texture2D(t,b+uPx*vec2(-1.,1.))+texture2D(t,b+uPx)); }
        void main(){ vec3 c=min(max(texture2D(tScene,vUv).rgb,0.),vec3(40.)); float ao=soft(tAO).r; vec4 f=soft(tFog);
          c*=mix(ao,1.,smoothstep(.5,1.6,max(c.r,max(c.g,c.b)))); gl_FragColor=vec4(c*f.a+f.rgb,1.); }`,
    });
    this.outMat = new THREE.ShaderMaterial({
      uniforms: { tIn: { value: this.lit.texture }, uRush: { value: 0 }, uTime: shared.uTime }, vertexShader: VERT, depthTest: false, depthWrite: false,
      // (12) ACES filmic tone mapping (Stephen Hill's fit of the reference transform)
      fragmentShader: `varying vec2 vUv; uniform sampler2D tIn; uniform float uRush,uTime;
        vec3 aces(vec3 v){ v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v;
          vec3 a=v*(v+.0245786)-.000090537,b=v*(.983729*v+.4329510)+.238081; v=a/b;
          return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
        void main(){ vec2 d=vUv-.5; vec3 c=texture2D(tIn,vUv).rgb;
          if(uRush>.01){ float k=uRush*smoothstep(.12,.6,length(d))*.055; for(float i=1.;i<7.;i++) c+=texture2D(tIn,vUv-d*k*i/2.).rgb; c/=7.; }
          c*=1.-.55*pow(length(d)*1.25,2.6); c=aces(pow(c*1.62,vec3(1.1)));
          c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));
          float g=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); gl_FragColor=vec4(c+(g-.5)/255.,1.); }`,
    });
    this.setQuality("high");
    addEventListener("resize", () => this.resize());
  }

  private mirrorTarget() { return new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); }

  setQuality(q: Quality) {
    this.quality = q;
    const l = LEVELS[q];
    this.aoMat?.dispose(); this.fogMat?.dispose();
    // (4) ambient occlusion from the depth buffer
    this.aoMat = new THREE.ShaderMaterial({
      uniforms: { ...this.depthU, uScale: { value: 1 }, uAspect: { value: 1 }, uPx: { value: new THREE.Vector2() } }, vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: `${DEPTH} uniform float uScale,uAspect; uniform vec2 uPx; void main(){
        vec3 P=viewAt(vUv); if(P.z<-140.){ gl_FragColor=vec4(1.); return; }
        vec3 r=viewAt(vUv+vec2(uPx.x,0.))-P,l=P-viewAt(vUv-vec2(uPx.x,0.)),u=viewAt(vUv+vec2(0.,uPx.y))-P,d=P-viewAt(vUv-vec2(0.,uPx.y));
        vec3 N=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(u.z)<abs(d.z)?u:d));
        float R=1.3,rad=min(.16,R*uScale/-P.z),j=dither(),o=0.;
        for(int i=0;i<${l.ao};i++){ float a=(float(i)+j)/${l.ao}.,t=(float(i)*2.399+j*6.283); vec3 v=viewAt(vUv+vec2(cos(t)/uAspect,sin(t))*rad*a)-P; float q=dot(v,v);
          o+=max(0.,dot(v,N)-.02-.0015*-P.z)/(q+.05)*pow(max(0.,1.-q/(R*R)),2.); }
        float ao=max(.0,1.-o*1.5/${l.ao}.); gl_FragColor=vec4(mix(ao,1.,smoothstep(70.,140.,-P.z))); }`,
    });
    // (10) fog: walk along each view ray, gathering light from the lamps and the noise-shaped mist
    this.fogMat = new THREE.ShaderMaterial({
      uniforms: { ...this.depthU, ...this.camU, ...shared }, vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: `${DEPTH} uniform mat4 uView; uniform vec3 uCam,uMoonDir,uMoonCol; uniform float uTime,uRain; uniform vec3 uLampP[${LAMPS}],uLampC[${LAMPS}]; ${NOISE}
        void main(){ vec3 P=viewAt(vUv); float dist=length(P); bool isSky=texture2D(tDepth,vUv).r>=.99999; vec3 D=normalize((uView*vec4(P,0.)).xyz);
          float under=smoothstep(.4,-1.2,uCam.y), reach=min(dist,150.), T=1.; vec3 S=vec3(0.); float m=max(0.,dot(D,uMoonDir)), a0=0.;
          for(int i=0;i<${l.steps};i++){ float f=(float(i)+dither())/${l.steps}., a=reach*f*f, ds=reach*(2.*f)/${l.steps}.; vec3 p=uCam+D*a;
            float n=vnoise3(p*vec3(.055,.12,.055)+vec3(uTime*.12,0.,uTime*.05));
            float den=mix(.0066*exp(-max(0.,p.y-3.)*.11)*smoothstep(.25,.8,n)*(2.+1.6*uRain),.0065,under);
            vec3 L=mix(vec3(.10,.15,.23)+uMoonCol*pow(m,8.)*.5,vec3(.015,.11,.14),under);
            if(under>.01){ vec2 q=p.xz-p.y*uMoonDir.xz/uMoonDir.y; float sh=vnoise(q*.38+uTime*.25)*vnoise(q*.23-uTime*.2); L+=under*vec3(.12,.7,.8)*smoothstep(.28,.62,sh)*1.5*exp(p.y*.05); }
            for(int k=0;k<${LAMPS};k++){ vec3 v=uLampP[k]-p; L+=uLampC[k]*5.5/(dot(v,v)+5.); }
            float e=exp(-den*ds); S+=T*(1.-e)*L; T*=e; }
          float far=isSky?mix(0.,1.,under):1.-exp(-max(0.,dist-20.)*mix(.0019+.0013*uRain,.014,under));
          vec3 haze=mix(mix(vec3(.05,.095,.15),vec3(.13,.09,.13),smoothstep(.2,-1.,D.z)*.6),vec3(.008,.075,.10),under);
          S+=T*far*haze; T*=1.-far; gl_FragColor=vec4(S,T); }`,
    });
    this.main.dispose(); this.main.samples = l.msaa;
    this.moon.shadow.map?.dispose(); this.moon.shadow.map = null; this.moon.shadow.mapSize.set(l.shadow, l.shadow);
    this.resize();
  }

  resize() {
    const l = LEVELS[this.quality], w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, l.ratio));
    this.renderer.setSize(w, h, false);
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2()), hw = Math.max(1, s.x >> 1), hh = Math.max(1, s.y >> 1);
    this.main.setSize(s.x, s.y); this.lit.setSize(s.x, s.y); this.aoRT.setSize(hw, hh); this.fogRT.setSize(hw, hh);
    for (const m of Object.values(this.mirror)) m.setSize(Math.max(64, Math.round(s.x * l.reflect)), Math.max(64, Math.round(s.y * l.reflect)));
    this.bloom.setSize(s.x, s.y); // (11)
    this.mixMat.uniforms.uPx.value.set(1 / hw, 1 / hh); this.aoMat.uniforms.uPx.value.set(1 / s.x, 1 / s.y);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /** Renders the scene mirrored in a plane, for the wet road or the sea. */
  private reflect(target: THREE.WebGLRenderTarget, matrix: THREE.Matrix4, point: THREE.Vector3, normal: THREE.Vector3) {
    const cam = this.camera, v = this.mirrorCam, pos = cam.position.clone();
    if (pos.clone().sub(point).dot(normal) <= 0.05) return;
    const flip = (p: THREE.Vector3) => p.addScaledVector(normal, -2 * p.clone().sub(point).dot(normal));
    const look = flip(cam.getWorldDirection(new THREE.Vector3()).add(pos));
    v.position.copy(flip(pos));
    v.up.set(0, 1, 0).applyQuaternion(cam.quaternion).reflect(normal); v.lookAt(look);
    v.updateMatrixWorld(); v.projectionMatrix.copy(cam.projectionMatrix);
    matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    // tilt the near plane onto the mirror so nothing behind it shows
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, point).applyMatrix4(v.matrixWorldInverse);
    const c = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), e = v.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    c.multiplyScalar(2 / c.dot(q));
    e[2] = c.x; e[6] = c.y; e[10] = c.z + 1 - 0.003; e[14] = c.w;
    v.projectionMatrixInverse.copy(v.projectionMatrix).invert();
    const w = this.world, hide = [w.road, w.sea, w.glass];
    hide.forEach((o) => (o.visible = false));
    w.dome.position.copy(v.position); w.dome.updateMatrixWorld();
    this.renderer.setRenderTarget(target); this.renderer.render(this.scene, v);
    hide.forEach((o) => (o.visible = true));
  }

  /** `s` is how far round the track the action is, `focus` where the shadows should be sharpest. */
  render(time: number, s: number, focus: THREE.Vector3) {
    const r = this.renderer, cam = this.camera;
    r.info.reset(); this.frame++;
    shared.uTime.value = time % 3600;
    cam.updateMatrixWorld();

    // light everything near the car from the six closest lamps, fading at both ends so none pops in
    const f = s / LAMP_GAP, first = Math.floor(f) - 1;
    for (let k = 0; k < LAMPS; k++) {
      const i = first + k, d = i - f, fade = Math.min(1, Math.max(0, d + 2), Math.max(0, LAMPS - 1 - d - 1));
      lampPos(i, shared.uLampP.value[k]);
      const c = lampColor(i); shared.uLampC.value[k].set(c.r, c.g, c.b).multiplyScalar(1.5 * fade);
    }
    // move the shadow area in whole texels, otherwise edges shimmer
    const texel = 150 / this.moon.shadow.mapSize.x, right = new THREE.Vector3().crossVectors(MOON, new THREE.Vector3(0, 1, 0)).normalize(), up = new THREE.Vector3().crossVectors(right, MOON);
    const snap = (a: THREE.Vector3) => Math.round(focus.dot(a) / texel) * texel;
    const t = this.moon.target.position.copy(right).multiplyScalar(snap(right)).addScaledVector(up, snap(up)).addScaledVector(MOON, focus.dot(MOON));
    this.moon.position.copy(t).addScaledVector(MOON, 160);

    r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true; // once per frame, by the first render
    const under = cam.position.y < 0;
    if (under || this.frame % 2) {
      const p = at(((s % LENGTH) + LENGTH) % LENGTH), n = new THREE.Vector3(-p.tx * p.ty, 1, -p.tz * p.ty).normalize();
      this.refl.uRoadP.value.set(p.x, p.y, p.z); this.refl.uRoadN.value.copy(n);
      this.reflect(this.mirror.road, this.refl.uRoadM.value, this.refl.uRoadP.value, n);
    } else this.reflect(this.mirror.sea, this.refl.uSeaM.value, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));

    this.world.dome.position.copy(cam.position);
    r.setRenderTarget(this.main); r.render(this.scene, cam);

    this.depthU.uInvProj.value.copy(cam.projectionMatrixInverse);
    this.camU.uView.value.copy(cam.matrixWorld); this.camU.uCam.value.copy(cam.position);
    this.aoMat.uniforms.uScale.value = cam.projectionMatrix.elements[5] * 0.5; this.aoMat.uniforms.uAspect.value = cam.aspect;
    this.pass(this.aoMat, this.aoRT); this.pass(this.fogMat, this.fogRT); this.pass(this.mixMat, this.lit);
    this.bloom.render(r, this.lit, this.lit, 0, false);
    this.outMat.uniforms.uRush.value = this.rush;
    this.pass(this.outMat, null);
  }
  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) { this.quad.material = m; this.renderer.setRenderTarget(to); this.quad.render(this.renderer); }
}
