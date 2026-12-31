// Drives every race with a computer driver, unlocks cars, and runs a police chase, all without a screen.
import assert from "node:assert/strict";
const store = new Map<string, string>(); Object.defineProperty(globalThis, "localStorage", { value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }, configurable: true });
const t0 = performance.now(); const { races, duels, getaways, WANTED, nextRival, accepts, spots } = await import("../src/city/life.ts"), { Pilot, line } = await import("../src/city/pilot.ts"), { GARAGE } = await import("../shared/garage.ts"), { career, LEVELS, xpFor } = await import("../src/city/career.ts"), { closest, route, around, nodes } = await import("../shared/nav.ts");

assert.equal(races.length, 9, "nine races");console.log("planned in", Math.round(performance.now() - t0), "ms");
let last = 0; const log: string[] = [];
for (const r of races) {
  const times = [r.id, Math.min(9, r.id + 1)].map((car) => {
    const p = new Pilot(GARAGE[car]); p.car.set(r.x, r.z, r.h); p.follow(r.line, 1); let t = 0, stuck = 0, gates = 0;
    while (p.line!.length - p.s > 14 && t < 400) { p.drive(1 / 60, [], { push: 0.9 + r.id * 0.018 }); t += 1 / 60; if (p.stuck > 1.58) stuck++; if (gates < r.gates.length && Math.hypot(r.line.x[r.gates[gates]] - p.car.x, r.line.z[r.gates[gates]] - p.car.z) < 13) gates++; }
    assert.ok(t < 400, `${r.name}: car ${car} never finished (${p.s | 0} of ${r.line.length | 0} m, at ${p.car.x | 0},${p.car.z | 0})`); assert.ok(gates >= r.gates.length - 1, `${r.name}: missed gates (${gates} of ${r.gates.length})`); return `${t.toFixed(0)} s${stuck ? ` stuck ${stuck}` : ""}`;
  });
  log.push(`${r.name} ${r.laps} ${times.join(" / ")}`); last = r.id;
}
assert.equal(last, 8);
// each rival drives their own duel in their own car
assert.equal(duels.length, 10, "ten duels"); assert.equal(getaways.length, 3, "three getaways"); assert.equal(new Set(spots.map((s) => s.id)).size, spots.length);
const { tuned: fit, looks, pack, LOOKS } = await import("../shared/garage.ts"); for (let c = 0; c < LOOKS; c++) assert.equal(pack(looks(c)), c);
for (const d of duels) {
  const w = WANTED[d.tier], p = new Pilot(fit(w.car, w.tune)); assert.ok(w.color < LOOKS); p.car.set(d.x, d.z, d.h); p.follow(d.line, 1); let t = 0; while (p.line!.length - p.s > 14 && t < 400) { p.drive(1 / 60, [], { push: 0.92 + d.tier * 0.012 }); t += 1 / 60; }
  assert.ok(t < 400, `${d.name} never finished (${p.s | 0} of ${d.line.length | 0} m, at ${p.car.x | 0},${p.car.z | 0})`); log.push(`${d.name} ${d.laps} ${t.toFixed(0)} s`);
}
console.log(log.join("\n"));
assert.equal(nextRival(), 0); assert.ok(!accepts(0), "nobody races an unknown driver");

assert.ok(career.open(0) && !career.open(1) && !career.open(9), "only the first car is open at the start");
const won = career.earn(300, 0); assert.ok(career.open(1) && !career.open(2) && won.cars.length === 1, "winning a race opens the next car");
assert.ok(accepts(0) && !accepts(1), "one win earns a duel with number ten"); assert.ok(career.record("trap", 150) && !career.record("trap", 120)); career.earn(xpFor(LEVELS[9])); assert.ok(career.open(9), "the top level opens every car"); assert.ok(JSON.parse(store.get("career")!).wins.includes(0), "progress is saved");

const cash = career.cash; assert.ok(!career.buy(0, 0) || cash > 0, "no money, no upgrade"); career.cash = 1e6; for (let i = 0; i < 10; i++) for (const k of [0, 1, 2]) while (career.buy(i, k)); const { tuned } = await import("../shared/garage.ts"), { CITY_SPEED } = await import("../shared/garage.ts");
for (let i = 0; i < 10; i++) { const a = GARAGE[i], b = tuned(i, career.tunes[i]); assert.ok(b.hp > a.hp && b.t100 < a.t100 && b.grip > a.grip && b.tank === 1.9 && b.top / 3.6 < CITY_SPEED, `${a.name} gets better with upgrades`); assert.equal(career.price(i, 0), 0); }

// progress moves to another device as a code, and a damaged code is refused
{ const code = career.code({ car: 9, color: 827 }), before = JSON.stringify([career.xp | 0, [...career.wins], career.tunes, career.best]); career.xp = 0; career.wins.clear(); career.tunes = GARAGE.map(() => [0, 0, 0]); assert.equal(career.load(code.slice(0, -3)), null); assert.equal(career.load("hello"), null); assert.deepEqual(career.load(` ${code}\n`), { car: 9, color: 827 }); assert.equal(JSON.stringify([career.xp | 0, [...career.wins], career.tunes, career.best]), before); }

// a police car finds its way to a parked driver from ten places round the city
let reached = 0; const marks = races.map((r) => [r.x, r.z]);
for (const [x, z] of marks) { const near = around(x, z, 260).filter((n) => nodes[n].y < 0.4 && nodes[n].c <= 3 && Math.hypot(nodes[n].x - x, nodes[n].z - z) > 150), n = nodes[near[near.length >> 1]], p = new Pilot(GARAGE[4]); p.car.set(n.x, n.z, 0); const w = route(closest(n.x, n.z), closest(x, z)); if (!w || w.length < 2) continue; p.follow(line(w, 2.8, 0.6)); for (let t = 0; t < 45; t += 1 / 60) { p.drive(1 / 60, [], { push: 1.1 }); if (Math.hypot(p.car.x - x, p.car.z - z) < 30) { reached++; break; } } }
console.log(`police reached the driver in ${reached} of ${marks.length} places`); assert.ok(reached >= 7);
console.log("Races, unlocks and police routes PASS");
