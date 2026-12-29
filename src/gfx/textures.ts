import * as THREE from "three";

/** Tileable noise surface baked once into a (2) normal map and a map holding (4) cavity AO in red and (3) roughness in green. */
export function bakeSurface(size: number, seed: number, opts: { cell: number; octaves: number; bump: number; rough: [number, number]; grit?: number }) {
  const rnd = (x: number, y: number) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + seed * 1442695041; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const height = new Float32Array(size * size);
  let lo = Infinity, hi = -Infinity;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0, a = 0.5, n = opts.cell;
    for (let o = 0; o < opts.octaves; o++, a *= 0.55, n *= 2) {
      const u = (x / size) * n, w = (y / size) * n, i = Math.floor(u), j = Math.floor(w);
      let f = u - i, g = w - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g);
      const p = (k: number, l: number) => rnd(((i + k) % n) + o * 911, (j + l) % n);
      v += a * ((p(0, 0) * (1 - f) + p(1, 0) * f) * (1 - g) + (p(0, 1) * (1 - f) + p(1, 1) * f) * g);
    }
    v += (opts.grit ?? 0) * rnd(x + 5000, y);
    height[y * size + x] = v; lo = Math.min(lo, v); hi = Math.max(hi, v);
  }
  const at = (x: number, y: number) => (height[((y + size) % size) * size + ((x + size) % size)] - lo) / (hi - lo);
  const normal = new Uint8Array(size * size * 4), orm = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = (y * size + x) * 4, h = at(x, y);
    const nx = (at(x - 1, y) - at(x + 1, y)) * opts.bump, ny = (at(x, y - 1) - at(x, y + 1)) * opts.bump, l = Math.hypot(nx, ny, 1);
    normal.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], o);
    const around = (at(x - 3, y) + at(x + 3, y) + at(x, y - 3) + at(x, y + 3)) / 4;
    const ao = Math.max(0.35, Math.min(1, 1 - (around - h) * 3));
    const rough = opts.rough[0] + (opts.rough[1] - opts.rough[0]) * h;
    orm.set([ao * 255, rough * 255, 0, 255], o);
  }
  const tex = (d: Uint8Array<ArrayBuffer>) => {
    const t = new THREE.DataTexture(d, size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  };
  return { normalMap: tex(normal), orm: tex(orm) };
}
