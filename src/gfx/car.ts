import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BRAKE, BOOST, COLORS } from "../../shared/protocol.ts";
import { CARS } from "../../shared/cars.ts";
import { patch } from "./patch.ts";

/** Smooth body through a list of cross-sections: [z, half width, bottom, top]. */
function loft(stations: number[][], power: number, taper = 0) {
  const R = 28, L = 40, pos: number[] = [], idx: number[] = [];
  const curve = new THREE.CatmullRomCurve3(stations.map((s) => new THREE.Vector3(s[0], s[1], s[3])), false, "centripetal");
  const low = new THREE.CatmullRomCurve3(stations.map((s) => new THREE.Vector3(s[0], s[2], 0)), false, "centripetal");
  for (let j = 0; j <= L; j++) {
    const a = curve.getPoint(j / L), b = low.getPoint(j / L), mid = (a.z + b.y) / 2, half = (a.z - b.y) / 2;
    for (let i = 0; i < R; i++) {
      const t = (i / R) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      const y = Math.sign(s) * Math.abs(s) ** (2 / power);
      pos.push(Math.sign(c) * Math.abs(c) ** (2 / power) * a.y * (1 - taper * (y * 0.5 + 0.5)), mid + y * half, a.x);
    }
  }
  for (let j = 0; j < L; j++) for (let i = 0; i < R; i++) {
    const a = j * R + i, b = j * R + ((i + 1) % R), c = a + R, d = b + R;
    idx.push(a, b, c, b, d, c);
  }
  for (const [ring, flip] of [[0, true], [L, false]] as const) {
    const c = pos.length / 3, st = stations[ring ? stations.length - 1 : 0];
    pos.push(0, (st[2] + st[3]) / 2, st[0]);
    for (let i = 0; i < R; i++) { const a = ring * R + i, b = ring * R + ((i + 1) % R); idx.push(c, flip ? b : a, flip ? a : b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

const mirror = (f: (side: number) => THREE.BufferGeometry[]) => [...f(1), ...f(-1)];
const plain = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute("uv"); return n; };
const join = (list: THREE.BufferGeometry[]) => mergeGeometries(list.map(plain))!;

interface Shape {
  body: number[][]; cabin: number[][]; roof: number[][];
  haunch: number; wingTop: number; // height of the bodywork over the rear and front wheels
  nose: [z: number, light: number]; tail: [z: number, light: number]; mirror: [z: number, y: number];
  spoiler: "wing" | "roof" | "lip";
}
const SHAPES: Record<string, Shape> = {
  // short and upright, with a roof spoiler
  tupai: {
    body: [[-1.88, 0.76, 0.42, 0.88], [-1.76, 0.88, 0.3, 0.97], [-1.22, 0.93, 0.22, 0.97], [-0.4, 0.89, 0.18, 0.92], [0.5, 0.89, 0.18, 0.87], [1.22, 0.92, 0.2, 0.8], [1.68, 0.84, 0.22, 0.64], [1.9, 0.68, 0.28, 0.5]],
    cabin: [[-1.8, 0.6, 0.8, 0.98], [-1.5, 0.7, 0.8, 1.33], [-0.7, 0.75, 0.8, 1.45], [0.05, 0.73, 0.78, 1.39], [0.72, 0.67, 0.74, 1.05], [1.1, 0.58, 0.7, 0.84]],
    roof: [[-1.62, 0.46, 1.22, 1.34], [-1.1, 0.5, 1.33, 1.45], [-0.6, 0.51, 1.36, 1.48], [0.0, 0.49, 1.31, 1.42]],
    haunch: 1.0, wingTop: 0.88, nose: [1.72, 0.63], tail: [-1.89, 0.8], mirror: [0.68, 0.98], spoiler: "roof",
  },
  // low and wide, with a big wing
  ribut: {
    body: [[-2.18, 0.84, 0.5, 0.8], [-2.02, 0.95, 0.4, 0.88], [-1.36, 1.0, 0.24, 0.9], [-0.7, 0.93, 0.18, 0.82], [0.2, 0.89, 0.18, 0.74], [1.0, 0.94, 0.18, 0.72], [1.5, 0.94, 0.2, 0.64], [2.0, 0.84, 0.22, 0.5], [2.24, 0.62, 0.26, 0.4]],
    cabin: [[-1.75, 0.5, 0.74, 0.86], [-1.05, 0.7, 0.7, 1.06], [-0.35, 0.74, 0.66, 1.17], [0.2, 0.73, 0.62, 1.08], [0.75, 0.67, 0.6, 0.86], [1.15, 0.58, 0.58, 0.7]],
    roof: [[-1.5, 0.3, 0.86, 0.96], [-1.0, 0.44, 0.98, 1.1], [-0.35, 0.47, 1.08, 1.2], [0.08, 0.44, 1.06, 1.14]],
    haunch: 0.95, wingTop: 0.79, nose: [1.99, 0.525], tail: [-2.2, 0.74], mirror: [0.72, 0.88], spoiler: "wing",
  },
  // long bonnet, four doors and a boot
  taring: {
    body: [[-2.36, 0.8, 0.42, 0.88], [-2.22, 0.92, 0.3, 0.97], [-1.4, 0.96, 0.22, 0.98], [-0.4, 0.91, 0.18, 0.93], [0.7, 0.92, 0.18, 0.9], [1.4, 0.95, 0.2, 0.84], [2.05, 0.87, 0.22, 0.7], [2.32, 0.72, 0.28, 0.52]],
    cabin: [[-1.72, 0.58, 0.82, 0.96], [-1.05, 0.7, 0.8, 1.29], [-0.3, 0.74, 0.8, 1.39], [0.3, 0.73, 0.78, 1.34], [0.95, 0.67, 0.76, 1.03], [1.35, 0.58, 0.74, 0.88]],
    roof: [[-1.2, 0.44, 1.12, 1.24], [-0.8, 0.49, 1.24, 1.37], [-0.25, 0.51, 1.3, 1.42], [0.28, 0.48, 1.26, 1.36]],
    haunch: 1.0, wingTop: 0.9, nose: [2.12, 0.67], tail: [-2.37, 0.82], mirror: [0.9, 0.98], spoiler: "lip",
  },
};

function build(id: string, wheelbase: number) {
  const d = SHAPES[id], w = wheelbase / 2, [nz, ny] = d.nose, [tz, ty] = d.tail, [mz, my] = d.mirror;
  const wheels = [[0.86, w], [-0.86, w], [0.88, -w], [-0.88, -w]];
  // roof, haunches over the rear wheels, front wings and mirrors, all in body colour
  const panels = join([
    loft(d.roof, 3.4),
    ...mirror((k) => [
      loft([[-w - 0.55, 0.1, d.haunch - 0.33, d.haunch - 0.15], [-w, 0.19, d.haunch - 0.33, d.haunch], [-w + 0.72, 0.08, d.haunch - 0.35, d.haunch - 0.19]], 2.6).translate(0.84 * k, 0, 0),
      loft([[w - 0.64, 0.07, d.wingTop - 0.23, d.wingTop - 0.09], [w, 0.17, d.wingTop - 0.23, d.wingTop], [w + 0.5, 0.08, d.wingTop - 0.32, d.wingTop - 0.22]], 2.6).translate(0.8 * k, 0, 0),
      loft([[mz - 0.1, 0.05, my - 0.04, my + 0.02], [mz, 0.13, my - 0.06, my + 0.07], [mz + 0.1, 0.07, my - 0.03, my + 0.04]], 2.4).translate(0.9 * k, 0, 0),
      box(0.24, 0.03, 0.06, 0.76 * k, my - 0.04, mz), box(0.03, 0.14, 0.06, 0.8 * k, my - 0.11, mz),
    ]),
  ]);
  const extra: THREE.BufferGeometry[] = [];
  if (d.spoiler === "wing") {
    const g = new THREE.BoxGeometry(1.84, 0.035, 0.36, 12, 1, 4), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + 0.05 * Math.cos((p.getX(i) / 0.92) * 1.3) - p.getZ(i) * 0.16);
    g.computeVertexNormals(); extra.push(g.translate(0, 1.14, -2.04), ...mirror((k) => [box(0.03, 0.2, 0.42, 0.93 * k, 1.13, -2.04), box(0.035, 0.3, 0.16, 0.52 * k, 1.0, -1.98), box(0.24, 0.015, 0.34, 0.34 * k, 0.725, 1.12)]));
  } else if (d.spoiler === "roof") extra.push(new THREE.BoxGeometry(1.16, 0.04, 0.34).rotateX(-0.12).translate(0, 1.36, -1.74));
  else extra.push(new THREE.BoxGeometry(1.42, 0.03, 0.2).rotateX(0.3).translate(0, 0.99, tz + 0.14));
  const trim = join([
    ...extra,
    ...mirror((k) => [
      box(0.07, 0.08, wheelbase - 0.72, 0.93 * k, 0.19, 0), box(0.34, 0.12, 0.08, 0.52 * k, 0.34, nz + 0.13),
      box(0.03, 0.16, 0.42, 0.3 * k, 0.24, tz + 0.1), box(0.03, 0.16, 0.42, 0.62 * k, 0.24, tz + 0.1),
      new THREE.CylinderGeometry(0.075, 0.075, 0.2, 16, 1, true).rotateX(Math.PI / 2).translate((d.spoiler === "wing" ? 0.34 : 0.56) * k, d.spoiler === "wing" ? 0.4 : 0.34, tz),
    ]),
    box(d.spoiler === "wing" ? 1.6 : 1.4, 0.04, 0.34, 0, d.spoiler === "wing" ? 0.17 : 0.24, d.spoiler === "wing" ? nz + 0.11 : nz), box(1.46, 0.2, 0.06, 0, ty - 0.07, tz + 0.03), box(1.55, 0.14, 0.3, 0, 0.3, tz + 0.18), box(0.9, 0.1, 0.06, 0, ny - 0.13, nz + 0.16),
    ...wheels.map(([x, z]) => new THREE.TorusGeometry(0.4, 0.06, 8, 24, Math.PI * 1.06).rotateY(Math.PI / 2).translate(Math.sign(x) * 0.945, 0.36, z)),
    ...wheels.map(([x, z]) => new THREE.CylinderGeometry(0.41, 0.41, 0.2, 24).rotateZ(Math.PI / 2).translate(x * 0.96, 0.38, z)),
  ]);
  const heads = join(mirror((k) => [box(0.34, d.spoiler === "wing" ? 0.035 : 0.07, 0.08, 0.56 * k, ny, nz), box(0.05, 0.1, 0.08, 0.73 * k, ny - 0.02, nz - 0.05)]));
  const tails = join([box(1.4, 0.035, 0.05, 0, ty, tz - 0.01), ...mirror((k) => [box(0.3, d.spoiler === "wing" ? 0.03 : 0.09, 0.05, 0.57 * k, ty - 0.07, tz - 0.01), box(0.03, 0.105, 0.05, 0.7 * k, ty - 0.04, tz - 0.01)])]);
  const flames = join([1, -1].map((k) => new THREE.ConeGeometry(0.085, 1.2, 12, 1, true).rotateX(-Math.PI / 2).translate((d.spoiler === "wing" ? 0.34 : 0.56) * k, d.spoiler === "wing" ? 0.4 : 0.34, tz - 0.65)));
  return { body: loft(d.body, 4.4, 0.13), cabin: loft(d.cabin, 3, 0.26), panels, trim, heads, tails, flames, wheels };
}
const BODIES = CARS.map((c) => build(c.id, c.wheelbase));
const tyre = new THREE.LatheGeometry([[0.25, -0.15], [0.33, -0.15], [0.36, -0.1], [0.36, 0.1], [0.33, 0.15], [0.25, 0.15]].map(([x, y]) => new THREE.Vector2(x, y)), 32).rotateZ(Math.PI / 2);
const rim = join([
  new THREE.TorusGeometry(0.25, 0.018, 8, 32).rotateY(Math.PI / 2).translate(0.13, 0, 0), new THREE.TorusGeometry(0.25, 0.018, 8, 32).rotateY(Math.PI / 2).translate(-0.13, 0, 0),
  new THREE.CylinderGeometry(0.05, 0.05, 0.27, 16).rotateZ(Math.PI / 2),
  ...Array.from({ length: 5 }, (_, i) => [0.16, -0.16].map((o) => box(0.25, 0.25, 0.028, 0, 0.125, 0).rotateX((i / 5) * Math.PI * 2 + o))).flat(),
]);
const disc = new THREE.CylinderGeometry(0.19, 0.19, 0.1, 24).rotateZ(Math.PI / 2);

const dark = patch(new THREE.MeshStandardMaterial({ color: 0x0b0d11, roughness: 0.55, metalness: 0.3 }));
const rubber = patch(new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 0.85 }));
const alloy = patch(new THREE.MeshStandardMaterial({ color: 0xb8c2cc, roughness: 0.25, metalness: 1 }));
const glass = patch(new THREE.MeshStandardMaterial({ color: 0x04070c, roughness: 0.05, metalness: 0.6 }));
const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5.5, 6.5) });
const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 4, 9), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });

function glowTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d")!, r = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  for (let i = 0; i <= 8; i++) { const v = Math.round(255 * (1 - i / 8) ** 2); r.addColorStop(i / 8, `rgb(${v},${v},${v})`); }
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
const glow = glowTexture();
const paints = COLORS.map((hex) => {
  const color = new THREE.Color(hex);
  const rimColor = color.clone().lerp(new THREE.Color(0.6, 0.85, 1), 0.45);
  return {
    // (9) Fresnel rim: brightest where the surface turns away from the camera
    paint: patch(new THREE.MeshPhysicalMaterial({ color: color.clone().multiplyScalar(0.75), metalness: 0.45, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.06 }), {
      vars: "uniform vec3 uRim;", uniforms: { uRim: { value: rimColor } },
      light: `outgoingLight+=diffuseColor.rgb*lampLight(vWPos,wN)*.8;
        float fres=pow(1.-saturate(dot(wN,wV)),3.2); outgoingLight+=uRim*fres*(.55+.45*wN.y)*.9;
        for(int i=0;i<6;i++){ vec3 l=uLampP[i]-vWPos; float q=dot(l,l); outgoingLight+=uLampC[i]*pow(max(0.,dot(wN,normalize(normalize(l)+wV))),180.)*60./(q+20.); }`,
    }),
    under: new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(1.1), map: glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  };
});

