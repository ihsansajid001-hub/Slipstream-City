// Rain that streaks with your speed, drops that burst on the road, and the smoke, spray and sparks cars throw up.
import * as THREE from "three";
import { LIGHT_GLSL, U } from "./light.ts";

const STREAKS = 6500, SPLASHES = 1500;
const HEAD = `${LIGHT_GLSL} float h11(float n){ return fract(sin(n*127.1)*43758.5453); }`;
/** Thin threads of water in a box round the camera. Each is as long as the drop travels, seen from the car, while a shutter is open. */
export class Rain extends THREE.Group {
  private eye = { value: new THREE.Vector3() }; private move = { value: new THREE.Vector3() }; private amount = { value: 0 }; private road = { value: 0 }; private px = { value: 0.001 }; private last = new THREE.Vector3(); private dir = new THREE.Vector3();
  constructor() {
    super(); const g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]), 3)); g.setIndex([0, 1, 2, 2, 1, 3]);
    g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(Float32Array.from({ length: STREAKS * 4 }, () => Math.random()), 4)); g.instanceCount = STREAKS;
    const uniforms = { ...U, uEye: this.eye, uMove: this.move, uAmount: this.amount, uRoad: this.road, uPx: this.px }, common = { transparent: true, depthWrite: false, uniforms };
    const streaks = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...common, vertexShader: `attribute vec4 aSeed; uniform vec3 uEye,uMove; uniform float uAmount,uPx; varying vec2 vU; varying vec3 vC; varying float vA; ${HEAD}
      void main(){ vec3 box=vec3(30.,14.,30.); float fast=7.5+aSeed.w*3.; vec3 fall=vec3(1.1+.5*sin(uTime*.4),-fast,.6);
        vec3 p=mod(aSeed.xyz*box+vec3(fall.x*uTime,-fast*uTime,fall.z*uTime)-uEye,box)-box*.5+uEye, rel=fall-uMove, tail=rel*.021; float d=distance(p,uEye);
        vec3 a=p, b=p-tail, side=normalize(cross(b-a,p-uEye)); float w=max(.0016,d*uPx*.55); vec3 q=mix(a,b,position.y)+side*position.x*w;
        vU=vec2(position.x,position.y); vA=step(aSeed.w,uAmount*1.05)*smoothstep(.7,2.,d)*smoothstep(15.,9.,d)*min(1.,.0016/(d*uPx*.55))*step(.0,q.y);
        vC=uHorizon*.85+uZenith*.25+uSunCol*.03+lampLight(p,vec3(0.,1.,0.))*2.2; gl_Position=projectionMatrix*viewMatrix*vec4(q,1.); }`,
      fragmentShader: "varying vec2 vU; varying vec3 vC; varying float vA; void main(){ float e=(1.-vU.x*vU.x)*smoothstep(0.,.15,vU.y)*smoothstep(1.,.3,vU.y); gl_FragColor=vec4(vC,e*vA*.75); }" }));
    const s = new THREE.BufferGeometry(); s.setAttribute("position", new THREE.BufferAttribute(Float32Array.from({ length: SPLASHES * 3 }, () => Math.random()), 3));
    const splash = new THREE.Points(s, new THREE.ShaderMaterial({ ...common, vertexShader: `uniform vec3 uEye; uniform float uAmount,uRoad,uPx; varying float vT,vA; varying vec3 vC; ${HEAD}
      void main(){ float life=.22+position.z*.12, t=uTime/life+position.x*40., n=floor(t); vT=fract(t); vec2 r=vec2(h11(n+position.x*913.),h11(n*1.7+position.y*577.))*24.; vec2 p=mod(r-uEye.xz,24.)-12.+uEye.xz; vec3 w=vec3(p.x,uRoad+.03,p.y);
        float d=distance(w,uEye); vA=step(position.z,uAmount)*smoothstep(13.,6.,d)*smoothstep(1.,2.5,d); vC=uHorizon*.8+uZenith*.2+lampLight(w,vec3(0.,1.,0.))*1.6; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); gl_PointSize=min(40.,.13/(d*uPx)); }`,
      // a small crown that spreads and falls
      fragmentShader: "varying float vT,vA; varying vec3 vC; void main(){ vec2 p=gl_PointCoord*2.-1.; p.y=-p.y; float r=.25+.7*vT, ring=smoothstep(.16,.0,abs(length(p*vec2(1.,3.))-r))*(1.-vT), jet=0.; for(float i=-1.;i<2.;i++){ vec2 q=p-vec2(i*r*.8,(1.6*vT-1.9*vT*vT)*(1.2-.3*abs(i))); jet+=smoothstep(.13,.02,length(q)); } gl_FragColor=vec4(vC,min(1.,ring*.5+jet*.7*(1.-vT))*vA*.6); }" }));
    for (const o of [streaks, splash]) { o.frustumCulled = false; o.renderOrder = 12; this.add(o); } this.visible = false;
  }
  /** `y` is the height of the road. */
  update(rain: number, cam: THREE.PerspectiveCamera, y: number, height: number, dt: number) {
    this.visible = rain > 0.04 && cam.position.y < 60; if (dt > 0) { this.dir.subVectors(cam.position, this.last).divideScalar(dt); if (this.dir.length() < 130) this.move.value.lerp(this.dir, 0.35); } this.last.copy(cam.position);
    this.eye.value.copy(cam.position); this.amount.value = rain; this.road.value = y; this.px.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / Math.max(1, height);
  }
}

