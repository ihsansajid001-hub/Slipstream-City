import "@fontsource/saira-condensed/500.css";
import "@fontsource/saira-condensed/700.css";
import "@fontsource/saira-condensed/800.css";
import "../style.css";
import * as THREE from "three";
import { GARAGE, garageAt, tuned } from "../../shared/garage.ts";
import { ground, repairAt, repairs, roadAt, spawn, touch } from "../../shared/city.ts";
import { hourAt, weatherAt } from "../../shared/clock.ts";
import { BOOST, COLOR_NAMES, COLORS, copOwner, DRIFT, SIREN, type PlayerInfo, type RoomInfo } from "../../shared/protocol.ts";
import { Sound } from "../audio.ts";
import { CarPhysics } from "../car-physics.ts";
import type { Quality } from "../gfx/engine.ts";
import { shared } from "../gfx/patch.ts";
import { Rain } from "../gfx/rain.ts";
import { Smoke } from "../gfx/smoke.ts";
import { lookingBehind, readControls, touch as touchScreen } from "../input.ts";
import { Net } from "../net.ts";
import { career, LEVELS } from "./career.ts";
import { CityCar } from "./cars.ts";
import { Crowd } from "./crowd.ts";
import { CityEngine } from "./engine.ts";
import { drawDial, drawMap } from "./hud.ts";
import { Life, races } from "./life.ts";
import { setTime, U } from "./light.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const text = (el: Element, s: string) => { if (el.textContent !== s) el.textContent = s; };
const calm = matchMedia("(prefers-reduced-motion: reduce)");

await document.fonts.load("800 82px 'Saira Condensed'").catch(() => {});
await new Promise((r) => setTimeout(r, 30)); // let the loading message show before the heavy work
const canvas = $<HTMLCanvasElement>("view");
let engine: CityEngine;
try { engine = new CityEngine(canvas); }
catch (e) { text($("loading"), "This game needs WebGL 2. Turn on hardware acceleration in your browser, or try another browser."); throw e; }

const net = new Net(), sound = new Sound(), car = new CarPhysics(), smoke = new Smoke(), rain = new Rain(), crowd = new Crowd(), life = new Life(), models = new Map<number, CityCar>(), heights = new Map<number, number>();
car.world = { touch, ground }; engine.scene.add(smoke, rain, crowd, life);
let me: PlayerInfo | undefined, screenName = "loading", lastSent = 0, lastCops = 0, copsOut = false, placed = false; const cops = new Map<number, CityCar>();
let room = new URLSearchParams(location.search).get("room")?.toUpperCase();

