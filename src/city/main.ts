import "@fontsource/saira-condensed/500.css";
import "@fontsource/saira-condensed/700.css";
import "@fontsource/saira-condensed/800.css";
import "./city.css";
import * as THREE from "three";
import { directOnly } from "./batch.ts";
import { FINISHES, GARAGE, garageAt, LOOKS, looks, NITRO_LEVEL, pack, paintHex, paintMark, PAINTS, SPOILERS, STICKERS, tuned, WHEELS } from "../../shared/garage.ts";
import { ground, repairAt, repairs, roadAt, spawn, touch } from "../../shared/city.ts";
import { closest, route } from "../../shared/nav.ts";
import { hourAt, monthAt, MONTHS, steady, WEATHERS, weatherAt } from "../../shared/clock.ts";
import { BOOST, BRAKE, copOwner, DRIFT, SIREN, type PlayerInfo, type RoomInfo } from "../../shared/protocol.ts";
import { Sound } from "../audio.ts";
import { CarPhysics } from "../car-physics.ts";
import type { Level } from "./engine.ts";
import { shared } from "../gfx/patch.ts";
import { Debris, Skids } from "../gfx/wreck.ts";
import type { Solid } from "../bodies.ts";
import { honking, lookingBehind, padKeys, readControls, rumble, touch as touchScreen } from "../input.ts";
import { Net } from "../net.ts";
import { career, LEVELS } from "./career.ts";
import { CityCar } from "./cars.ts";
import { Crowd } from "./crowd.ts";
import { CityEngine } from "./engine.ts";
import { drawMap, gearbox } from "./hud.ts";
import { accepts, chaseParts, duels, Life, nextRival, races, shown, spots, WANTED, type Race, type Spot } from "./life.ts";
import { setTime, U } from "./light.ts";
import { TrafficLights } from "./lights3d.ts";
import { Rain, Smoke } from "./weather.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const text = (el: Element, s: string) => { if (el.textContent !== s) el.textContent = s; };
const calm = matchMedia("(prefers-reduced-motion: reduce)");

await document.fonts.load("800 82px 'Saira Condensed'").catch(() => {});
await new Promise((r) => setTimeout(r, 30)); // let the loading message show before the heavy work
const canvas = $<HTMLCanvasElement>("view");
let engine: CityEngine;
try { engine = new CityEngine(canvas); }
catch (e) { text($("loading"), "This game needs WebGL 2. Turn on hardware acceleration in your browser, or try another browser."); throw e; }

const net = new Net(), sound = new Sound(), car = new CarPhysics(), smoke = new Smoke(), rain = new Rain(), crowd = new Crowd(), life = new Life(), debris = new Debris(), skids = new Skids(), signs = new TrafficLights(), models = new Map<number, CityCar>(), heights = new Map<number, number>();
car.world = { touch, ground }; engine.scene.add(smoke, directOnly(rain), crowd, life, debris, skids, signs);
let me: PlayerInfo | undefined, screenName = "loading", lastSent = 0, lastCops = 0, copsOut = false, placed = false; const cops = new Map<number, CityCar>();
let room = new URLSearchParams(location.search).get("room")?.toUpperCase();

// ---------- menus ----------
const inCity = () => !!me && !!net.room; let from = "home";
function show(s: string) { if (s === screenName) return; screenName = s; document.body.dataset.screen = s; if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); if (s === "garage") drawGarage(); if (s === "home") drawDriver(); if (s === "wanted") drawWanted(); if (matchMedia("(hover: hover)").matches || s !== "home") ({ home: $("play"), pause: $("resume"), garage: $("onward") } as Record<string, HTMLElement>)[s]?.focus({ preventScroll: true }); }
const nameInput = $<HTMLInputElement>("name"); nameInput.value = localStorage.getItem("name") ?? "";
const invited = () => { text($("play").querySelector("b")!, room ? "Join your friend" : "Drive"); text($("play").querySelector("small")!, room ? `City ${room} is waiting for you` : "Free roam, races and police in Kuala Lumpur"); }; invited();
let color = Number(localStorage.getItem("color") ?? 0); if (!Number.isInteger(color) || color < 0 || color >= LOOKS) color = 0;
let kind = Number(localStorage.getItem("cityCar") ?? 0); if (!(kind in GARAGE) || !career.open(kind)) kind = 0;
const make = (tag: string, cls = "", inside = "") => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = inside; return e; };
function drawDriver() { text($("d-level"), String(career.level)); text($("d-cash"), `RM ${Math.round(career.cash)}`); text($("d-wins"), `${career.races} of ${races.length}`); $("d-part").style.width = `${career.part * 100}%`; }

