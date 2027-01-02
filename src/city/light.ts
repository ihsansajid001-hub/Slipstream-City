// Time of day, and the lighting code every city material shares.
import * as THREE from "three";
import { HALF_X, HALF_Z } from "../../shared/city.ts";
import type { Weather } from "../../shared/clock.ts";
import { CAUSTIC } from "../gfx/glsl.ts";

/** (1) Procedural noise, worked out once: smooth noise in red and four layers of it in green. Reading it back is far quicker than recalculating it for every pixel. */
function bakeNoise() {
  const S = 1024, hash = (x: number, y: number) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const smooth = (x: number, y: number, n: number, o: number) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), p = (a: number, b: number) => hash((((i + a) % n) + n) % n + o * 977, (((j + b) % n) + n) % n); return (p(0, 0) * (1 - u) + p(1, 0) * u) * (1 - v) + (p(0, 1) * (1 - u) + p(1, 1) * u) * v; };
  const d = new Uint16Array(S * S * 2), half = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let v = 0; for (let o = 0, a = 0.5, n = 64; o < 4; o++, a *= 0.5, n *= 2) v += a * smooth((x / S) * n, (y / S) * n, n, o + 1);
    d[(y * S + x) * 2] = half(smooth((x / S) * 256, (y / S) * 256, 256, 0)); d[(y * S + x) * 2 + 1] = half(v);
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGFormat, THREE.HalfFloatType); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

const col = () => ({ value: new THREE.Color() });
export const U = {
  uTime: { value: 0 }, uNight: { value: 0 }, uLit: { value: 0 }, uWet: { value: 0.3 }, uRain: { value: 0 }, uCloud: { value: 0.3 }, uMist: { value: 0 }, uHaze: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uDiscDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: col(), uZenith: col(), uHorizon: col(), uGlow: col(),
  tFar: { value: null as THREE.Texture | null }, uFarM: { value: new THREE.Matrix4() }, tLamp: { value: null as THREE.Texture | null },
  tNoise: { value: bakeNoise() as THREE.Texture },
  tMirror: { value: null as THREE.Texture | null }, uMirrorM: { value: new THREE.Matrix4() }, uMirrorY: { value: 0 }, uMirrorOn: { value: 1 },
};
export let exposure = 1;

// height of the sun, then zenith, horizon, glow round the sun, sunlight, exposure
const KEYS: [number, number[], number[], number[], number[], number][] = [
  [-0.22, [0.0035, 0.006, 0.016], [0.022, 0.024, 0.036], [0, 0, 0], [0, 0, 0], 1.5],
  [-0.07, [0.022, 0.045, 0.13], [0.2, 0.12, 0.13], [0.35, 0.14, 0.06], [0, 0, 0], 1.35],
  [0.03, [0.09, 0.17, 0.38], [0.85, 0.46, 0.25], [1.5, 0.66, 0.24], [1.5, 0.62, 0.22], 1.05],
  [0.2, [0.13, 0.27, 0.53], [0.74, 0.71, 0.7], [0.5, 0.36, 0.24], [6.2, 4.6, 3.1], 1.02],
  [0.6, [0.11, 0.26, 0.56], [0.55, 0.68, 0.84], [0.2, 0.19, 0.16], [7.6, 6.7, 5.4], 1.08],
];
const MOON = new THREE.Vector3(-0.45, 0.62, 0.64).normalize();

