import * as THREE from "three";
import { shared } from "./patch.ts";

const DROPS = 2600;

/** Falling streaks in a box that follows the camera, moved entirely on the graphics card. */
export class Rain extends THREE.LineSegments {
  constructor() {
    const seed = new Float32Array(DROPS * 6), end = new Float32Array(DROPS * 2);
    for (let i = 0; i < DROPS; i++) {
      const p = [Math.random(), Math.random(), Math.random()];
      seed.set(p, i * 6); seed.set(p, i * 6 + 3); end[i * 2 + 1] = 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(seed, 3));
    g.setAttribute("aEnd", new THREE.BufferAttribute(end, 1));
    super(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: shared.uTime, uEye: { value: new THREE.Vector3() }, uMove: { value: new THREE.Vector3() }, uLampP: shared.uLampP, uLampC: shared.uLampC },
      vertexShader: `attribute float aEnd; uniform float uTime; uniform vec3 uEye,uMove; uniform vec3 uLampP[6],uLampC[6]; varying vec4 vC;
        void main(){ vec3 box=vec3(44.,24.,44.), fall=vec3(1.5,-26.,.8);
          vec3 p=mod(position*box+fall*uTime-uEye,box)-box*.5+uEye;
          p-=(fall-uMove*.55)*.022*aEnd; // streaks lean with the speed of the camera
          vec3 c=vec3(.10,.13,.18); for(int i=0;i<6;i++){ vec3 d=uLampP[i]-p; c+=uLampC[i]*5./(dot(d,d)+6.); }
          float near=smoothstep(1.5,4.,distance(p,uEye)); vC=vec4(c,(1.-aEnd*.8)*.5*near*step(0.,p.y)); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: "varying vec4 vC; void main(){ gl_FragColor=vC; }",
    }));
    this.frustumCulled = false; this.renderOrder = 6; this.visible = false;
  }

  private last = new THREE.Vector3();
  update(on: boolean, eye: THREE.Vector3, dt: number) {
    this.visible = on;
    const u = (this.material as THREE.ShaderMaterial).uniforms, move = u.uMove.value as THREE.Vector3;
    if (dt > 0) { this.last.subVectors(eye, this.last).divideScalar(dt); if (this.last.length() < 120) move.lerp(this.last, 0.3); }
    this.last.copy(eye); u.uEye.value.copy(eye);
  }
}