export type Puff = "smoke" | "spray" | "steam" | "dust" | "spark";
//                     start, growth, seconds, strength, falls
const PUFFS: Record<Puff, number[]> = { smoke: [0.5, 3.4, 1.5, 0.3, -0.5], spray: [0.35, 3.2, 0.75, 0.2, 2.4], steam: [0.3, 2.2, 1.6, 0.5, -1.2], dust: [0.5, 3, 1.1, 0.35, 0.3], spark: [0.05, 0, 0.55, 1, 12] };
const KINDS: Puff[] = ["smoke", "spray", "steam", "dust", "spark"];
export class Smoke extends THREE.Points {
  private n = 0; private vel: Float32Array; private size: number; private uH: { value: number };
  constructor(size = 520) {
    const uH = { value: 800 }, g = new THREE.BufferGeometry(); for (const [k, n] of [["position", 3], ["aLife", 1], ["aKind", 1]] as const) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(size * n), n));
    super(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { ...U, uH },
      vertexShader: `attribute float aLife,aKind; varying float vL,vK,vR; varying vec3 vC; uniform float uH; ${LIGHT_GLSL} void main(){ vL=aLife; vK=aKind; vR=float(gl_VertexID)*1.7; float t=1.-aLife; vec2 s=aKind<.5?vec2(.5,3.4):aKind<1.5?vec2(.35,3.2):aKind<2.5?vec2(.3,2.2):aKind<3.5?vec2(.5,3.):vec2(.05,0.);
        vC=(uHorizon*.75+uZenith*.3+uSunCol*.16*max(.2,uSunDir.y))*(aKind>1.5&&aKind<2.5?.3:1.)*(aKind>2.5?vec3(.6,.55,.48):vec3(1.))+lampLight(position,vec3(0.,1.,0.))*.8; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=aLife>0.?min(uH*.7,(s.x+s.y*sqrt(t))*uH/-p.z):0.; }`,
      fragmentShader: `varying float vL,vK,vR; varying vec3 vC; ${LIGHT_GLSL} void main(){ vec2 p=gl_PointCoord-.5; float d=length(p)*2.; if(vL<=0.||d>1.) discard; if(vK>3.5){ gl_FragColor=vec4(vec3(9.,4.2,1.1)*vL,(1.-d)*vL); return; }
        float c=cos(vR),s=sin(vR); vec2 q=mat2(c,-s,s,c)*p; float n=vnoise(q*5.+vR)*.6+vnoise(q*11.-vR)*.4, a=smoothstep(1.,.15,d+(n-.5)*.9); gl_FragColor=vec4(vC*(.75+.5*n),a*vL*min(1.,(1.-vL)*9.)*(vK<.5?.3:vK<1.5?.17:vK<2.5?.5:.32)); }` }));
    this.uH = uH; this.size = size; this.vel = new Float32Array(size * 3); this.frustumCulled = false; this.renderOrder = 13;
  }
  emit(kind: Puff, x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    const i = this.n++ % this.size, g = this.geometry.attributes; (g.position as THREE.BufferAttribute).setXYZ(i, x, y, z); (g.aLife as THREE.BufferAttribute).setX(i, 1); (g.aKind as THREE.BufferAttribute).setX(i, KINDS.indexOf(kind)); g.aKind.needsUpdate = true; this.vel.set([vx, vy, vz], i * 3);
  }
  update(dt: number, height: number) {
    const g = this.geometry.attributes, p = g.position.array as Float32Array, l = g.aLife.array as Float32Array, k = g.aKind.array as Float32Array;
    for (let i = 0; i < this.size; i++) { if (l[i] <= 0) continue; const f = PUFFS[KINDS[k[i]]], air = Math.exp(-dt * (k[i] === 4 ? 0.6 : 2.6)); l[i] -= dt / f[2]; this.vel[i * 3 + 1] -= f[4] * dt; for (let j = 0; j < 3; j++) { if (j !== 1 || k[i] !== 4) this.vel[i * 3 + j] *= air; p[i * 3 + j] += this.vel[i * 3 + j] * dt; } }
    g.position.needsUpdate = g.aLife.needsUpdate = true; this.uH.value = height;
  }
}