// ---------- menu ----------
function show(s: string) { if (s !== screenName) { screenName = s; document.body.dataset.screen = s; if (s === "race" && document.activeElement instanceof HTMLElement) document.activeElement.blur(); } }
const nameInput = $<HTMLInputElement>("name"); nameInput.value = localStorage.getItem("name") ?? ""; if (room) text($("quick"), `Join city ${room}`);
let color = Number(localStorage.getItem("color") ?? 0); if (!(color in COLORS)) color = 0;
$("colors").append(...COLORS.map((c, i) => { const b = document.createElement("input"); b.type = "radio"; b.name = "color"; b.checked = i === color; b.title = COLOR_NAMES[i]; b.setAttribute("aria-label", COLOR_NAMES[i]); b.style.setProperty("--c", c); b.addEventListener("change", () => { color = i; localStorage.setItem("color", String(i)); }); return b; }));
let kind = Number(localStorage.getItem("cityCar") ?? 0); if (!(kind in GARAGE) || !career.open(kind)) kind = 0;
const carNote = () => { const c = tuned(kind, career.tunes[kind]); text($("car-note"), `${c.note} ${c.hp} HP, 0 to 100 in ${c.t100.toFixed(1)} s, ${Math.round(c.top)} km/h.`); drawTune(); };
/** Three upgrades for the chosen car, paid for with prize money. */
const parts = ["Engine", "Tyres", "Boost"].map((name, k) => { const b = document.createElement("button"); b.type = "button"; b.append(name, document.createElement("small")); b.addEventListener("click", () => { if (career.buy(kind, k)) { garageDoors(); b.focus(); } }); return b; }); $("tune").append(...parts);
function drawTune() { parts.forEach((b, k) => { const p = career.price(kind, k), l = career.tunes[kind][k]; text(b.lastElementChild!, p ? `${l} of 3, RM ${p}` : "3 of 3, full"); b.disabled = !p || p > career.cash; }); }
$("car-list").append(...GARAGE.map((c, i) => { const label = document.createElement("label"), b = document.createElement("input"), name = document.createElement("b"), stats = document.createElement("small"); b.type = "radio"; b.name = "car"; b.checked = i === kind; name.textContent = c.name; stats.textContent = `${c.hp} HP`; b.value = String(i); b.addEventListener("change", () => { kind = i; localStorage.setItem("cityCar", String(i)); carNote(); }); label.append(b, name, stats); return label; }));
/** Shows which cars are still locked, and what opens them. */
function garageDoors() { for (const b of $("car-list").querySelectorAll("input")) { const i = Number(b.value), open = career.open(i); b.disabled = !open; text(b.parentElement!.querySelector("small")!, open ? `${GARAGE[i].hp} HP` : `Level ${LEVELS[i]}`); b.parentElement!.title = open ? "" : `Reach driver level ${LEVELS[i]} or win ${races[i - 1]?.name ?? "the race"}`; } text($("rank"), `Driver level ${career.level}, ${career.wins.size} of ${races.length} races won, RM ${Math.round(career.cash)}. Win a race to unlock the next car, or level up.`); carNote(); }
garageDoors();
const busy = (on: boolean) => { $<HTMLButtonElement>("quick").disabled = $<HTMLButtonElement>("create").disabled = on; };
function join(create: boolean) { localStorage.setItem("name", nameInput.value.trim()); text($("notice"), ""); sound.start(); busy(true); net.connect(nameInput.value, { color, car: kind, roam: true, create, ...(room && !create ? { room } : {}) }); }
function toMenu(message = "") { life.reset(); sound.siren(0); garageDoors(); $("go").hidden = true; net.leave(); history.replaceState(null, "", location.pathname); me = undefined; placed = false; room = undefined; show("menu"); busy(false); text($("notice"), message); text($("quick"), "Drive"); for (const m of models.values()) m.dispose(); models.clear(); clearTags(); }
$("join").addEventListener("submit", (e) => { e.preventDefault(); join(false); }); $("create").addEventListener("click", () => join(true)); $("leave").addEventListener("click", () => toMenu());
$("copy").addEventListener("click", async () => { const link = `${location.origin}/?room=${net.room?.code}`; try { await navigator.clipboard.writeText(link); text($("copy"), "Link copied"); } catch { prompt("Copy this invite link", link); } setTimeout(() => text($("copy"), "Copy invite link"), 2000); $("copy").blur(); });
const muteLabel = () => text($("mute"), { all: "Sound on", effects: "Music off", off: "Sound off" }[sound.mode]);
$("mute").addEventListener("click", () => { sound.setMode(sound.mode === "all" ? "effects" : sound.mode === "effects" ? "off" : "all"); muteLabel(); $("mute").blur(); }); muteLabel();
let note = "", noteUntil = 0; const call = (s: string, ms = 1600) => { note = s; noteUntil = performance.now() + ms; };

const VIEWS = ["Near view", "Far view", "Bonnet view"]; let view = Number(localStorage.getItem("view") ?? 0) % 3 || 0;
addEventListener("keydown", (e) => {
  if (e.repeat || screenName !== "race" || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === "KeyC") { view = (view + 1) % 3; localStorage.setItem("view", String(view)); snap = true; call(VIEWS[view], 900); }
  else if (e.code === "KeyT") { if (net.room?.host === net.id) net.send({ t: "later" }); else call("Only the host can move the clock"); }
  else if (e.code === "KeyE") raceKey();
  else if (e.code === "KeyR") { life.reset(); net.send({ t: "home" }); }
});

// ---------- graphics level ----------
const quality = $<HTMLSelectElement>("quality"); quality.value = localStorage.getItem("quality") ?? "auto"; let slow = 0;
const applyQuality = () => { localStorage.setItem("quality", quality.value); engine.setQuality(quality.value === "auto" ? (touchScreen ? "low" : "medium") : (quality.value as Quality)); slow = 0; };
quality.addEventListener("change", () => { applyQuality(); quality.blur(); });