// the garage: first the car, then its paint, then its upgrades. `look1` is the car on show, which may still be locked
let step = 0, look1 = kind, stage: CityCar | null = null, stageId = -1, orbit = 0, tilt = 0, dragging = 0;
const STEPS = $("steps").querySelectorAll("button"); STEPS.forEach((b, i) => b.addEventListener("click", () => go(i)));
const go = (n: number) => { if (n > 0 && !career.open(look1)) return; step = n; sound.tick(); drawGarage(); };
$("cars").append(...GARAGE.map((c, i) => { const li = make("li"), b = make("button", "", c.name) as HTMLButtonElement; b.type = "button"; b.append(make("small")); b.addEventListener("click", () => pick(i)); li.append(b); return li; }));
function pick(i: number) { look1 = (i + GARAGE.length) % GARAGE.length; if (career.open(look1)) { kind = look1; localStorage.setItem("cityCar", String(kind)); } sound.tick(); drawGarage(); }
$("prev").addEventListener("click", () => pick(look1 - 1)); $("next").addEventListener("click", () => pick(look1 + 1));
const choose = (box: HTMLElement, names: string[], part: keyof ReturnType<typeof looks>, paint = false) => box.append(...names.map((n, i) => { const b = make("button", "", paint ? "" : n) as HTMLButtonElement; b.type = "button"; b.setAttribute("role", "radio"); b.title = n; if (paint) { b.setAttribute("aria-label", n); b.style.setProperty("--c", paintHex(i)); } b.addEventListener("click", () => { color = pack({ ...looks(color), [part]: i }); localStorage.setItem("color", String(color)); stage?.repaint(color); sound.tick(); drawGarage(); }); return b; }));
choose($("swatches"), PAINTS.map((p) => p[0]), "paint", true); choose($("finish"), FINISHES, "finish"); choose($("wheels"), WHEELS, "wheels"); choose($("spoiler"), SPOILERS, "spoiler"); choose($("sticker"), STICKERS, "sticker");
/** Three upgrades for the chosen car, paid for with prize money, and nitro, which comes with the driver's level. */
const PARTS = [["Engine", "More horsepower and top speed"], ["Tyres", "More grip in every corner"], ["Nitro tank", "Nitro lasts longer"]];
$("tune").append(...PARTS.map(([name, what], k) => { const b = make("button") as HTMLButtonElement; b.type = "button"; const bar = make("em"); bar.append(make("i"), make("i"), make("i")); b.append(make("b", "", name), make("small", "", what), bar, make("small")); b.addEventListener("click", () => { if (career.buy(kind, k)) { sound.whoosh(); drawGarage(); b.focus(); } }); return b; }));
function drawGarage() {
  const c = GARAGE[look1], open = career.open(look1), t = tuned(look1, career.tunes[look1]), lost = career.lost[look1], g = $("garage"); g.dataset.step = String(step); STEPS.forEach((b, i) => { b.toggleAttribute("aria-current", i === step); b.disabled = i > 0 && !open; });
  text($("car-class"), `${{ front: "Front", rear: "Rear", all: "All" }[c.drive]}-wheel drive, ${c.mass} kg`); text($("car-name"), c.name); text($("car-note"), step === 1 ? `${PAINTS[color % 16][0]}, ${FINISHES[looks(color).finish].toLowerCase()}` : c.note);
  $("stats").replaceChildren(...([["Horsepower", `${Math.round(t.hp * (1 - lost))} HP`, (t.hp * (1 - lost)) / 1275], ["Top speed", `${Math.round(t.top)} km/h`, (t.top - 120) / 220], ["0 to 100 km/h", `${t.t100.toFixed(1)} s`, 2 / t.t100], ["Handling", `${t.grip.toFixed(2)} g`, (t.grip - 1.9) / 1.6]] as [string, string, number][]).map(([n, v, f]) => { const d = make("div"), b = make("i", "bar"), s = make("s"); s.style.width = `${Math.min(100, Math.max(4, f * 100))}%`; b.append(s); d.append(make("dt", "", n), make("dd", "", v), b); return d; }));
  text($("lock"), open ? (lost ? `The police took ${Math.round(lost * 100)}% of this car's horsepower. Drive through a repair shop to get it back.` : "") : `Locked. Reach driver level ${LEVELS[look1]} or win ${races[look1 - 1]?.name ?? "a race"}.`);
  [...$("cars").children].forEach((li, i) => { const b = li.firstElementChild!; b.toggleAttribute("aria-current", i === look1); b.classList.toggle("shut", !career.open(i)); text(b.lastElementChild!, career.open(i) ? `${tuned(i, career.tunes[i]).hp} HP` : `Level ${LEVELS[i]}`); if (i === look1) li.scrollIntoView({ block: "nearest", inline: "center" }); });
  [...$("swatches").children].forEach((b, i) => b.setAttribute("aria-checked", String(i === color % 16))); for (const k of ["finish", "wheels", "spoiler", "sticker"] as const) [...$(k).children].forEach((b, i) => b.setAttribute("aria-checked", String(i === looks(color)[k])));
  [...$("tune").children].forEach((e, k) => { const b = e as HTMLButtonElement, p = career.price(kind, k), l = career.tunes[kind][k]; [...b.querySelector("em")!.children].forEach((d, i) => d.classList.toggle("on", i < l)); text(b.lastElementChild!, k === 2 && !career.nitro ? `Opens at level ${NITRO_LEVEL}` : p ? `RM ${p}` : "Fully upgraded"); b.disabled = !p || p > career.cash || (k === 2 && !career.nitro); });
  text($("purse"), `Level ${career.level}   RM ${Math.round(career.cash)}`); const on = $<HTMLButtonElement>("onward"); on.disabled = !open; text(on, open ? ["Choose paint", "Upgrades", "Drive"][step] : "Locked");
  if (stageId !== look1) { stageId = look1; const was = stage; stage = new CityCar(color, c.id, nameInput.value.trim()); engine.scene.add(stage); setTimeout(() => was?.dispose(), 90); }
}
$("onward").addEventListener("click", () => (step < 2 ? go(step + 1) : join(false)));
for (const b of document.querySelectorAll(".back")) b.addEventListener("click", back);
function back() { sound.tick(); if (screenName === "garage") { if (step) go(step - 1); else { look1 = kind; drawGarage(); show("home"); } } else if (screenName === "settings" || screenName === "wanted") show(from); else if (screenName === "pause") show("race"); }
for (const b of document.querySelectorAll(".settings-open")) b.addEventListener("click", () => { from = screenName; show("settings"); });
for (const b of document.querySelectorAll(".wanted-open")) b.addEventListener("click", () => { sound.tick(); from = screenName; show("wanted"); });
/** Where the driver wants to go, and the way there for the map. */
let goal: Spot | null = null, way: { x: number[]; z: number[] } | null = null, wayAt = 0;
function guide(t: number) {
  if (!goal || life.race || life.getaway) { way = null; return; } if (Math.hypot(goal.x - car.x, goal.z - car.z) < 9) { goal = null; way = null; return; } if (t < wayAt) return; wayAt = t + 2500;
  const w = route(closest(car.x, car.z, car.y), closest(goal.x, goal.z)); way = w ? { x: w.map((q) => q[0]), z: w.map((q) => q[1]) } : null;
}
function drawWanted() {
  const next = nextRival(); $("list").replaceChildren(...WANTED.map((_, n) => { const k = 9 - n, w = WANTED[k], beaten = career.wins.has(20 + k), on = accepts(k), li = make("li"), b = make("button", beaten ? "beaten" : k === next ? "next" : "") as HTMLButtonElement, box = make("span"); b.type = "button"; b.disabled = !on && !beaten; box.append(make("b", "", w.name), make("small", "", `${GARAGE[w.car].name}. ${w.about}`)); b.append(make("i", "", String(10 - k)), box, make("em", "", beaten ? "Beaten" : on ? "Find them" : k === next ? `Win ${Math.min(8, k + 1)} race${k ? "s" : ""}` : "Locked")); b.addEventListener("click", () => { goal = duels.find((d) => d.tier === k) ?? null; wayAt = 0; sound.tick(); if (inCity()) show("race"); else join(false); }); li.append(b); return li; }));
  $("wanted").scrollTop = 0; if (innerHeight < 700) requestAnimationFrame(() => $("list").querySelector(".next")?.scrollIntoView({ block: "center" }));
  const m = career.best, clock1 = `${Math.floor(m.chase / 60)} min ${m.chase % 60} s`; $("best").replaceChildren(...[["Your place", next < 0 ? "Number 1" : next ? `Number ${11 - next}` : "Not on the list yet"], ["Fastest speed trap", m.trap ? `${m.trap} km/h` : "None yet"], ["Longest escape", m.chase ? clock1 : "None yet"], ["Best pay from a chase", m.bounty ? `RM ${m.bounty}` : "None yet"]].map(([a, b]) => { const d = make("div"); d.append(make("dt", "", a), make("dd", "", b)); return d; }));
}
$("enter").addEventListener("click", () => { sound.start(); sound.tick(); show("home"); }); $("garage-open").addEventListener("click", () => { step = 0; show("garage"); }); $("coast").addEventListener("click", () => { location.href = "/race.html"; });
$("resume").addEventListener("click", () => show("race")); $("menu-open").addEventListener("click", () => show("pause")); $("restart").addEventListener("click", () => { life.reset(); net.send({ t: "home" }); show("race"); });
canvas.addEventListener("pointerdown", (e) => { if (screenName === "garage") { dragging = e.clientX; canvas.setPointerCapture(e.pointerId); } }); canvas.addEventListener("pointermove", (e) => { if (!dragging) return; orbit -= (e.clientX - dragging) * 0.008; tilt = Math.max(-0.4, Math.min(1.6, tilt + e.movementY * 0.008)); dragging = e.clientX; }); for (const k of ["pointerup", "pointercancel"]) canvas.addEventListener(k, () => { dragging = 0; });
const busy = (on: boolean) => { for (const id of ["play", "create", "onward"]) $<HTMLButtonElement>(id).disabled = on; };
function join(create: boolean) { localStorage.setItem("name", nameInput.value.trim()); text($("notice"), ""); sound.start(); busy(true); net.connect(nameInput.value, { color, car: kind, roam: true, create, ...(room && !create ? { room } : {}) }); }
function toMenu(message = "") { life.reset(); sound.siren(0); sound.blades(0); $("go").hidden = true; net.leave(); history.replaceState(null, "", location.pathname); me = undefined; placed = inRoom = false; room = undefined; document.body.classList.remove("film"); document.body.dataset.chase = ""; invited(); busy(false); text($("notice"), message); for (const m of models.values()) m.dispose(); models.clear(); clearTags(); show("home"); }
$("play").addEventListener("click", () => join(false)); $("create").addEventListener("click", () => join(true)); $("leave").addEventListener("click", () => toMenu());
$("copy").addEventListener("click", async () => { const link = `${location.origin}/?room=${net.room?.code}`, small = $("copy").querySelector("small")!; try { await navigator.clipboard.writeText(link); text(small, "Link copied. Send it to a friend"); } catch { prompt("Copy this invite link", link); } setTimeout(() => text(small, "Copy the link to this city"), 2600); });
// progress travels between devices as a line of text; loading one replaces what is here, so it asks first
$("code-copy").addEventListener("click", async () => { const code = career.code({ car: kind, color }); try { await navigator.clipboard.writeText(code); text($("code-note"), "Code copied. It holds your level, cash, cars and records."); } catch { $<HTMLInputElement>("code").value = code; $<HTMLInputElement>("code").select(); text($("code-note"), "Copy the code from the box."); } });
$("code-load").addEventListener("click", () => {
  const box = $<HTMLInputElement>("code"), b = $("code-load"); if (!box.value.trim()) { text($("code-note"), "Paste a code into the box first."); return; } if (inCity()) { text($("code-note"), "Leave the city first, then load the code."); return; }
  if (b.textContent !== "Replace") { text(b, "Replace"); text($("code-note"), `This replaces the progress on this device: level ${career.level}, RM ${Math.round(career.cash)}. Press Replace to go on.`); setTimeout(() => text(b, "Load code"), 8000); return; }
  text(b, "Load code"); const look = career.load(box.value); if (!look) { text($("code-note"), "That code is not complete. Copy all of it and try again."); return; }
  kind = look1 = look.car; color = look.color; localStorage.setItem("cityCar", String(kind)); localStorage.setItem("color", String(color)); stageId = -1; drawGarage(); box.value = ""; text($("code-note"), `Loaded. You are at level ${career.level} with RM ${Math.round(career.cash)}.`);
});
const muteLabel = () => text($("mute"), { all: "Music and effects", effects: "Effects only", off: "Off" }[sound.mode]);
$("mute").addEventListener("click", () => { sound.setMode(sound.mode === "all" ? "effects" : sound.mode === "effects" ? "off" : "all"); muteLabel(); }); muteLabel();
let note = "", noteUntil = 0; const call = (s: string, ms = 1600) => { note = s; noteUntil = performance.now() + ms; };

