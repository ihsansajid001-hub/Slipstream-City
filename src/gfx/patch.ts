import * as THREE from "three";
import { LAMPS, SHARED } from "./glsl.ts";

export const MOON = new THREE.Vector3(-0.42, 0.62, 0.66).normalize();
const vecs = () => Array.from({ length: LAMPS }, () => new THREE.Vector3());
export const shared = {
  uTime: { value: 0 }, uRain: { value: 0 }, uMoonDir: { value: MOON }, uMoonCol: { value: new THREE.Color(0.62, 0.78, 1.15) },
  uLampP: { value: vecs() }, uLampC: { value: vecs() },
};

interface Hooks { vars?: string; vertVars?: string; vertex?: string; color?: string; rough?: string; normal?: string; light?: string; uniforms?: Record<string, THREE.IUniform>; caustics?: boolean }
let key = 0;

/** Adds our lighting to one of three's standard materials without replacing its shader. */
export function patch<T extends THREE.MeshStandardMaterial>(mat: T, h: Hooks = {}): T {
  const id = `p${key++}`;
  mat.customProgramCacheKey = () => id;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, h.uniforms);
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
      .replace("#include <common>", `#include <common>\n${SHARED}\n${h.vars ?? ""}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${h.color ?? ""}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${h.rough ?? ""}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${h.normal ?? ""}`)
      .replace("#include <opaque_fragment>", `
        vec3 wN=inverseTransformDirection(normal,viewMatrix), wV=normalize(cameraPosition-vWPos);
        ${h.light ?? "outgoingLight+=diffuseColor.rgb*lampLight(vWPos,wN);"}
        ${h.caustics === false ? "" : `if(vWPos.y<0.){ // (8) light focused by the waves above
          float cs=caustic(vWPos.xz/15.+vWPos.y*.03,uTime*.6)*exp(vWPos.y*.05)*(.35+.65*max(0.,wN.y));
          outgoingLight+=(diffuseColor.rgb*.85+.03)*vec3(.35,1.,1.1)*cs*2.2; }`}
        #include <opaque_fragment>`);
  };
  return mat;
}