export class CarModel extends THREE.Group {
  private wheels: THREE.Group[] = []; private hull = new THREE.Group();
  private tail: THREE.MeshBasicMaterial; private flame: THREE.Mesh; private brake = new THREE.MeshBasicMaterial(); private spin = 0; private heat = 0;
  private roll = 0; private rollV = 0; private pitch = 0; private pitchV = 0; private speed = 0; private push = 0;
  constructor(color: number, kind = 0, neon = true) {
    super();
    const { body, panels, cabin, trim, heads, tails, flames, wheels } = BODIES[kind] ?? BODIES[0];
    const { paint, under } = paints[color % paints.length];
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = this.hull, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = shadow; parent.add(o); return o; };
    this.add(this.hull);
    mesh(body, paint); mesh(panels, paint); mesh(cabin, glass); mesh(trim, dark); mesh(heads, headMat, this.hull, false);
    this.tail = new THREE.MeshBasicMaterial();
    mesh(tails, this.tail, this.hull, false);
    this.flame = mesh(flames, flameMat, this.hull, false);
    if (neon) { const g = mesh(new THREE.PlaneGeometry(4.4, 7).rotateX(-Math.PI / 2), under, this, false); g.position.y = 0.06; g.renderOrder = 2; }
    for (const [x, z] of wheels) {
      const w = new THREE.Group(); w.position.set(x + Math.sign(x) * 0.04, 0.36, z); w.rotation.order = "YXZ";
      mesh(tyre, rubber, w); mesh(rim, alloy, w, false); mesh(disc, this.brake, w, false);
      this.wheels.push(w); this.add(w);
    }
  }
  /** `slope` is the climb of the road along the car's heading. */
  pose(x: number, y: number, z: number, h: number, slope: number, v: number, steer: number, flags: number, slide: number, dt: number, wheel = steer * 0.35) {
    this.position.set(x, y, z);
    this.rotation.set(-Math.atan(slope), h, 0, "YXZ");
    this.spin += (v / 0.36) * dt;
    this.wheels.forEach((w, i) => { w.rotation.x = this.spin; w.rotation.y = i < 2 ? -wheel : 0; });
    // the body leans on its springs: back under power, forward under braking, outwards in corners
    if (dt > 0) {
      const accel = Math.max(-25, Math.min(18, (v - this.speed) / dt)); this.speed = v;
      this.push += (accel - this.push) * Math.min(1, dt * 10);
      const lean = steer * Math.min(1, Math.abs(v) / 35) * 0.055 - slide * 0.002, squat = -this.push * 0.0022;
      for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) {
        const h = Math.min(left, 1 / 120);
        this.rollV += ((lean - this.roll) * 170 - this.rollV * 14) * h; this.roll += this.rollV * h;
        this.pitchV += ((squat - this.pitch) * 170 - this.pitchV * 14) * h; this.pitch += this.pitchV * h;
      }
    }
    this.hull.rotation.z = this.roll; this.hull.rotation.x = this.pitch;
    const b = flags & BRAKE ? 7 : 1.7;
    this.tail.color.setRGB(b, b * 0.02, b * 0.05);
    this.heat += ((flags & BRAKE && v > 8 ? 1 : 0) - this.heat) * Math.min(1, dt * 5);
    this.brake.color.setRGB(0.05 + this.heat * 3, 0.05 + this.heat * 0.7, 0.06);
    this.flame.visible = !!(flags & BOOST);
    if (this.flame.visible) this.flame.scale.set(1, 1, 0.85 + Math.random() * 0.3);
  }
  dispose() { this.tail.dispose(); this.brake.dispose(); this.removeFromParent(); }
}