const VIEWS = ["Near view", "Far view", "Bonnet view"]; let view = Number(localStorage.getItem("view") ?? 0) % 3 || 0;
addEventListener("keydown", (e) => {
  if (e.code === "Escape") { if (screenName === "race") show("pause"); else back(); return; } if (screenName === "title" && (e.code === "Enter" || e.code === "Space")) { e.preventDefault(); $("enter").click(); return; }
  if (screenName === "garage" && step === 0 && (e.code === "ArrowLeft" || e.code === "ArrowRight")) { e.preventDefault(); pick(look1 + (e.code === "ArrowLeft" ? -1 : 1)); return; }
  if ((screenName === "home" || screenName === "pause") && (e.code === "ArrowDown" || e.code === "ArrowUp")) { const l = [...$(screenName).querySelectorAll<HTMLElement>(".menu button")], i = l.indexOf(document.activeElement as HTMLElement); l[(i + (e.code === "ArrowDown" ? 1 : l.length - 1)) % l.length].focus(); e.preventDefault(); return; }
  if (e.repeat || screenName !== "race" || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === "KeyC") { view = (view + 1) % 3; localStorage.setItem("view", String(view)); snap = true; call(VIEWS[view], 900); }
  else if (e.code === "KeyT") { if (net.room?.host === net.id) net.send({ t: "later" }); else call("Only the host can move the clock"); }
  else if (e.code === "KeyE") raceKey();
  else if (e.code === "KeyR") { life.reset(); net.send({ t: "home" }); }
});