/** Sets the sun, sky colours and street lights for an hour of the day, 0 to 24. */
export function setTime(hour: number, w: Weather) {
  // Kuala Lumpur is almost on the equator: the sun is up from about 7 to 19 and passes nearly overhead
  const a = ((hour - 7) / 12) * Math.PI, sun = new THREE.Vector3(Math.cos(a), Math.sin(a) * 0.94, 0.33).normalize(), e = sun.y - 0.33 * 0.02;
  let i = 0; while (i < KEYS.length - 2 && e > KEYS[i + 1][0]) i++;
  const p = KEYS[i], q = KEYS[i + 1], f = Math.max(0, Math.min(1, (e - p[0]) / (q[0] - p[0]))), mix = (k: 1 | 2 | 3 | 4) => p[k].map((v, n) => v + (q[k][n] - v) * f) as [number, number, number];
  const grey = Math.max(0, w.cloud - 0.35) / 0.65, dull = (c: THREE.Color, k: number, amount: number) => { const l = c.r * 0.3 + c.g * 0.6 + c.b * 0.1; return c.lerp(new THREE.Color(l * 0.95, l, l * 1.06), amount).multiplyScalar(k); };
  dull(U.uZenith.value.setRGB(...mix(1)), 1 + grey * 0.35, grey * 0.85); dull(U.uHorizon.value.setRGB(...mix(2)), 1 - grey * 0.4, grey * 0.8);
  U.uGlow.value.setRGB(...mix(3)).multiplyScalar(1 - grey * 0.85);
  const day = e > -0.02;
  U.uSunCol.value.setRGB(...mix(4)).multiplyScalar(1 - grey * 0.88);
  if (!day) U.uSunCol.value.setRGB(0.1, 0.14, 0.24).multiplyScalar(Math.min(1, (-0.02 - e) * 9) * (1 - grey * 0.8));
  U.uSunDir.value.copy(day ? sun : MOON); if (day && sun.y < 0.05) U.uSunDir.value.setY(0.05).normalize();
  // smoke browns the whole sky and reddens the sun; mist pales the sky near the ground
  const tint = (c: THREE.Color, r: number, g: number, b: number, k: number, amount: number) => { const l = (c.r * 0.3 + c.g * 0.6 + c.b * 0.1) * k; c.lerp(new THREE.Color(r * l, g * l, b * l), amount); };
  tint(U.uZenith.value, 1.18, 0.97, 0.68, 2.6, w.haze * 0.85); tint(U.uHorizon.value, 1.14, 0.98, 0.72, 1.45, w.haze * 0.85); tint(U.uZenith.value, 0.98, 1, 1.04, 1.7, w.mist * 0.6); tint(U.uHorizon.value, 1, 1, 1.02, 1, w.mist * 0.5);
  U.uSunCol.value.multiply(new THREE.Color(1 - 0.5 * w.haze, 1 - 0.68 * w.haze, 1 - 0.84 * w.haze)).multiplyScalar(1 - 0.45 * w.mist); U.uGlow.value.multiply(new THREE.Color(1, 1 - 0.35 * w.haze, 1 - 0.65 * w.haze)); U.uMist.value = w.mist; U.uHaze.value = w.haze;
  U.uDiscDir.value.copy(e > -0.16 ? sun : MOON);
  U.uNight.value = Math.max(0, Math.min(1, (0.1 + grey * 0.12 - e) / 0.16));
  // offices empty as the night goes on
  const late = hour < 6 ? 0.45 : hour > 22 ? 1 - (hour - 22) * 0.27 : 1;
  U.uLit.value = U.uNight.value * late;
  U.uWet.value = 0.4 + 0.6 * w.wet; /* it rains most days, so the low spots always hold some water */ U.uRain.value = w.rain; U.uCloud.value = w.cloud;
  exposure = p[5] + (q[5] - p[5]) * f + grey * 0.3 * (1 - U.uNight.value);
}