// ---------- online ----------
net.onRoom = (r: RoomInfo) => {
  me = r.players.find((p) => p.id === net.id); if (!me) return;
  history.replaceState(null, "", `?room=${r.code}`); car.spec = tuned(me.car, career.tunes[me.car]); life.sync(r.race ?? null, net.id, car, net.now());
  for (const [id, m] of models) if (!r.players.some((p) => p.id === id)) { m.dispose(); models.delete(id); }
  for (const p of r.players) if (!models.has(p.id)) { const m = new CityCar(p.color, garageAt(p.car).id, p.name); models.set(p.id, m); engine.scene.add(m); }
  if (!placed) { placed = true; const s = spawn(me.slot); car.set(s.x, s.z, s.h); car.boost = 0.4; snap = true; call("Selamat datang ke Kuala Lumpur", 3200); }
  show("race");
};
net.onFix = (x, z, h) => { const y = ground(x, z, car.y).y; const far = Math.hypot(x - car.x, z - car.z) > 30; car.set(x, z, h, y); if (far) snap = true; };
net.onClose = (why) => toMenu(why);

const tags = new Map<number, HTMLElement>(), spot = new THREE.Vector3();
function clearTags() { for (const t of tags.values()) t.remove(); tags.clear(); }
function drawTags(players: PlayerInfo[]) {
  for (const [id, t] of tags) if (!players.some((p) => p.id === id)) { t.remove(); tags.delete(id); }
  for (const p of players) {
    const m = models.get(p.id); if (!m || p.id === net.id) continue; let t = tags.get(p.id);
    if (!t) { t = document.createElement("span"); t.textContent = p.name; t.style.borderColor = COLORS[p.color]; $("tags").append(t); tags.set(p.id, t); }
    const far = spot.copy(m.position).distanceTo(engine.camera.position); spot.y += 1.75; spot.project(engine.camera); const seen = spot.z < 1 && far > 7 && far < 140 && Math.abs(spot.x) < 1.1;
    t.style.opacity = seen ? String(Math.min(1, (140 - far) / 30)) : "0"; if (seen) t.style.transform = `translate(${((spot.x + 1) / 2) * innerWidth}px, ${((1 - spot.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
  }
}

$("go").addEventListener("click", () => { raceKey(); $("go").blur(); });
life.onGate = (g) => net.send({ t: "gate", g }); life.where = (id) => net.remote(id);
/** A race somebody else is setting up right now. */
const invite = () => { const r = net.room?.race; return r && !life.race && r.startAt - net.now() > 900 && !r.racers.some((p) => p.id === net.id) ? r : null; };
/** Joins a race that is being set up, or starts the one at this ring: with the others in the city, or against the computer. */
function raceKey() {
  if (life.race) return; const r = life.near;
  if (invite()) net.send({ t: "enter" }); else if (r && !life.heat && !net.room?.race && (net.room?.players.length ?? 1) > 1) net.send({ t: "race", id: r.id, gates: r.gates.length }); else life.startRace(car);
}
const clockText = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
/** Level, race and police on the screen. */
function drawLife() {
  const [lv, lp] = [$("level").children[0], ($("level").querySelector("s") as HTMLElement)]; text(lv, `Level ${career.level}, RM ${Math.round(career.cash)}`); lp.style.width = `${Math.round(career.part * 100)}%`;
  const e = $("event"), r = life.race, bar = e.querySelector("s") as HTMLElement; e.dataset.kind = r ? "race" : life.heat ? "police" : "";
  if (r) { text(e.children[0], life.waiting && life.count > 3.6 ? String(life.racers) : `${life.place} / ${life.racers}`); text(e.children[1], life.waiting && life.count > 3.6 ? `${life.racers === 1 ? "driver" : "drivers"} ready, starts in ${Math.ceil(life.count)} s` : `${clockText(life.clock)}   Gate ${Math.min(life.gate + 1, r.gates.length)} of ${r.gates.length}`); bar.style.width = `${(life.gate / r.gates.length) * 100}%`; }
  else if (life.heat) { text(e.children[0], "★".repeat(life.heat) + "☆".repeat(5 - life.heat)); text(e.children[1], life.caught > 0.02 ? "They have you. Keep moving" : life.away > 0.02 ? "Getting away" : "Police chase"); bar.style.width = `${Math.max(life.caught, life.away) * 100}%`; bar.style.background = life.caught > life.away ? "#ff4d3d" : "#35d49a"; }
  const go = $("go"), near = life.near, asked = invite(); go.hidden = !near && !asked; if (asked) text(go, `${touchScreen ? "Tap" : "Press E"} to join ${net.room!.players.find((p) => p.id === asked.by)?.name ?? "a driver"} in ${races[asked.id]?.name}, ${Math.ceil((asked.startAt - net.now()) / 1000)} s`); else if (near) text(go, `${touchScreen ? "Tap" : "Press E"} to race: ${near.name}, ${near.laps}`);
  const n = life.notices[0]; if (n && performance.now() > noteUntil) { life.notices.shift(); call(n.text, n.ms); if (n.text === "Go") sound.beep(true); else if (/^[123]$/.test(n.text)) sound.beep(false); }
}

// ---------- main loop ----------
const camPos = new THREE.Vector3(), look = new THREE.Vector3(), want = new THREE.Vector3(), focus = new THREE.Vector3(), solo = { hour: null as number | null, cloud: null as number | null, rain: null as number | null, wet: null as number | null };
const camLook = new THREE.Vector3(0, 0, 1); let camH = 0, snap = true, reversed = false, last = performance.now(), acc = 0, shake = 0, slowHud = 0, frames = 0, pace = 1 / 60;
/** Pulls the camera in when a building is between it and the car. */
function clearView(x: number, z: number, dx: number, dz: number, back: number, y: number) { for (let d = 1.5; d <= back; d += 0.5) { const h = touch(x - dx * d, z - dz * d, 0.35, y); if (h && h.depth > 0.1) return Math.max(1.8, d - 0.6); } return back; }
const kindOfSky = (c: number, r: number) => (r > 0.3 ? "Rain" : c > 0.7 ? "Cloudy" : "Clear");

function frame(t: number) {
  requestAnimationFrame(frame);
  const raw = (t - last) / 1000, dt = Math.min(0.1, Math.max(0, raw)); last = t; frames++; pace += (Math.min(raw, 0.5) - pace) * 0.05;
  const now = net.now(), r = net.room, driving = screenName === "race" && !!me && !!r, cam = engine.camera, w = weatherAt(now), hour = solo.hour ?? hourAt(now, r?.skip ?? 0);
  if (solo.cloud !== null) w.cloud = solo.cloud; if (solo.rain !== null) w.rain = solo.rain; if (solo.wet !== null) w.wet = solo.wet;
  setTime(hour, w); shared.uRain.value = w.rain;
  if (quality.value === "auto" && raw < 0.5 && document.visibilityState === "visible" && frames > 90) { slow = Math.max(0, slow + (raw > 1 / 32 ? raw : -raw * 0.7)); if (slow > 2.5 && engine.quality !== "low") { engine.setQuality(engine.quality === "high" ? "medium" : "low"); slow = 0; } }

  const seen: { x: number; z: number }[] = [], dots: { x: number; z: number; color: string }[] = [];
  if (r) for (const p of r.players) {
    const m = models.get(p.id); if (!m || p.id === net.id) continue; const s = net.remote(p.id); m.visible = !!s; if (!s) continue;
    const g = ground(s.x, s.z, heights.get(p.id) ?? 0), hx = Math.sin(s.h), hz = Math.cos(s.h), g2 = ground(s.x + hx * 1.5, s.z + hz * 1.5, g.y); heights.set(p.id, g.y);
    m.pose(s.x, g.y, s.z, s.h, (g2.y - g.y) / 1.5, s.v, s.st, s.f, 0, dt); m.packed = s.progress; if (Math.abs(g.y - car.y) < 2) seen.push(s); dots.push({ x: s.x, z: s.z, color: COLORS[p.color] });
    if (s.f & DRIFT && Math.random() < dt * 30) smoke.emit(s.x - hx * 1.5, g.y + 0.2, s.z - hz * 1.5, 0, 1, 0);
  }
  // police cars that are after somebody else
  for (const id of net.latest()?.keys() ?? []) if (id < 0 && copOwner(id) !== net.id && r && !cops.has(id)) { const m = new CityCar(0, "polis", "", true); cops.set(id, m); engine.scene.add(m); }
  for (const [id, m] of cops) { if (!r || !net.latest()?.has(id)) { m.dispose(); cops.delete(id); heights.delete(id); continue; } const s = net.remote(id); if (!s) continue; const g = ground(s.x, s.z, heights.get(id) ?? 0); heights.set(id, g.y); m.pose(s.x, g.y, s.z, s.h, 0, s.v, s.st, 0, 0, dt, 0, !!(s.f & SIREN)); if (Math.abs(g.y - car.y) < 2) seen.push(s); }
  if (driving) {
    const mine = models.get(net.id)!, input = life.waiting ? { steer: 0, gas: 0, brake: 1, drift: false, boost: false } : readControls(); if (life.waiting) car.vf = car.vl = 0; const crowdNow = life.begin(car.x, car.z, now / 1000, dt, U.uNight.value); acc = Math.min(acc + raw, 0.25); car.wet = w.rain;
    while (acc >= 1 / 120) { acc -= 1 / 120; car.step(1 / 120, input, [...seen, ...crowdNow]); }
    life.update(car, dt, camLook); sound.siren(life.siren(car.x, car.z)); drawLife();
    const hx = Math.sin(car.h), hz = Math.cos(car.h), px = car.x + (hx * car.vf - hz * car.vl) * acc, pz = car.z + (hz * car.vf + hx * car.vl) * acc, y = car.y + car.climb * car.vf * acc;
    models.get(net.id)?.pose(px, y, pz, car.h, car.climb, car.vf, car.steer, car.flags, car.vl, dt, car.wheel);
    if (t - lastSent > 48) { lastSent = t; net.send({ t: "s", x: +car.x.toFixed(2), z: +car.z.toFixed(2), h: +car.h.toFixed(3), v: +car.vf.toFixed(1), st: +car.steer.toFixed(2), f: car.flags, d: mine.packed }); }
    if (r!.players.length > 1 && t - lastCops > 95) { lastCops = t; const u = life.copList(); if (u.length || copsOut) net.send({ t: "cops", u }); copsOut = u.length > 0; }
    if (Math.abs(car.vl) > 6 && Math.random() < dt * 60) { const k = Math.random() < 0.5 ? 0.8 : -0.8; smoke.emit(px - hx * 1.4 - hz * k, y + 0.2, pz - hz * 1.4 + hx * k, 0, 1.2, 0); }
    if (w.wet > 0.6 && Math.abs(car.vf) > 12 && Math.random() < dt * 45) { const k = Math.random() < 0.5 ? 0.85 : -0.85; smoke.emit(px - hx * 1.8 - hz * k, y + 0.15, pz - hz * 1.8 + hx * k, hx * car.vf * 0.3, 1.6, hz * car.vf * 0.3); }
    if (car.bump > 0.12) { sound.hit(car.bump); shake = Math.min(1, car.bump); for (let i = 0; i < 10; i++) smoke.emit(px + hx * 1.8, y + 0.5, pz + hz * 1.8, (Math.random() - 0.5) * 9, Math.random() * 5, (Math.random() - 0.5) * 9, true); }
    // hits above a walking bump leave dents, and enough of them slow the car and bend its steering
    if (car.crash.speed > 3.5) { mine.hit(car.crash.x, car.crash.z, Math.min(0.9, (car.crash.speed - 3) * 0.045)); if (car.crash.speed > 12) { call("Heavy crash", 1100); for (let i = 0; i < 26; i++) smoke.emit(px + hx * car.crash.z - hz * car.crash.x, y + 0.6, pz + hz * car.crash.z + hx * car.crash.x, (Math.random() - 0.5) * 14, Math.random() * 7, (Math.random() - 0.5) * 14, true); } }
    car.crash.speed = 0; car.harm = mine.harm; car.pull = (mine.dent[1] - mine.dent[2]) * -0.12;
    if (car.harm > 0.45 && Math.random() < dt * 40 * car.harm) smoke.emit(px + hx * 1.6, y + 0.85, pz + hz * 1.6, hx * car.vf * 0.4, 1.8, hz * car.vf * 0.4);
    // drive through a repair shop and come out as new
    if (repairAt(car.x, car.z) >= 0) { if (mine.harm > 0 || mine.packed) { mine.repair(); car.harm = 0; car.pull = 0; car.boost = 1; sound.whoosh(); call("Repaired", 1600); for (let i = 0; i < 30; i++) smoke.emit(px + (Math.random() - 0.5) * 2.4, y + 0.3 + Math.random(), pz + (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 5, Math.random() * 5, (Math.random() - 0.5) * 5, true); } else if (car.boost < 0.98) car.boost = 1; }
    const knock = engine.dressing.knock(px, pz, car.h, hx * car.vf - hz * car.vl, hz * car.vf + hx * car.vl); if (knock) { car.vf *= 1 - knock; sound.hit(Math.min(0.5, 0.12 + knock * 2)); shake = Math.max(shake, 0.2 + knock * 2); }
    car.bump = 0; shake *= Math.exp(-dt * 7); sound.update(true, car.vf, input.gas, Math.abs(car.vl) * 0.7, !!(car.flags & BOOST));

    const v = Math.abs(car.vf), boosting = !!(car.flags & BOOST), reverse = lookingBehind(), bonnet = view === 2; if (reverse !== reversed) { reversed = reverse; snap = true; }
    const aim = car.h - 0.4 * Math.atan2(car.vl, Math.max(8, car.vf)); if (snap || bonnet) camH = bonnet ? car.h : aim; camH += Math.atan2(Math.sin(aim - camH), Math.cos(aim - camH)) * (bonnet ? 0 : 1 - Math.exp(-dt * 6.5));
    const dir = reverse ? -1 : 1, dx = Math.sin(camH) * dir, dz = Math.cos(camH) * dir, far = (view === 1 ? 8.6 : 5.5) + v * 0.018, back = bonnet ? (reverse ? 2.6 : -0.95) : clearView(px, pz, dx, dz, far, y), up = bonnet ? 1.02 : (view === 1 ? 3 : 1.75) + (far - back) * 0.12;
    want.set(px - dx * back, y + up - (bonnet ? 0 : car.climb * back * dir * 0.8), pz - dz * back); camPos.set(want.x, snap || bonnet ? want.y : camPos.y + (want.y - camPos.y) * (1 - Math.exp(-dt * 10)), want.z);
    look.set(px + dx * 9, y + 1.15 + car.climb * dir * 9, pz + dz * 9); cam.position.copy(camPos);
    if (!calm.matches) cam.position.add(want.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake * 0.35 + Math.max(0, v - 40) * 0.0006)); cam.lookAt(look);
    const fov = 58 + (calm.matches ? 0 : v * 0.2 + (boosting ? 8 : 0)); cam.fov += (fov - cam.fov) * (snap ? 1 : 1 - Math.exp(-dt * 5)); cam.updateProjectionMatrix();
    engine.rush += ((calm.matches ? 0 : Math.max(0, v - 40) / 32 + (boosting ? 0.35 : 0)) - engine.rush) * (1 - Math.exp(-dt * 6)); snap = false; focus.set(px + dx * 24, y, pz + dz * 24);
    const L = engine.headlight; L.intensity = 240 * U.uNight.value * (0.1 + 0.9 * mine.headlights); L.position.set(px + hx * 1.9, y + 0.75, pz + hz * 1.9); L.target.position.set(px + hx * 30, y - 0.6 + car.climb * 30, pz + hz * 30);
    drawDial($<HTMLCanvasElement>("dial"), car.vf, car.boost, car.charge > 0.45, dt);
    if (frames % 2 === 0) drawMap($<HTMLCanvasElement>("round"), px, pz, car.h, v, me!, [...dots, ...life.dots()], life.race ? [] : races.map((r) => ({ x: r.x, z: r.z, won: career.wins.has(r.id) })), life.race?.line ?? null);
    if (t > slowHud) { slowHud = t + 200; const m = Math.floor(((hour % 1) * 60) / 5) * 5, road = roadAt(car.x, car.z, car.y)?.r.name; text($("clock"), `${String(Math.floor(hour)).padStart(2, "0")}:${String(m).padStart(2, "0")}`); text($("sky"), kindOfSky(w.cloud, w.rain)); if (road) text($("street"), road); }
    text($("big"), performance.now() < noteUntil ? note : ""); $("big").classList.add("small"); cam.updateMatrixWorld(); drawTags(r!.players);
  } else {
    // a slow look round the towers behind the menu
    const a = calm.matches ? 2.2 : 2.2 + t / 60000; sound.update(false, 0, 0, 0, false); engine.rush = 0; engine.headlight.intensity = 0; snap = true;
    cam.position.set(420 + Math.sin(a) * 620, 150, -710 + Math.cos(a) * 620); cam.lookAt(420 - Math.cos(a) * 160, 175, -710 + Math.sin(a) * 160); cam.fov = 55; cam.updateProjectionMatrix(); focus.set(420, 0, -710);
  }
  rain.update(w.rain > 0.05 && cam.position.y < 60, cam.position, dt); sound.setRain(w.rain); smoke.update(dt, canvas.height); cam.getWorldDirection(camLook).setY(0).normalize(); crowd.update(cam.position.x, cam.position.z, driving ? 300 : 0, driving ? life.moving : []); if (driving) engine.dressing.update(cam.position.x, cam.position.z, dt); engine.shiny = driving ? models.get(net.id) ?? null : null; engine.render(t / 1000, focus);
}
applyQuality();
if (import.meta.env.DEV) Object.assign(window, { game: { life, races, career, engine, car, net, models, solo, repairs, U, pace: () => pace } });
requestAnimationFrame((t) => { last = t; frame(t); if (screenName === "loading") show("menu"); });