// ---------- graphics level ----------
// drivers alone in the city may pick the weather; with friends everyone shares the live one
let forced = 0; const skyPick = $<HTMLSelectElement>("weather"); WEATHERS.forEach((w, i) => skyPick.add(new Option(w.name, String(i + 1)))); skyPick.addEventListener("change", () => { forced = Number(skyPick.value); });
const quality = $<HTMLSelectElement>("quality"); quality.value = localStorage.getItem("quality") ?? "auto"; let slow = 0;
const applyQuality = () => { localStorage.setItem("quality", quality.value); engine.setQuality(quality.value === "auto" ? (touchScreen ? "low" : "medium") : (quality.value as Level)); slow = 0; };
quality.addEventListener("change", () => { applyQuality(); quality.blur(); });

const fpsPick = $<HTMLSelectElement>("fps-pick"); fpsPick.value = localStorage.getItem("fps") === "on" ? "on" : "off"; let shown1 = 0, shownAt = 0;
fpsPick.addEventListener("change", () => { localStorage.setItem("fps", fpsPick.value); fpsPick.blur(); });

// ---------- online ----------
let inRoom = false;
net.onRoom = (r: RoomInfo) => {
  me = r.players.find((p) => p.id === net.id); if (!me) return;
  history.replaceState(null, "", `?room=${r.code}`); car.spec = tuned(me.car, career.tunes[me.car]); car.weak = career.lost[me.car]; life.sync(r.race ?? null, net.id, car, net.now());
  for (const [id, m] of models) if (!r.players.some((p) => p.id === id)) { m.dispose(); models.delete(id); }
  for (const p of r.players) if (!models.has(p.id)) { const m = new CityCar(p.color, garageAt(p.car).id, p.name); models.set(p.id, m); engine.scene.add(m); }
  if (!placed) { placed = true; const s = spawn(me.slot); car.set(s.x, s.z, s.h); car.boost = 0.4; car.flat = 0; snap = true; call("Selamat datang ke Kuala Lumpur", 3200); }
  if (!inRoom) { inRoom = true; show("race"); }
};
net.onFix = (x, z, h) => { const y = ground(x, z, car.y).y; const far = Math.hypot(x - car.x, z - car.z) > 30; car.set(x, z, h, y); if (far) snap = true; };
net.onClose = (why) => toMenu(why);

