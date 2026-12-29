import * as THREE from "three";

/** Tyre smoke and wall sparks from one reused pool of points. */
export class Smoke extends THREE.Points {
  private n = 0; private vel: Float32Array; private spark: Float32Array; private size: number;
  constructor(size = 160) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(size * 3), 3));
    g.setAttribute("aLife", new THREE.BufferAttribute(new Float32Array(size), 1));
    g.setAttribute("aSpark", new THREE.BufferAttribute(new Float32Array(size), 1));
    super(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uH: { value: 800 } },
      vertexShader: "attribute float aLife,aSpark; varying float vL,vS; uniform float uH; void main(){ vL=aLife; vS=aSpark; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=aLife>0.?mix(.5+2.4*(1.-aLife),.09,aSpark)*uH/-p.z:0.; }",
      fragmentShader: "varying float vL,vS; void main(){ float d=length(gl_PointCoord-.5)*2.; if(vL<=0.||d>1.) discard; gl_FragColor=mix(vec4(.30,.36,.44,(1.-d)*(1.-d)*vL*.32),vec4(8.,4.,1.2,vL),vS); }",
    }));
    this.size = size; this.vel = new Float32Array(size * 3); this.spark = g.attributes.aSpark.array as Float32Array;
    this.frustumCulled = false; this.renderOrder = 4;
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, spark = false) {
    const i = this.n++ % this.size, g = this.geometry.attributes;
    (g.position as THREE.BufferAttribute).setXYZ(i, x, y, z); (g.aLife as THREE.BufferAttribute).setX(i, 1);
    this.vel.set([vx, vy, vz], i * 3); this.spark[i] = spark ? 1 : 0; g.aSpark.needsUpdate = true;
  }
  update(dt: number, height: number) {
    const p = this.geometry.attributes.position.array as Float32Array, l = this.geometry.attributes.aLife.array as Float32Array;
    for (let i = 0; i < this.size; i++) {
      if (l[i] <= 0) continue;
      l[i] -= dt * (this.spark[i] ? 2.6 : 1.1); if (this.spark[i]) this.vel[i * 3 + 1] -= 14 * dt;
      for (let k = 0; k < 3; k++) p[i * 3 + k] += this.vel[i * 3 + k] * dt;
    }
    this.geometry.attributes.position.needsUpdate = this.geometry.attributes.aLife.needsUpdate = true;
    (this.material as THREE.ShaderMaterial).uniforms.uH.value = height;
  }
}