export const LIGHT_GLSL = /* glsl */ `
uniform float uTime,uNight,uLit,uWet,uRain,uCloud,uMist,uHaze,uMirrorY,uMirrorOn; uniform vec3 uSunDir,uDiscDir,uSunCol,uZenith,uHorizon,uGlow;
uniform sampler2DShadow tFar; uniform mat4 uFarM,uMirrorM; uniform sampler2D tLamp,tMirror,tNoise;
float hash21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float hash31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec2 p){ return texture2D(tNoise,p/256.).r; }
float vnoise3(vec3 p){ float i=floor(p.y),f=p.y-i; return mix(vnoise(p.xz+i*37.3),vnoise(p.xz+(i+1.)*37.3),f*f*(3.-2.*f)); }
float fbm(vec2 p){ return texture2D(tNoise,p/64.).g; }
${CAUSTIC}
vec3 skyBase(vec3 d){ float h=max(d.y,0.),m=max(dot(d,uDiscDir),0.);
  return mix(uZenith,uHorizon,exp(-h*4.6))+uGlow*(pow(m,5.)*.16+pow(m,40.)*.35+pow(m,400.)*.8); }
/** Shadows of buildings and flyovers, (5) with soft edges. */
float farShadow(vec3 P){ vec3 c=(uFarM*vec4(P,1.)).xyz; vec2 e=abs(c.xy-.5); if(max(e.x,e.y)>.497||c.z>1.) return 1.;
  float s=0.; const float t=1.15/2048.; c.z-=.0007; if(distance(P,cameraPosition)>170.) return mix(texture(tFar,c),1.,smoothstep(.44,.497,max(e.x,e.y))); // too far off to see a soft edge
  s+=texture(tFar,c+vec3(-t,-t*.4,0.))+texture(tFar,c+vec3(t*.4,-t,0.))+texture(tFar,c+vec3(t,t*.4,0.))+texture(tFar,c+vec3(-t*.4,t,0.));
  return mix(s*.25,1.,smoothstep(.44,.497,max(e.x,e.y))); }
float farShadow1(vec3 P){ vec3 c=(uFarM*vec4(P,1.)).xyz; vec2 e=abs(c.xy-.5); if(max(e.x,e.y)>.497||c.z>1.) return 1.; return texture(tFar,c); }
/** Light from all the street lamps, from a map of them seen from above. */
vec3 lampLight(vec3 P,vec3 N){ if(uNight<.01) return vec3(0.); vec2 q=P.xz/vec2(${(HALF_X * 2).toFixed(1)},${(HALF_Z * 2).toFixed(1)})+.5; vec2 l=texture2D(tLamp,vec2(q.x,q.y)).rg;
  float low=l.r*exp(-max(0.,P.y-3.)*.16),high=l.g*smoothstep(1.,3.5,P.y)*exp(-max(0.,P.y-16.)*.16);
  return vec3(1.,.74,.44)*(low+high)*uNight*(.62+.38*N.y); }
`;

interface Hooks { vars?: string; vertVars?: string; vertex?: string; color?: string; rough?: string; normal?: string; light?: string; uniforms?: Record<string, THREE.IUniform>; key: string }
/** Adds the city's lighting to one of three's materials without replacing its shader. */
export function lit<T extends THREE.MeshStandardMaterial>(mat: T, h: Hooks): T {
  mat.customProgramCacheKey = () => h.key;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, h.uniforms);
    const direct = THREE.ShaderChunk.lights_fragment_begin.replace("getDirectionalLightInfo( directionalLight, directLight );", "getDirectionalLightInfo( directionalLight, directLight ); directLight.color*=farShadow(vWPos+wGeo*mix(1.5,.35,abs(wGeo.y)));"); // walls are seen edge-on by a high sun and need more room
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWPos; uniform float uTime;\n${h.vertVars ?? ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${h.vertex ?? ""}`)
      .replace("#include <project_vertex>", `#include <project_vertex>
        { vec4 wp=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          wp=instanceMatrix*wp;
        #endif
        vWPos=(modelMatrix*wp).xyz; }`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWPos;\n${LIGHT_GLSL}\n${h.vars ?? ""}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${h.color ?? ""}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${h.rough ?? ""}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\nvec3 wGeo=inverseTransformDirection(normal,viewMatrix);\n${h.normal ?? ""}`)
      .replace("#include <lights_fragment_begin>", direct)
      .replace("#include <opaque_fragment>", `
        vec3 wN=inverseTransformDirection(normal,viewMatrix), wV=normalize(cameraPosition-vWPos);
        // sunlight thrown back by the road and the walls across the street, which keeps the shade from going black and blue
        outgoingLight+=diffuseColor.rgb*(1.-metalnessFactor*.6)*uSunCol*vec3(1.,.9,.76)*(.018+.05*max(uSunDir.y,0.))*(.75-.25*wN.y)*exp(-max(0.,vWPos.y)*.012);
        outgoingLight+=diffuseColor.rgb*lampLight(vWPos,wN)*(1.-metalnessFactor*.7);
        ${h.light ?? ""}
        #include <opaque_fragment>`);
  };
  return mat;
}
