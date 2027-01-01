import "@fontsource/saira-condensed/500.css";
import "@fontsource/saira-condensed/700.css";
import "@fontsource/saira-condensed/800.css";
import "./style.css";
import * as THREE from "three";
import { at, deltaS, LENGTH, nearest, SAMPLES, WALL } from "../shared/track.ts";
import { BOOST, COLOR_NAMES, COLORS, DRIFT, LAPS, type PlayerInfo, type RoomInfo } from "../shared/protocol.ts";
import { CARS, carAt } from "../shared/cars.ts";
import { Sound } from "./audio.ts";
import { CarPhysics } from "./car-physics.ts";
import { CarModel } from "./gfx/car.ts";
import { Engine, type Quality } from "./gfx/engine.ts";
import { shared } from "./gfx/patch.ts";
import { Rain } from "./gfx/rain.ts";
import { Smoke } from "./gfx/smoke.ts";
import { Ghost } from "./ghost.ts";
import { lookingBehind, readControls, touch } from "./input.ts";
import { Net } from "./net.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const text = (el: Element, s: string) => { if (el.textContent !== s) el.textContent = s; };
const clock = (ms: number) => { const t = Math.max(0, ms) / 1000; return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`; };
const calm = matchMedia("(prefers-reduced-motion: reduce)");

await document.fonts.load("800 82px 'Saira Condensed'").catch(() => {});
const canvas = $<HTMLCanvasElement>("view");
let engine: Engine;
try { engine = new Engine(canvas); }
catch (e) { text($("loading"), "This game needs WebGL 2. Turn on hardware acceleration in your browser, or try another browser."); throw e; }

const net = new Net(), sound = new Sound(), car = new CarPhysics(), smoke = new Smoke();
const rain = new Rain(), ghost = new Ghost();
function makeGhost(kind: number) {
  const ghostCar = new CarModel(0, kind);
  // a see-through outline, so the ghost is never mistaken for a rival
  const see = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uFade: { value: 1 } },
    vertexShader: "varying vec3 vN,vV; void main(){ vec4 p=modelViewMatrix*vec4(position,1.); vN=normalMatrix*normal; vV=-p.xyz; gl_Position=projectionMatrix*p; }",
    fragmentShader: "varying vec3 vN,vV; uniform float uFade; void main(){ float f=pow(1.-abs(dot(normalize(vN),normalize(vV))),2.); gl_FragColor=vec4(vec3(.45,.8,1.)*(.05+f*.75)*uFade,1.); }",
  });
  ghostCar.traverse((o) => { if (o instanceof THREE.Mesh) { if ((o.material as THREE.Material).transparent) o.visible = false; else o.material = see; o.castShadow = false; } });
  ghostCar.userData.fade = see.uniforms.uFade; ghostCar.visible = false;
  engine.scene.add(ghostCar);
  return ghostCar;
}
let ghostKind = 0, ghostCar = makeGhost(0);
engine.scene.add(smoke, rain);
const models = new Map<number, CarModel>();
const invited = new URLSearchParams(location.search).get("room")?.toUpperCase();
let me: PlayerInfo | undefined, progress = 0, screenName = "loading", beeped = 0, lastSent = 0, bannerUntil = 0;

// ---------- screens ----------
function show(s: string) { if (s !== screenName) { screenName = s; document.body.dataset.screen = s; if (document.activeElement instanceof HTMLElement && s === "race") document.activeElement.blur(); } }
const setUrl = (code?: string) => history.replaceState(null, "", code ? `?room=${code}` : location.pathname);
const nameInput = $<HTMLInputElement>("name");
nameInput.value = localStorage.getItem("name") ?? "";
if (invited) { text($("quick"), `Join room ${invited}`); }

let color = Number(localStorage.getItem("color") ?? 0);
if (!(color in COLORS)) color = 0;
$("colors").append(...COLORS.map((c, i) => {
  const b = document.createElement("input");
  b.type = "radio"; b.name = "color"; b.checked = i === color; b.title = COLOR_NAMES[i]; b.setAttribute("aria-label", COLOR_NAMES[i]); b.style.setProperty("--c", c);
  b.addEventListener("change", () => { color = i; localStorage.setItem("color", String(i)); });
  return b;
}));

let kind = Number(localStorage.getItem("car") ?? 0);
if (!(kind in CARS)) kind = 0;
const carNote = () => text($("car-note"), CARS[kind].note);
$("car-list").append(...CARS.map((c, i) => {
  const label = document.createElement("label"), b = document.createElement("input"), name = document.createElement("b"), stats = document.createElement("small");
  b.type = "radio"; b.name = "car"; b.checked = i === kind; name.textContent = c.name; stats.textContent = `${c.t100.toFixed(1)} s, ${c.top} km/h`;
  b.addEventListener("change", () => { kind = i; localStorage.setItem("car", String(i)); carNote(); });
  label.append(b, name, stats); return label;
})); carNote();

// ---------- camera views ----------
const VIEWS = ["Near view", "Far view", "Bonnet view"];
let view = Number(localStorage.getItem("view") ?? 0) % VIEWS.length || 0;
addEventListener("keydown", (e) => {
  if (e.code !== "KeyC" || e.repeat || screenName !== "race") return;
  view = (view + 1) % VIEWS.length; localStorage.setItem("view", String(view)); snapCamera = true; call(VIEWS[view], 900);
});

function join(opts: { room?: string; create?: boolean }) {
  localStorage.setItem("name", nameInput.value.trim());
  text($("notice"), ""); sound.start();
  $<HTMLButtonElement>("quick").disabled = $<HTMLButtonElement>("create").disabled = true;
  net.connect(nameInput.value, { ...opts, color, car: kind });
}
function toMenu(message = "") {
  net.leave(); setUrl(); me = undefined; show("menu"); text($("notice"), message); text($("quick"), "Quick race"); room = undefined;
  $<HTMLButtonElement>("quick").disabled = $<HTMLButtonElement>("create").disabled = false;
  for (const m of models.values()) m.dispose(); models.clear(); clearTags();
}
let room = invited;
$("join").addEventListener("submit", (e) => { e.preventDefault(); join(room ? { room } : {}); });
$("create").addEventListener("click", () => join({ create: true }));
$("leave").addEventListener("click", () => toMenu());
$("start").addEventListener("click", () => net.send({ t: "start" }));
$("copy").addEventListener("click", async () => {
  const link = `${location.origin}/race.html?room=${net.room?.code}`;
  try { await navigator.clipboard.writeText(link); text($("copy"), "Link copied"); } catch { prompt("Copy this invite link", link); }
  setTimeout(() => text($("copy"), "Copy invite link"), 2000);
});
const muteLabel = () => text($("mute"), { all: "Sound on", effects: "Music off", off: "Sound off" }[sound.mode]);
$("mute").addEventListener("click", () => { sound.setMode(sound.mode === "all" ? "effects" : sound.mode === "effects" ? "off" : "all"); muteLabel(); $("mute").blur(); }); muteLabel();

// ---------- name tags over the other cars ----------
const tags = new Map<number, HTMLElement>(), spot = new THREE.Vector3();
function clearTags() { for (const t of tags.values()) t.remove(); tags.clear(); }
function drawTags(players: PlayerInfo[]) {
  for (const [id, t] of tags) if (!players.some((p) => p.id === id)) { t.remove(); tags.delete(id); }
  for (const p of players) {
    const m = models.get(p.id); if (!m || p.id === net.id) continue;
    let t = tags.get(p.id);
    if (!t) { t = document.createElement("span"); t.textContent = p.name; t.style.borderColor = COLORS[p.color]; $("tags").append(t); tags.set(p.id, t); }
    const far = spot.copy(m.position).distanceTo(engine.camera.position);
    spot.y += 1.75; spot.project(engine.camera);
    const seen = spot.z < 1 && far > 7 && far < 90 && Math.abs(spot.x) < 1.1;
    t.style.opacity = seen ? String(Math.min(1, (90 - far) / 25)) : "0";
    if (seen) t.style.transform = `translate(${((spot.x + 1) / 2) * innerWidth}px, ${((1 - spot.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
  }
}

/** A short message in the middle of the screen. */
let note = "", noteUntil = 0;
const call = (s: string, ms = 1600) => { note = s; noteUntil = performance.now() + ms; };

const quality = $<HTMLSelectElement>("quality");
quality.value = localStorage.getItem("quality") ?? "auto"; if (!quality.value) quality.value = "high"; // the city has one level more
const applyQuality = () => { localStorage.setItem("quality", quality.value); engine.setQuality(quality.value === "auto" ? (touch ? "medium" : "high") : (quality.value as Quality)); slow = 0; capped = false; check = null; };
quality.addEventListener("change", () => { applyQuality(); quality.blur(); });

// ---------- server events ----------
function rows(list: HTMLElement, players: PlayerInfo[], note: (p: PlayerInfo) => string, tag: "span" | "i") {
  list.replaceChildren(...players.map((p) => {
    const li = document.createElement("li"), dot = document.createElement(tag), name = document.createElement("span"), extra = document.createElement("span");
    dot.className = "dot"; dot.style.background = COLORS[p.color]; name.textContent = p.name + (p.id === net.id && tag === "span" ? " (you)" : ""); extra.textContent = note(p);
    li.className = p.id === net.id ? "me" : ""; li.append(dot, name, extra); return li;
  }));
}
net.onRoom = (r: RoomInfo) => {
  const before = me, wasRunning = screenName === "race";
  me = r.players.find((p) => p.id === net.id);
  if (!me) return;
  setUrl(r.code); car.spec = carAt(me.car);
  if (ghostKind !== me.car) { ghostCar.dispose(); ghostKind = me.car; ghostCar = makeGhost(ghostKind); }
  for (const [id, m] of models) if (!r.players.some((p) => p.id === id && !p.waiting)) { m.dispose(); models.delete(id); }
  for (const p of r.players) if (!p.waiting && !models.has(p.id)) { const m = new CarModel(p.color, p.car); models.set(p.id, m); engine.scene.add(m); }

  if (r.phase === "countdown" || r.phase === "lobby") {
    if (r.phase === "lobby" || !wasRunning || before?.slot !== me.slot || r.startAt !== startAt) { car.place(me.slot); progress = -(10 + me.slot * 7); beeped = 0; snapCamera = true; lapSeen = -1; gasAt = 0; launched = false; ghost.use(r.rain, carAt(me.car).id); }
    startAt = r.startAt; bannerUntil = 0;
  }
  if (r.phase === "racing" && before && me.best !== null && before.best !== me.best && me.finish === null) text($("last"), `Best lap ${clock(me.best)}`);
  if (r.phase === "countdown") text($("last"), "");
  if (me.finish !== null && before?.finish === null) { bannerUntil = performance.now() + 3500; }

  const playing = (r.phase === "countdown" || r.phase === "racing") && !me.waiting;
  show(playing ? "race" : "lobby");
  const results = r.phase === "results", finished = [...r.players].filter((p) => !p.waiting).sort((a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || (net.latest()?.get(b.id)?.[7] ?? 0) - (net.latest()?.get(a.id)?.[7] ?? 0));
  if (results) rows($("lobby-list"), finished, (p) => (p.finish === null ? "Did not finish" : clock(p.finish)), "span");
  else rows($("lobby-list"), r.players.filter((p) => !p.bot || r.phase !== "lobby"), (p) => (p.id === r.host && !r.open ? "Host" : p.waiting ? "Next race" : carAt(p.car).name), "span");
  const place = finished.findIndex((p) => p.id === net.id);
  text($("lobby-title"), results && !me.waiting && me.finish !== null ? ["You won", "Second place", "Third place"][place] ?? `${place + 1}th place` : results ? "Race over" : me.waiting ? "Race in progress" : r.open ? "Finding drivers" : `Room ${r.code}`);
  $("start").hidden = r.phase !== "lobby" || r.host !== net.id;
  $("copy").hidden = results;
};
let startAt = 0, lapSeen = -1, gasAt = 0, launched = false, gapsAt = 0;
net.onFix = (x, z, h) => car.set(x, z, h);
net.onClose = (why) => toMenu(why);

// ---------- map ----------
const map = $<HTMLCanvasElement>("map"), mc = map.getContext("2d")!;
const xs = SAMPLES.map((s) => s.x), zs = SAMPLES.map((s) => s.z), mx = Math.min(...xs), mz = Math.min(...zs), scale = Math.min(280 / (Math.max(...xs) - mx), 160 / (Math.max(...zs) - mz));
const toMap = (x: number, z: number) => [10 + (x - mx) * scale, 10 + (z - mz) * scale] as const;
const course = new Path2D(); SAMPLES.forEach((s, i) => { const [x, y] = toMap(s.x, s.z); if (i) course.lineTo(x, y); else course.moveTo(x, y); }); course.closePath();
function drawMap() {
  mc.clearRect(0, 0, 300, 180); mc.lineJoin = "round";
  mc.strokeStyle = "rgb(3 8 18 / .8)"; mc.lineWidth = 9; mc.stroke(course); mc.strokeStyle = "#cfe3ea"; mc.lineWidth = 3.5; mc.stroke(course);
  for (const p of net.room?.players ?? []) {
    const m = models.get(p.id); if (!m || p.id === net.id) continue;
    const [x, y] = toMap(m.position.x, m.position.z); mc.fillStyle = COLORS[p.color]; mc.beginPath(); mc.arc(x, y, 5.5, 0, 7); mc.fill();
  }
  if (me) { const [x, y] = toMap(car.x, car.z); mc.fillStyle = COLORS[me.color]; mc.strokeStyle = "#fff"; mc.lineWidth = 3; mc.beginPath(); mc.arc(x, y, 7, 0, 7); mc.fill(); mc.stroke(); }
}

function hud(now: number) {
  const r = net.room; if (!r || !me) return;
  const latest = net.latest(), prog = (p: PlayerInfo) => (p.id === net.id ? progress : latest?.get(p.id)?.[7] ?? -99);
  const order = r.players.filter((p) => !p.waiting).sort((a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || prog(b) - prog(a));
  const place = order.findIndex((p) => p.id === net.id);
  text($("place").children[0], String(place + 1)); text($("place").children[1], `/${order.length}`);
  text($("lap"), `Lap ${Math.min(LAPS, Math.max(1, Math.floor(progress / LENGTH) + 1))} of ${LAPS}`);
  text($("time"), clock(me.finish ?? now - r.startAt));
  const key = order.map((p) => p.id).join();
  if ($("board").dataset.key !== key) { $("board").dataset.key = key; rows($("board"), order, () => "", "i"); }
  if (performance.now() > gapsAt) {
    gapsAt = performance.now() + 250;
    order.forEach((p, i) => { const li = $("board").children[i], gap = (prog(p) - progress) / Math.max(25, Math.abs(car.vf)); if (li) text(li.lastElementChild!, p.finish !== null ? "finished" : p.id === net.id ? "" : `${gap >= 0 ? "+" : "-"}${Math.abs(gap).toFixed(1)}`); });
  }
  text($("state"), car.turbo > 0 ? "Turbo" : car.charge > 1.1 ? "Big turbo ready" : car.charge > 0.45 ? "Turbo ready" : car.draft > 0.5 ? "Slipstream" : "");
  $("boost").classList.toggle("ready", car.charge > 0.45);
  text($("speed").children[0], String(Math.round(Math.abs(car.vf) * 3.6)));
  ($("boost").firstElementChild as HTMLElement).style.transform = `scaleX(${car.boost.toFixed(3)})`;
  drawMap();

  const left = (r.startAt - now) / 1000, big = $("big");
  let msg = "", small = false;
  if (left > 0) {
    const n = Math.ceil(left); if (n <= 3) { msg = String(n); if (beeped !== n) { beeped = n; sound.beep(false); } }
  } else if (left > -1) { msg = performance.now() < noteUntil ? note : "GO"; small = msg !== "GO"; if (beeped !== -1) { beeped = -1; sound.beep(true); } }
  else if (performance.now() < bannerUntil) msg = "Finished";
  else if (car.wrongWay) { msg = "Wrong way"; small = true; }
  else if (performance.now() < noteUntil) { msg = note; small = true; }
  text(big, msg); big.classList.toggle("small", small);
}
/** Times this lap, saves it if it is the quickest, and moves the ghost of the quickest so far. */
function ghostLap(now: number, dt: number) {
  const r = net.room!, lap = Math.max(0, Math.floor(progress / LENGTH));
  if (now < r.startAt || me!.finish !== null) { ghostCar.visible = false; return; }
  if (lap > lapSeen) {
    const record = lapSeen >= 0 ? ghost.finish(now) : null;
    const news = [lap === LAPS - 1 ? "Final lap" : "", record ? `New best lap ${clock(record)}` : ""].filter(Boolean).join(". ");
    if (news) call(news, 2400);
    ghost.begin(lapSeen < 0 ? r.startAt : now); lapSeen = lap;
  }
  ghost.sample(now, car.x, car.z, car.h);
  const g = ghost.at(now);
  ghostCar.visible = !!g;
  if (!g) return;
  const n = nearest(g.x, g.z);
  ghostCar.pose(g.x, n.y, g.z, g.h, n.ty * (Math.sin(g.h) * n.tx + Math.cos(g.h) * n.tz), g.v, 0, 0, 0, dt);
  ghostCar.userData.fade.value = Math.max(0, Math.min(1, (Math.hypot(g.x - engine.camera.position.x, g.z - engine.camera.position.z) - 5) / 6));
}
function lobbyText(now: number) {
  const r = net.room; if (!r || !me) return;
  const s = r.until ? Math.max(0, Math.ceil((r.until - now) / 1000)) : 0;
  text($("lobby-sub"), r.phase === "results" ? `Back to the start in ${s} s` : me.waiting ? "You are in the next one. Watch the leaders until then."
    : (r.open ? `Starting in ${s} s. Computer drivers fill any empty places.` : r.host === net.id ? "Invite friends with the link, then start when everyone is in." : "Waiting for the host to start.") + (r.rain ? " Rain is falling, so expect less grip." : ""));
}

// ---------- main loop ----------
const focus = new THREE.Vector3(), camPos = new THREE.Vector3(), look = new THREE.Vector3(), want = new THREE.Vector3();
let camH = 0, snapCamera = true, reversed = false, last = performance.now(), acc = 0, shake = 0, slow = 0, tour = 60;
let pace = 1 / 60, capped = false, check: { at: number; pace: number; from: Quality } | null = null;
const idle = { steer: 0, gas: 0, brake: 0, drift: false, boost: false };

function frame(t: number) {
  requestAnimationFrame(frame);
  const raw = (t - last) / 1000, dt = Math.min(0.1, Math.max(0, raw)); last = t;
  const now = net.now(), r = net.room, racing = screenName === "race" && !!me;
  const cam = engine.camera;

  if (quality.value === "auto" && raw < 0.5 && document.visibilityState === "visible") {
    // step down after about two seconds below 45 fps. If that made no difference, the browser or
    // screen is limiting the frame rate, not the graphics, so go back up and leave it alone.
    pace += (raw - pace) * 0.05;
    if (check && t > check.at) { if (pace > check.pace * 0.88) { engine.setQuality(check.from); capped = true; } check = null; slow = 0; }
    if (!check && !capped) {
      slow = Math.max(0, slow + (raw > 1 / 45 ? raw : -raw * 0.7));
      if (slow > 2 && engine.quality !== "low") { check = { at: t + 2500, pace, from: engine.quality }; engine.setQuality(engine.quality === "high" ? "medium" : "low"); slow = 0; }
    }
  }

  const seen: { x: number; z: number }[] = [];
  for (const p of r?.players ?? []) {
    const m = models.get(p.id); if (!m || (p.id === net.id && (racing || r!.phase === "lobby"))) continue;
    const s = net.remote(p.id);
    if (!s) { const g = at(-(10 + p.slot * 7), p.slot % 2 ? 3.4 : -3.4); m.pose(g.x, g.y, g.z, Math.atan2(g.tx, g.tz), g.ty, 0, 0, 0, 0, dt); continue; }
    const n = nearest(s.x, s.z);
    m.pose(s.x, n.y, s.z, s.h, n.ty * (Math.sin(s.h) * n.tx + Math.cos(s.h) * n.tz), s.v, s.st, s.f, 0, dt);
    seen.push(s);
    if (s.f & DRIFT && Math.random() < dt * 30) smoke.emit(s.x - Math.sin(s.h) * 1.5, n.y + 0.2, s.z - Math.cos(s.h) * 1.5, 0, 1, 0);
  }

  let s = tour;
  if (racing && me && r) {
    const go = now >= r.startAt, input = go && me.finish === null ? readControls() : me.finish !== null ? { ...idle, brake: car.vf > 12 ? 0.4 : 0, gas: car.vf < 10 ? 0.3 : 0 } : idle;
    // after the flag the car coasts along the road by itself
    if (me.finish !== null) { const a = at(car.near.s + 14), d = Math.atan2(a.x - car.x, a.z - car.z) - car.h; input.steer = Math.max(-1, Math.min(1, -Math.atan2(Math.sin(d), Math.cos(d)) * 3)); }
    // pressing drive in the last moment before GO gives a flying start
    if (!launched) {
      const gas = readControls().gas > 0.5;
      if (gas && !gasAt) gasAt = now; else if (!gas) gasAt = 0;
      if (go) { launched = true; if (!touch && gasAt && r.startAt - gasAt < 550 && now - r.startAt < 500) { car.turbo = 1.2; sound.whoosh(); call("Perfect start"); } }
    }
    acc = Math.min(acc + raw, 0.5); // catch up after slow frames, so nobody races in slow motion
    car.wet = r.rain && !SAMPLES[car.near.i].tunnel ? 1 : 0; // the tunnel stays dry
    while (acc >= 1 / 120) { acc -= 1 / 120; if (go) car.step(1 / 120, input, seen); }
    progress += deltaS(progress, car.near.s);
    ghostLap(now, dt);
    const n = car.near, along = Math.sin(car.h) * n.tx + Math.cos(car.h) * n.tz;
    // draw the car where it is between two physics steps, so motion is smooth on any screen
    const px = car.x + (Math.sin(car.h) * car.vf - Math.cos(car.h) * car.vl) * acc, pz = car.z + (Math.cos(car.h) * car.vf + Math.sin(car.h) * car.vl) * acc;
    models.get(net.id)?.pose(px, n.y, pz, car.h, n.ty * along, car.vf, car.steer, car.flags, car.vl, dt, car.wheel);
    if (t - lastSent > 48 && go) { lastSent = t; net.send({ t: "s", x: +car.x.toFixed(2), z: +car.z.toFixed(2), h: +car.h.toFixed(3), v: +car.vf.toFixed(1), st: +car.steer.toFixed(2), f: car.flags }); }

    if (Math.abs(car.vl) > 6 && Math.random() < dt * 60) { const k = Math.random() < 0.5 ? 0.8 : -0.8; smoke.emit(px - Math.sin(car.h) * 1.4 - Math.cos(car.h) * k, n.y + 0.2, pz - Math.cos(car.h) * 1.4 + Math.sin(car.h) * k, 0, 1.2, 0); }
    if (car.padHit) { car.padHit = false; sound.whoosh(); }
    if (car.charge > 0.45 && Math.random() < dt * 50) smoke.emit(px - Math.sin(car.h) * 1.7 + (Math.random() - 0.5) * 1.6, n.y + 0.15, pz - Math.cos(car.h) * 1.7, (Math.random() - 0.5) * 5, 2 + Math.random() * 3, (Math.random() - 0.5) * 5, true);
    if (car.bump > 0.12) {
      sound.hit(car.bump); shake = Math.min(1, car.bump);
      const side = Math.sign(n.lat); if (Math.abs(n.lat) > WALL - 0.1) for (let i = 0; i < 12; i++) smoke.emit(px - n.tz * side, n.y + 0.5, pz + n.tx * side, n.tx * car.vf * 0.6 + (Math.random() - 0.5) * 8, Math.random() * 5, n.tz * car.vf * 0.6 + (Math.random() - 0.5) * 8, true);
    }
    car.bump = 0; shake *= Math.exp(-dt * 7);
    sound.update(true, car.vf, input.gas, Math.abs(car.vl) * 0.7, !!(car.flags & BOOST));

    // chase camera, or on the bonnet; holding Q turns either round
    const v = Math.abs(car.vf), boosting = !!(car.flags & BOOST), reverse = lookingBehind(), bonnet = view === 2;
    if (reverse !== reversed) { reversed = reverse; snapCamera = true; }
    // follow partly the nose and partly the way the car is really moving, so slides can be seen
    const aim = car.h - 0.4 * Math.atan2(car.vl, Math.max(8, car.vf));
    if (snapCamera || bonnet) camH = bonnet ? car.h : aim;
    camH += Math.atan2(Math.sin(aim - camH), Math.cos(aim - camH)) * (bonnet ? 0 : 1 - Math.exp(-dt * 7.5));
    const dir = reverse ? -1 : 1, dx = Math.sin(camH) * dir, dz = Math.cos(camH) * dir;
    const back = bonnet ? (reverse ? 2.6 : -0.95) : (view === 1 ? 9.2 : 6.1) + v * 0.018, up = bonnet ? 1.02 : view === 1 ? 3.5 : 2.25;
    const behind = nearest(px - dx * back, pz - dz * back, n.i);
    want.set(px - dx * back, (bonnet ? behind.y : Math.max(behind.y, n.y - 1)) + up, pz - dz * back);
    camPos.set(want.x, snapCamera || bonnet ? want.y : camPos.y + (want.y - camPos.y) * (1 - Math.exp(-dt * 10)), want.z);
    look.set(px + dx * 9, n.y + (bonnet ? 0.8 : 1.05) + n.ty * along * dir * 9, pz + dz * 9);
    cam.position.copy(camPos);
    if (!calm.matches) cam.position.add(want.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake * 0.35));
    cam.lookAt(look);
    const fov = 62 + (calm.matches ? 0 : v * 0.16 + (boosting ? 9 : 0));
    cam.fov += (fov - cam.fov) * (snapCamera ? 1 : 1 - Math.exp(-dt * 5)); cam.updateProjectionMatrix();
    engine.rush += ((calm.matches ? 0 : Math.max(0, v - 45) / 30 + (boosting ? 0.35 : 0)) - engine.rush) * (1 - Math.exp(-dt * 6));
    snapCamera = false;
    focus.set(px + Math.sin(car.h) * 35, n.y, pz + Math.cos(car.h) * 35);
    engine.headlight.intensity = 260;
    engine.headlight.position.set(px + Math.sin(car.h) * 1.8, n.y + 0.75, pz + Math.cos(car.h) * 1.8);
    engine.headlight.target.position.set(px + Math.sin(car.h) * 30, n.y - 0.4 + n.ty * along * 30, pz + Math.cos(car.h) * 30);
    s = car.near.s;
    hud(now); cam.updateMatrixWorld(); drawTags(r.players);
  } else {
    // tour of the track behind the menus, or following the leader while waiting
    ghostCar.visible = false;
    sound.update(false, 0, 0, 0, false); engine.rush = 0; engine.headlight.intensity = 0; snapCamera = true;
    const latest = r && r.phase !== "lobby" ? net.latest() : undefined;
    if (r?.phase === "lobby" && me) for (const p of r.players) { const g = at(-(10 + p.slot * 7), p.slot % 2 ? 3.4 : -3.4); models.get(p.id)?.pose(g.x, g.y, g.z, Math.atan2(g.tx, g.tz), g.ty, 0, 0, 0, 0, dt); }
    if (r?.phase === "lobby") {
      const a = calm.matches ? 0.5 : 0.5 + Math.sin(t / 5000) * 0.25, g = at(-14), h = Math.atan2(g.tx, g.tz) + a;
      cam.position.set(g.x + Math.sin(h) * 14, g.y + 2.4, g.z + Math.cos(h) * 14); cam.lookAt(g.x, g.y + 0.8, g.z); s = LENGTH - 14;
    } else {
      if (latest?.size) { const lead = [...latest.values()].sort((a, b) => b[7] - a[7])[0], q = net.remote(lead[0]); tour = ((q?.progress ?? lead[7]) - 9 + LENGTH) % LENGTH; }
      else if (!calm.matches) tour = (tour + dt * 11) % LENGTH;
      s = tour;
      const p = at(tour, Math.sin(tour / 80) * 2.5), q = at(tour + 22);
      cam.position.set(p.x, p.y + 2.3, p.z); cam.lookAt(q.x, q.y + 1.9, q.z);
    }
    cam.fov = 62; cam.updateProjectionMatrix();
    const p = at(s + 30); focus.set(p.x, p.y, p.z);
    lobbyText(now);
  }
  const covered = SAMPLES[at(s).i].tunnel, wet = !!r?.rain;
  shared.uRain.value = wet ? 1 : 0;
  rain.update(wet && !covered, cam.position, dt); sound.setRain(!wet ? 0 : covered ? 0.25 : 1);
  smoke.update(dt, canvas.height);
  engine.render(t / 1000, s, focus);
}
applyQuality();
if (import.meta.env.DEV) Object.assign(window, { game: { engine, car, net, models, setTour: (v: number) => (tour = v) } });
requestAnimationFrame((t) => { last = t; frame(t); if (screenName === "loading") show("menu"); });
