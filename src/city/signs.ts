// Lettering for the city: shop signs on the fronts, and direction boards over the main streets.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { near, pointOn, roads, touch } from "../../shared/city.ts";
import { lit } from "./light.ts";

// made-up shops, in the languages you see on a street in Kuala Lumpur
const SHOPS = ["RESTORAN SRI MELUR", "KEDAI RUNCIT JAYA", "FARMASI SIHAT", "KOPITIAM WAH", "DOBI EKSPRES", "BUTIK KASIH", "TELEKOM MOBIL", "NASI KANDAR UTAMA", "KEDAI EMAS PERMATA", "ROTI & CO", "PUSAT GIGI SENYUM", "MAMAK CORNER 24 JAM", "OPTIK CAHAYA", "KEDAI BUKU ILMU", "SALON AYU", "KLINIK HARMONI", "TEH TARIK HOUSE", "ELEKTRIK MAJU", "HOTEL PERDANA", "KARAOKE BINTANG", "BATIK WARISAN", "PASAR MINI SEGAR", "KEDAI KASUT LAJU", "SATAY KAMPUNG", "GYM TITIWANGSA", "TAILOR KUMAR", "BUNGA RAYA FLORIST", "DURIAN KING", "BANK SELATAN", "TRAVEL NUSANTARA", "LAKSA HOUSE", "CENDOL PAK MAT"];
const INKS = [["#b3140f", "#fff3d6"], ["#0b5fa8", "#ffffff"], ["#f1c21b", "#1a1a1a"], ["#0d7a45", "#ffffff"], ["#f4f1ea", "#a51616"], ["#17181a", "#f0d28a"], ["#e8641b", "#ffffff"], ["#6b1f7c", "#ffffff"], ["#f6f6f4", "#10407a"], ["#0f8a94", "#ffffff"]];
export function shopSigns() {
  const c = document.createElement("canvas"); c.width = 2048; c.height = 1024; const g = c.getContext("2d")!; g.textAlign = "center"; g.textBaseline = "middle";
  SHOPS.forEach((name, i) => { const x = (i % 4) * 512, y = (i >> 2) * 128, [back, ink] = INKS[(i * 7) % INKS.length]; g.fillStyle = back; g.fillRect(x, y, 512, 128); g.fillStyle = "rgb(0 0 0 / .18)"; g.fillRect(x, y + 118, 512, 10); g.fillStyle = ink; let size = 74; do { g.font = `${i % 3 ? 800 : 700} ${size}px 'Saira Condensed', sans-serif`; size -= 3; } while (g.measureText(name).width > 440); g.fillText(name, x + 256, y + (i % 2 ? 54 : 66)); if (i % 2) { g.font = "500 24px 'Saira Condensed', sans-serif"; g.fillText(`Tel 03-${2000 + i * 137} ${1000 + i * 211}`, x + 256, y + 100); } });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/** Blue and green boards on arms over the left lane, naming the streets ahead. */
export function roadSigns() {
  const group = new THREE.Group(), c = document.createElement("canvas"); c.width = 2048; c.height = 2048; const g = c.getContext("2d")!, posts: THREE.BufferGeometry[] = [], boards: THREE.BufferGeometry[] = [], taken: number[][] = []; let n = 0;
  for (const r of [...roads].sort((a, b) => a.c - b.c || b.length - a.length)) {
    if (n === 32) break; if (r.c > 3 || !r.name || r.length < 70 || r.w < 7 || Math.max(...r.y) > 0.2) continue; const p = pointOn(r, r.length * 0.45, 0); if (taken.some(([x, z]) => Math.hypot(x - p.x, z - p.z) < 260)) continue;
    const lat = -(r.w / 2 + 1), q = pointOn(r, r.length * 0.45, lat); if (touch(q.x, q.z, 0.3) || near(q.x, q.z).some((o) => o.r !== r && o.dist < o.r.w / 2 + 0.3)) continue; taken.push([p.x, p.z]);
    const names = [...new Set(roads.filter((o) => o.name && o.name !== r.name && o.c <= 4).map((o) => ({ n: o.name, d: Math.hypot(o.p[0][0] - p.x, o.p[0][1] - p.z), a: (o.p[0][0] - p.x) * p.tx + (o.p[0][1] - p.z) * p.tz })).filter((o) => o.a > 60 && o.d < 900).sort((a, b) => a.d - b.d).map((o) => o.n))].slice(0, 2);
    const x = (n % 4) * 512, y = (n >> 2) * 256; g.fillStyle = r.c < 2 ? "#0b6b3c" : "#0d4c9b"; g.fillRect(x, y, 512, 256); g.strokeStyle = "#fff"; g.lineWidth = 7; g.strokeRect(x + 11, y + 11, 490, 234); g.fillStyle = "#fff"; g.textBaseline = "middle";
    [r.name, ...names].forEach((t, i) => { let s = i ? 48 : 62; do { g.font = `700 ${s}px 'Saira Condensed', sans-serif`; s -= 3; } while (g.measureText(t).width > 380); g.textAlign = "left"; g.fillText(t, x + 100, y + 62 + i * 68); g.font = "800 58px 'Saira Condensed', sans-serif"; g.textAlign = "center"; g.fillText(i === 0 ? "↑" : i === 1 ? "←" : "→", x + 56, y + 58 + i * 68); });
    const arm = 1 + Math.min(5.6, r.w * 0.45), place = (o: THREE.BufferGeometry) => o.rotateY(q.h + Math.PI).translate(q.x, 0, q.z), box = (w: number, h: number, d: number, a: number, b: number, e: number) => new THREE.BoxGeometry(w, h, d).translate(a, b, e);
    // seen by the driver, the arm reaches out to the right
    posts.push(place(mergeGeometries([new THREE.CylinderGeometry(0.11, 0.15, 7.2, 10).translate(0, 3.6, 0).toNonIndexed(), box(arm, 0.14, 0.14, arm / 2, 6.95, 0).toNonIndexed(), box(arm, 0.1, 0.1, arm / 2, 6.1, 0).toNonIndexed(), box(3.7, 1.86, 0.05, arm - 1.7, 6.5, 0.1).toNonIndexed()])));
    const b = new THREE.PlaneGeometry(3.6, 1.8), uv = b.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, ((n % 4) + uv.getX(i)) / 4, 1 - ((n >> 2) + 1 - uv.getY(i)) / 8); boards.push(place(b.translate(arm - 1.7, 6.5, 0.14))); n++;
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const m = new THREE.Mesh(mergeGeometries(posts), lit(new THREE.MeshStandardMaterial({ color: 0x73797d, roughness: 0.45, metalness: 0.7 }), { key: "gantry" })), s = new THREE.Mesh(mergeGeometries(boards), lit(new THREE.MeshStandardMaterial({ map: t, roughness: 0.4 }), { key: "board", light: "outgoingLight+=diffuseColor.rgb*uNight*.35;" })); m.castShadow = true; group.add(m, s); return group;
}
