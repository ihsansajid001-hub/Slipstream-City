// Many pieces of the city that share one material, handed to the graphics chip in a single go.
import * as THREE from "three";

/** Joins pieces into one object. Each piece is still left out when it is out of view. */
export function batch(pieces: THREE.BufferGeometry[], material: THREE.Material): THREE.BatchedMesh {
  let verts = 0, index = 0; for (const g of pieces) { verts += g.attributes.position.count; index += g.index!.count; }
  const b = new THREE.BatchedMesh(Math.max(1, pieces.length), Math.max(3, verts), Math.max(3, index), material); b.sortObjects = false; b.frustumCulled = false; b.receiveShadow = true;
  for (const g of pieces) { b.addInstance(b.addGeometry(g)); g.dispose(); }
  return b;
}
/** Leaves out the pieces that are further than `far` metres from (x, z). */
export function within(b: THREE.BatchedMesh, x: number, z: number, far: number) {
  const at = (b.userData.at ??= Array.from({ length: b.instanceCount }, (_, i) => b.getBoundingSphereAt(i, new THREE.Sphere())!)) as THREE.Sphere[];
  at.forEach((s, i) => { const on = Math.hypot(s.center.x - x, s.center.z - z) - s.radius < far; if (b.getVisibleAt(i) !== on) b.setVisibleAt(i, on); });
}

/** Sharp shadows only reach this far from the camera, so nothing beyond it has to be drawn into them. */
export const SHADE = 92;
/** Only the first `near` copies, which must be the closest ones, cast a shadow. */
export function castNear(o: THREE.InstancedMesh) {
  let all = 0; o.castShadow = true; o.userData.near = 0; o.onBeforeShadow = () => { all = o.count; o.count = Math.min(all, o.userData.near as number); }; o.onAfterShadow = () => { o.count = all; };
}
/** Copies that are only seen as shadows: a simpler shape stands in for the detailed one. */
export function shadowOnly(g: THREE.BufferGeometry, m: THREE.Material, most: number) {
  const o = new THREE.InstancedMesh(g, m, most); o.count = 0; o.frustumCulled = false; o.castShadow = true; o.userData.near = 0; o.onBeforeShadow = () => { o.count = o.userData.near as number; }; o.onAfterShadow = () => { o.count = 0; }; return o;
}