const tags = new Map<number, HTMLElement>(), spot = new THREE.Vector3();
function clearTags() { for (const t of tags.values()) t.remove(); tags.clear(); }
function drawTags(players: PlayerInfo[]) {
  for (const [id, t] of tags) if (!players.some((p) => p.id === id)) { t.remove(); tags.delete(id); }
  for (const p of players) {
    const m = models.get(p.id); if (!m || p.id === net.id) continue; let t = tags.get(p.id);
    if (!t) { t = document.createElement("span"); t.textContent = p.name; t.style.borderColor = paintMark(p.color); $("tags").append(t); tags.set(p.id, t); }
    const far = spot.copy(m.position).distanceTo(engine.camera.position); spot.y += 1.75; spot.project(engine.camera); const seen = spot.z < 1 && far > 7 && far < 140 && Math.abs(spot.x) < 1.1;
    t.style.opacity = seen ? String(Math.min(1, (140 - far) / 30)) : "0"; if (seen) t.style.transform = `translate(${((spot.x + 1) / 2) * innerWidth}px, ${((1 - spot.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
  }
}

$("go").addEventListener("click", () => { raceKey(); $("go").blur(); });
life.onGate = (g) => net.send({ t: "gate", g }); life.where = (id) => net.remote(id);
/** A race somebody else is setting up right now. */
const invite = () => { const r = net.room?.race; return r && !life.race && r.startAt - net.now() > 900 && !r.racers.some((p) => p.id === net.id) ? r : null; };
/** Joins a race that is being set up, or starts what this ring stands for: with the others in the city, or against the computer. */
function raceKey() {
  if (life.race || life.getaway) return; const r = life.near;
  if (invite()) net.send({ t: "enter" }); else if (r?.kind === "race" && !life.heat && !net.room?.race && (net.room?.players.length ?? 1) > 1) net.send({ t: "race", id: r.id, gates: (r as Race).gates.length }); else life.begin2(car, camLook);
}
/** A controller moves through the menus: to the nearest button that way. */
function padMenu() {
  for (const k of padKeys()) {
    if (screenName === "race") { if (k === "menu") show("pause"); else if (k === "race") raceKey(); else if (k === "camera") { view = (view + 1) % 3; localStorage.setItem("view", String(view)); snap = true; call(VIEWS[view], 900); } continue; }
    if (screenName === "title") { if (k === "ok" || k === "menu") $("enter").click(); continue; } const box = document.getElementById(screenName); if (!box) continue; if (k === "back" || (k === "menu" && screenName === "pause")) { back(); continue; }
    const list = [...box.querySelectorAll<HTMLElement>("button, select, input")].filter((e) => !(e as HTMLButtonElement).disabled && e.offsetParent), at = list.find((e) => e === document.activeElement); if (!at) { list[0]?.focus(); continue; }
    if (k === "ok") { if (at instanceof HTMLSelectElement) { at.selectedIndex = (at.selectedIndex + 1) % at.options.length; at.dispatchEvent(new Event("change")); at.focus(); } else at.click(); continue; }
    const p = at.getBoundingClientRect(), dx = k === "left" ? -1 : k === "right" ? 1 : 0, dy = k === "up" ? -1 : k === "down" ? 1 : 0; let best: HTMLElement | null = null, least = Infinity; for (const e of list) { const q = e.getBoundingClientRect(), x = q.x + q.width / 2 - p.x - p.width / 2, y = q.y + q.height / 2 - p.y - p.height / 2, on = x * dx + y * dy, off = Math.abs(x * dy) + Math.abs(y * dx); if (e !== at && on > 4 && on + off * 2.5 < least) { least = on + off * 2.5; best = e; } } best?.focus();
  }
}
const clockText = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
const cells = Array.from({ length: 14 }, () => make("i")); $("nitro").append(...cells, make("span", "", `Nitro at level ${NITRO_LEVEL}`));
life.busted = () => { if (!me) return; const lost = career.bust(me.car); car.weak = lost; life.notices.push({ text: `${Math.round(car.spec.mass && tuned(me.car, career.tunes[me.car]).hp * 0.1)} HP taken. ${Math.round(lost * 100)}% down until repaired`, ms: 3800 }); };
/** Level, race, police, nitro and horsepower on the screen. */
function drawLife() {
  const r = life.race, run = life.getaway, body = document.body.dataset, wait = life.waiting && life.count > 3.6 && life.shared;
  text($("h-a"), run ? clockText(Math.max(0, run.left)) : r ? (wait ? String(life.racers) : `${life.place}/${life.racers}`) : `Level ${career.level}`); text($("where"), run ? run.g.name : r ? r.name : me!.name); text($("h-b"), run ? "Lose the police before time runs out" : r ? (wait ? `${life.racers === 1 ? "driver" : "drivers"} ready, starts in ${Math.ceil(life.count)} s` : `${clockText(life.clock)}   Gate ${Math.min(life.gate + 1, r.gates.length)} of ${r.gates.length}`) : `RM ${Math.round(career.cash)}`); $("h-part").style.width = `${(run ? run.left / run.g.time : r ? life.gate / r.gates.length : career.part) * 100}%`;
  const away = life.heat > 0 && life.marks2().search; body.chase = life.heat ? (away ? "away" : "on") : ""; if (life.heat) { const c = $("chase"); text(c.children[0], life.caught > 0.02 ? "Being arrested" : away ? "Losing them" : "Pursuit"); text(c.children[1], life.caught > 0.02 ? "Keep moving" : away ? "Leave the blue circle, or stop out of sight" : `Heat ${life.heat} of 5, worth RM ${Math.round((life.bounty + 50 + life.heat * 90) / 10) * 10}`); (c.querySelector("s") as HTMLElement).style.width = `${(life.caught > 0.02 ? life.caught : away ? life.away : life.heat / 5) * 100}%`; [...$("heat").children].forEach((i, k) => i.classList.toggle("on", k < life.heat)); }
  const v = Math.abs(car.vf); text($("kmh"), String(Math.round(v * 3.6))); text($("gear"), gearbox(car.vf).gear); $("nitro").classList.toggle("locked", !career.nitro); cells.forEach((c, i) => c.classList.toggle("on", i < Math.round(car.boost * 14)));
  const full = car.spec as unknown as { hp: number }, hp = Math.round(full.hp * (1 - car.weak) * (1 - 0.4 * car.harm)); text($("hp"), hp < full.hp ? `${hp} of ${full.hp} HP${car.flat ? ", tyres burst" : ""}` : `${hp} HP`); $("hp").classList.toggle("less", hp < full.hp);
  const go = $("go"), near = life.near, asked = invite(); go.hidden = !near && !asked; if (asked) text(go, `${touchScreen ? "Tap" : "Press E"} to join ${net.room!.players.find((p) => p.id === asked.by)?.name ?? "a driver"} in ${races[asked.id]?.name}, ${Math.ceil((asked.startAt - net.now()) / 1000)} s`); else if (near) text(go, `${touchScreen ? "Tap" : "Press E"} ${near.kind === "duel" ? `to race ${WANTED[near.tier].name}, number ${10 - near.tier}` : near.kind === "getaway" ? `for ${near.name}. ${near.about}` : `to race ${near.name}, ${(near as Race).laps}`}`);
  const n = life.notices[0]; if (n && performance.now() > noteUntil) { life.notices.shift(); call(n.text, n.ms); if (n.text === "Go") sound.beep(true); else if (/^[123]$/.test(n.text)) sound.beep(false); }
}
net.onCars = (id, c) => life.brain.hear(id, c, car.x, car.z, people()); const people = () => (net.room?.players ?? []).filter((p) => p.id !== net.id).map((p) => net.remote(p.id)).filter((p) => !!p); let lastTold = 0;

// ---------- main loop ----------
/** Where the car stands in the menus: Jalan Ampang, with the towers behind. */
const STAGE = { x: 316, z: -866.2, h: -1.98 }; let slowmo = 0, lastHorn = 0, crashSide = 1, boltAt = 0; const base = new THREE.Vector3(), aimAt = new THREE.Vector3(420, 14, -690);
const camPos = new THREE.Vector3(), look = new THREE.Vector3(), want = new THREE.Vector3(), focus = new THREE.Vector3(), solo = { hour: null as number | null, cloud: null as number | null, rain: null as number | null, wet: null as number | null };
const camLook = new THREE.Vector3(0, 0, 1); let camH = 0, snap = true, reversed = false, last = performance.now(), acc = 0, shake = 0, slowHud = 0, frames = 0, pace = 1 / 60;
/** Pulls the camera in when a building is between it and the car. */
function clearView(x: number, z: number, dx: number, dz: number, back: number, y: number) { for (let d = 1.5; d <= back; d += 0.5) { const h = touch(x - dx * d, z - dz * d, 0.35, y); if (h && h.depth > 0.1) return Math.max(1.8, d - 0.6); } return back; }

function frame(t: number) {
  requestAnimationFrame(frame);
  const raw = (t - last) / 1000, dt = Math.min(0.1, Math.max(0, raw)); last = t; frames++; pace += (Math.min(raw, 0.5) - pace) * 0.05;
  padMenu(); const now = net.now(), r = net.room, driving = inCity(), playing = screenName === "race", cam = engine.camera, alone = (r?.players.length ?? 1) < 2, sky = now + (r?.skip ?? 0) * 60_000, w = forced > 0 && alone ? steady(forced - 1) : weatherAt(sky), hour = solo.hour ?? (driving ? hourAt(now, r?.skip ?? 0) : 17.45); if (!driving) Object.assign(w, { cloud: 0.3, rain: 0, wet: 0.35, mist: 0, haze: 0, heat: 0, storm: 0 });
  if (solo.cloud !== null) w.cloud = solo.cloud; if (solo.rain !== null) w.rain = solo.rain; if (solo.wet !== null) w.wet = solo.wet;
  setTime(hour, w); shared.uRain.value = w.rain;
  if (raw < 0.25 && frames > 60 && document.visibilityState === "visible") engine.adapt(raw * 1000, raw);
  if (quality.value === "auto" && raw < 0.5 && document.visibilityState === "visible" && frames > 90) { slow = Math.max(0, slow + (raw > 1 / 32 ? raw : -raw * 0.7)); if (slow > 2.5 && engine.quality !== "low") { engine.setQuality(engine.quality === "high" ? "medium" : "low"); slow = 0; } }

  const seen: Solid[] = [], dots: { x: number; z: number; color: string }[] = [];
  if (r) for (const p of r.players) {
    const m = models.get(p.id); if (!m || p.id === net.id) continue; const s = net.remote(p.id); m.visible = !!s; if (!s) continue;
    const g = ground(s.x, s.z, heights.get(p.id) ?? 0), hx = Math.sin(s.h), hz = Math.cos(s.h), g2 = ground(s.x + hx * 1.5, s.z + hz * 1.5, g.y); heights.set(p.id, g.y);
    m.pose(s.x, g.y, s.z, s.h, (g2.y - g.y) / 1.5, s.v, s.st, s.f, 0, dt); m.packed = s.progress; seen.push({ x: s.x, z: s.z, y: g.y, h: s.h, vx: hx * s.v, vz: hz * s.v, w: 0, m: garageAt(p.car).mass, free: false, hit: 0 }); dots.push({ x: s.x, z: s.z, color: paintMark(p.color) });
    if (s.f & DRIFT && Math.random() < dt * 30) smoke.emit("smoke", s.x - hx * 1.5, g.y + 0.2, s.z - hz * 1.5, 0, 0.6, 0);
  }
  // police cars that are after somebody else
  for (const id of net.latest()?.keys() ?? []) if (id < 0 && copOwner(id) !== net.id && r && !cops.has(id)) { const m = new CityCar(0, "polis", "", true); cops.set(id, m); engine.scene.add(m); }
  for (const [id, m] of cops) { if (!r || !net.latest()?.has(id)) { m.dispose(); cops.delete(id); heights.delete(id); continue; } const s = net.remote(id); if (!s) continue; const g = ground(s.x, s.z, heights.get(id) ?? 0); heights.set(id, g.y); m.pose(s.x, g.y, s.z, s.h, 0, s.v, s.st, 0, 0, dt, 0, !!(s.f & SIREN)); seen.push({ x: s.x, z: s.z, y: g.y, h: s.h, vx: Math.sin(s.h) * s.v, vz: Math.cos(s.h) * s.v, w: 0, m: 1700, free: false, hit: 0 }); }
  if (driving) {
    // a hard crash is seen in slow motion for a moment
    slowmo = Math.max(0, slowmo - raw); const still = life.waiting, rate = slowmo > 0 ? 0.28 : 1, sdt = dt * rate;
    const mine = models.get(net.id)!, input = still || !playing ? { steer: 0, gas: 0, brake: still || car.vf > 0.5 ? 1 : 0, drift: false, boost: false } : readControls(); if (still) car.vf = car.vl = 0; car.nitro = career.nitro; const around = life.begin(car, now / 1000, sdt, U.uNight.value, seen); acc = Math.min(acc + raw * rate, 0.25); car.wet = w.wet > 0.42 ? Math.max(w.rain, (w.wet - 0.42) / 0.58) : w.rain;
    while (acc >= 1 / 120) { acc -= 1 / 120; car.step(1 / 120, input, around); }
    life.update(car, sdt, camLook); sound.siren(life.siren(car.x, car.z)); sound.blades(life.chopper.near(car)); if (life.flash > 0.95) sound.shutter(); for (const q of life.smoking) if (Math.random() < dt * 22) smoke.emit("steam", q.x, q.y, q.z, 0, 1.3, 0); guide(t); drawLife(); signs.update(now / 1000, dt, car.x, car.z);
    for (const o of life.brain.horns) sound.horn(Math.max(0, 1 - Math.hypot(o.x - car.x, o.z - car.z) / 70)); if (honking() && playing && t - lastHorn > 420) { lastHorn = t; sound.horn(1, true); }
    if (r!.players.length > 1 && t - lastTold > 220) { lastTold = t; const c = life.brain.report(car.x, car.z, people()); if (c.length) net.send({ t: "cars", c }); }
    const hx = Math.sin(car.h), hz = Math.cos(car.h), px = car.x + (hx * car.vf - hz * car.vl) * acc, pz = car.z + (hz * car.vf + hx * car.vl) * acc, y = car.y + car.climb * car.vf * acc;
    models.get(net.id)?.pose(px, y, pz, car.h, car.climb, car.vf, car.steer, car.flags, car.vl, dt, car.wheel);
    if (t - lastSent > 48) { lastSent = t; net.send({ t: "s", x: +car.x.toFixed(2), z: +car.z.toFixed(2), h: +car.h.toFixed(3), v: +car.vf.toFixed(1), st: +car.steer.toFixed(2), f: car.flags, d: mine.packed }); }
    if (r!.players.length > 1 && t - lastCops > 95) { lastCops = t; const u = life.copList(); if (u.length || copsOut) net.send({ t: "cops", u }); copsOut = u.length > 0; }
    const vAbs = Math.abs(car.vf), slip = Math.abs(car.vl), locked = !!(car.flags & BRAKE) && vAbs > 9 && input.brake > 0.9, wheelAt = (i: number) => { const a = i < 2 ? 1.35 : -1.35, b = i % 2 ? 0.78 : -0.78; return [px + hx * a - hz * b, pz + hz * a + hx * b]; };
    // rubber on the road, smoke from it, and spray from the wet
    for (let i = 0; i < 4; i++) { const [a, b] = wheelAt(i), dark = Math.min(0.75, Math.max(0, slip - 3) * 0.12 + (locked ? 0.4 : 0) + (car.flat ? 0.35 : 0)) * (1 - 0.7 * car.wet) * (vAbs + slip > 2 ? 1 : 0); skids.roll(i, a, y, b, dark); if (i > 1 || locked) { if ((slip > 5 || locked) && Math.random() < dt * 34 * (1 - 0.8 * car.wet)) smoke.emit("smoke", a, y + 0.15, b, hx * car.vf * 0.25, 0.5, hz * car.vf * 0.25); } if (car.wet > 0.25 && vAbs > 8 && Math.random() < dt * vAbs * 1.1) smoke.emit("spray", a - hx * 0.5, y + 0.12, b - hz * 0.5, hx * car.vf * 0.45 + (Math.random() - 0.5) * 2, 1.3 + vAbs * 0.03, hz * car.vf * 0.45 + (Math.random() - 0.5) * 2); }
    if (car.wet > 0.3) for (const b of life.brain.bodies) { const v2 = Math.hypot(b.vx, b.vz); if (v2 > 6 && Math.abs(b.x - px) < 45 && Math.abs(b.z - pz) < 45 && Math.random() < dt * v2 * 0.7) smoke.emit("spray", b.x - Math.sin(b.h) * 1.9, (b.y ?? 0) + 0.15, b.z - Math.cos(b.h) * 1.9, b.vx * 0.4, 1.2, b.vz * 0.4); }
    const crash = car.crash.speed, cx = px + hx * car.crash.z + hz * car.crash.x, cz = pz + hz * car.crash.z - hx * car.crash.x, vx = hx * car.vf - hz * car.vl, vz = hz * car.vf + hx * car.vl;
    if (car.bump > 0.1) { sound.crash(Math.min(1, car.bump * 0.9)); rumble(car.bump, 160 + car.bump * 200); shake = Math.min(1, car.bump * 1.3); for (let i = 0; i < 6 + crash * 2; i++) smoke.emit("spark", cx, y + 0.45, cz, vx * 0.5 + (Math.random() - 0.5) * 11, Math.random() * 4.5, vz * 0.5 + (Math.random() - 0.5) * 11); }
    // hits above a walking bump leave dents, and enough of them slow the car and bend its steering
    if (crash > 3.2) { mine.hit(car.crash.x, car.crash.z, Math.min(0.95, (crash - 2.6) * 0.055)); debris.burst(cx, y + 0.6, cz, vx, vz, Math.min(60, Math.round(crash * 3)), PAINTS[me!.color % 16][1]); for (let i = 0; i < crash * 0.3; i++) smoke.emit("dust", cx, y + 0.4, cz, vx * 0.3 + (Math.random() - 0.5) * 5, 0.8, vz * 0.3 + (Math.random() - 0.5) * 5); if (crash > 13 && !life.shared && !calm.matches && slowmo <= 0) { slowmo = 1.25; crashSide = car.crash.x >= 0 ? 1 : -1; } }
    car.bump = 0; car.crash.speed = 0; car.harm = mine.harm; car.pull = (mine.dent[1] - mine.dent[2]) * -0.12;
    if (car.harm > 0.4 && Math.random() < dt * 40 * car.harm) smoke.emit("steam", px + hx * 1.6, y + 0.85, pz + hz * 1.6, hx * car.vf * 0.5, 1.4, hz * car.vf * 0.5);
    // drive through a repair shop and come out as new
    if (repairAt(car.x, car.z) >= 0) { if (mine.harm > 0 || mine.packed || car.flat || car.weak) { mine.repair(); career.mend(me!.car); car.harm = car.flat = car.weak = 0; car.pull = 0; car.boost = 1; sound.whoosh(); call("Repaired", 1600); for (let i = 0; i < 30; i++) smoke.emit("spark", px + (Math.random() - 0.5) * 2.4, y + 0.3 + Math.random(), pz + (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 5, Math.random() * 5, (Math.random() - 0.5) * 5); } else if (car.boost < 0.98) car.boost = 1; }
    const knock = engine.dressing.knock(px, pz, car.h, hx * car.vf - hz * car.vl, hz * car.vf + hx * car.vl); if (knock) { car.vf *= 1 - knock; sound.hit(Math.min(0.5, 0.12 + knock * 2)); shake = Math.max(shake, 0.2 + knock * 2); }
    shake *= Math.exp(-dt * 7); sound.update(true, car.vf, input.gas, Math.abs(car.vl) * 0.7, !!(car.flags & BOOST));

    const v = Math.abs(car.vf), boosting = !!(car.flags & BOOST), reverse = lookingBehind(), bonnet = view === 2; if (reverse !== reversed) { reversed = reverse; snap = true; }
    const aim = car.h - 0.4 * Math.atan2(car.vl, Math.max(8, car.vf)); if (snap || bonnet) camH = bonnet ? car.h : aim; camH += Math.atan2(Math.sin(aim - camH), Math.cos(aim - camH)) * (bonnet ? 0 : 1 - Math.exp(-dt * 6.5));
    const dir = reverse ? -1 : 1, dx = Math.sin(camH) * dir, dz = Math.cos(camH) * dir, far = (view === 1 ? 8.6 : 5.5) + v * 0.018, back = bonnet ? (reverse ? 2.6 : -0.95) : clearView(px, pz, dx, dz, far, y), up = bonnet ? 1.02 : (view === 1 ? 3 : 1.75) + (far - back) * 0.12;
    want.set(px - dx * back, y + up - (bonnet ? 0 : car.climb * back * dir * 0.8), pz - dz * back); camPos.set(want.x, snap || bonnet ? want.y : camPos.y + (want.y - camPos.y) * (1 - Math.exp(-dt * 10)), want.z);
    look.set(px + dx * 9, y + 1.15 + car.climb * dir * 9, pz + dz * 9); cam.position.copy(camPos);
    if (!calm.matches) cam.position.add(want.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake * 0.35 + Math.max(0, v - 40) * 0.0006)); cam.lookAt(look);
    // cinematic angles: round the car on the grid, and close by a hard crash
    const film = !life.shared && life.waiting && life.count > 3.4, ang = film ? car.h + 2.5 + life.count * 0.42 : car.h + crashSide * 1.25 + (slowmo - 0.6) * 0.5, close = film ? 4.6 : 5.2; if (film || slowmo > 0) { cam.position.set(px + Math.sin(ang) * close, y + (film ? 0.75 : 1.1), pz + Math.cos(ang) * close); if (!touch(cam.position.x, cam.position.z, 0.4, y)) cam.lookAt(px, y + 0.65, pz); else cam.position.copy(camPos), cam.lookAt(look); snap = true; } document.body.classList.toggle("film", film || slowmo > 0);
    engine.drops = w.rain * (bonnet ? 1 : 0.2); engine.flow = Math.min(1, v / 26);
    const fov = film || slowmo > 0 ? 44 : 58 + (calm.matches ? 0 : v * 0.2 + (boosting ? 8 : 0)); cam.fov += (fov - cam.fov) * (snap ? 1 : 1 - Math.exp(-dt * 5)); cam.updateProjectionMatrix();
    engine.rush += ((calm.matches ? 0 : Math.max(0, v - 40) / 32 + (boosting ? 0.35 : 0)) - engine.rush) * (1 - Math.exp(-dt * 6)); snap = film || slowmo > 0; focus.set(px + dx * 24, y, pz + dz * 24);
    const L = engine.headlight; L.intensity = 240 * U.uNight.value * (0.1 + 0.9 * mine.headlights); L.position.set(px + hx * 1.9, y + 0.75, pz + hz * 1.9); L.target.position.set(px + hx * 30, y - 0.6 + car.climb * 30, pz + hz * 30);
    if (frames % 3 === 0) drawMap($<HTMLCanvasElement>("round"), px, pz, car.h, v, { ...life.marks2(), friends: dots, races: life.race || life.getaway ? [] : spots.filter(shown).map((r) => ({ x: r.x, z: r.z, won: career.wins.has(r.id), kind: r.kind })), path: life.race?.line ?? way, goal: way && goal, heat: life.heat });
    shown1++; if (t - shownAt > 1000) { $("fps").hidden = fpsPick.value !== "on"; text($("fps"), `${Math.round((shown1 * 1000) / (t - shownAt))} fps, ${engine.renderer.domElement.width} x ${engine.renderer.domElement.height}, detail ${Math.round(engine.scale * 100)}%`); shown1 = 0; shownAt = t; }
    if (t > slowHud) { slowHud = t + 200; const m = Math.floor(((hour % 1) * 60) / 5) * 5, road = roadAt(car.x, car.z, car.y)?.r.name; text($("clock"), `${String(Math.floor(hour)).padStart(2, "0")}:${String(m).padStart(2, "0")}`); text($("sky"), `${w.name === "Sunny" && U.uNight.value > 0.5 ? "Clear" : w.name}, ${MONTHS[monthAt(sky)]}`); if (road) text($("street"), road); text($("district"), net.room!.open ? "Kuala Lumpur" : `Private city ${net.room!.code}`); }
    text($("big"), performance.now() < noteUntil ? note : ""); $("big").classList.toggle("count", /^(\d|Go)$/.test(note)); cam.updateMatrixWorld(); drawTags(r!.players);
  } else {
    // the chosen car on the street, seen from a slowly moving camera
    if (!stage) { look1 = kind; drawGarage(); } sound.update(false, 0, 0, 0, false); engine.rush = engine.drops = 0; engine.headlight.intensity = 0; snap = true; const y = ground(STAGE.x, STAGE.z, 0).y, garage = screenName === "garage", titled = screenName === "title", sway = calm.matches ? 0 : Math.sin(t / 7000) * 0.1;
    stage!.pose(STAGE.x, y, STAGE.z, STAGE.h, 0, 0, garage ? 0.5 : 0.35, 0, 0, dt); stage!.visible = true;
    // the towers stay behind the car until it is turned round in the garage
    const away = Math.atan2(STAGE.x - aimAt.x, STAGE.z - aimAt.z) + (garage ? orbit + [0.1, 0.5, -0.35][step] : titled ? 0.2 : 0.12) + sway, far = garage ? 6.2 : titled ? 7.4 : 6.6, up = garage ? 1.15 + tilt : titled ? 0.55 : 0.8, wide = innerWidth / innerHeight > 1.1 ? 1 : 0;
    want.set(STAGE.x + Math.sin(away) * far, y + up, STAGE.z + Math.cos(away) * far); if (camPos.distanceTo(want) > 60) base.copy(want); base.lerp(want, 1 - Math.exp(-dt * 3.2)); camPos.copy(base); cam.position.copy(base);
    const shift = wide * (garage ? 1.5 : titled ? 1.1 : 1.75), dx = Math.sin(away), dz = Math.cos(away); look.set(STAGE.x - dx * 2 + dz * -shift, y + (garage ? 0.55 : titled ? 1.75 : 1.25), STAGE.z - dz * 2 + dx * shift); cam.lookAt(look); cam.fov = wide ? 46 : 62; cam.updateProjectionMatrix(); focus.set(STAGE.x, y, STAGE.z);
  }
  if (stage && driving) stage.visible = false; if (!driving) engine.drops = 0;
  // tropical storms bring lightning, at the same moment for everyone
  const slot = Math.floor(now / 9000), chance = Math.abs(Math.sin(slot * 91.7) * 43758.5) % 1, since = now - slot * 9000 - 2000 * chance; if (w.storm > 0.5 && chance < 0.5 && since > 0 && since < 400) { if (boltAt !== slot) { boltAt = slot; sound.thunder(chance * 2.5); } engine.flash = calm.matches ? 0 : Math.max(0, Math.exp(-since / 60) + (since > 130 ? Math.exp(-(since - 130) / 80) * 0.8 : 0)) * 0.9; } else engine.flash = 0; engine.flash = Math.max(engine.flash, life.flash * (calm.matches ? 0.15 : 0.8));
  debris.update(dt * (slowmo > 0 ? 0.28 : 1)); rain.update(w.rain, cam, focus.y, engine.height, dt); sound.setRain(w.rain); engine.heat = calm.matches ? 0 : w.heat * Math.max(0, U.uSunDir.value.y - 0.3) * 1.5 * (1 - U.uNight.value); smoke.update(dt * (slowmo > 0 ? 0.28 : 1), engine.height); cam.getWorldDirection(camLook).setY(0).normalize(); crowd.update(cam.position.x, cam.position.z, driving ? 300 : 150, driving ? life.moving : [], camLook.x, camLook.z); engine.dressing.update(cam.position.x, cam.position.z, dt); engine.fliers.update(cam.position.x, cam.position.z, now / 1000, dt, hour, w.rain, { x: car.x, z: car.z, v: car.vf }); engine.shiny = driving ? models.get(net.id) ?? null : stage; engine.movers = driving ? life.bodies : []; engine.render(t / 1000, focus);
}
applyQuality();
if (import.meta.env.DEV) Object.assign(window, { game: { sound, life, races, career, engine, car, net, models, solo, repairs, U, pace: () => pace } });
requestAnimationFrame((t) => { last = t; frame(t); if (screenName === "loading") show(room ? "home" : "title");
  // while the title is up: whatever a drive can bring along later is made ready now, so nothing stops the game then
  const spares = [new CityCar(0, "polis", "", true), new CityCar(color, garageAt(kind).id, "")]; void Promise.all(spares.map((c) => c.ready)).then(() => engine.warm([...spares, chaseParts()])).catch((e) => console.warn(e));
});
