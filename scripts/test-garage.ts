// Drives every city car: launch, top speed, a wall hit that leaves damage, and the power lost to it.
import { CarPhysics } from "../src/car-physics.ts";
import { CITY_SPEED, GARAGE } from "../shared/garage.ts";
let bad = 0; const fail = (s: string) => { bad++; console.log("FAIL ", s); };
const go = { gas: 1, brake: 0, steer: 0, drift: false, boost: false } as unknown as Parameters<CarPhysics["step"]>[1], open = { touch: () => null, ground: () => ({ y: 0, grip: 1 }) };
const launch = (i: number, harm = 0) => { const c = new CarPhysics(); c.spec = GARAGE[i]; c.world = open as never; c.set(0, 0, 0); c.boost = 0; c.harm = harm; let t = 0, at = 0; while (t < 90) { c.step(1 / 120, go, []); t += 1 / 120; if (!at && c.vf >= 100 / 3.6) at = t; } return { at, top: c.vf * 3.6 }; };
GARAGE.forEach((g, i) => {
  const a = launch(i), b = launch(i, 1), c = new CarPhysics(); c.spec = g; c.set(0, 0, 0);
  c.world = { ...open, touch: (_x: number, z: number, r: number) => (z + r > 30 ? { nx: 0, nz: -1, depth: z + r - 30 } : null) } as never; for (let k = 0; k < 600; k++) c.step(1 / 120, go, []);
  console.log(g.name.padEnd(11), `0-100 ${a.at.toFixed(1)} s (${g.t100})  top ${a.top.toFixed(0)} (${g.top})  wrecked ${b.at.toFixed(1)} s  wall hit ${c.crash.speed.toFixed(1)} m/s at x ${c.crash.x.toFixed(1)}, z ${c.crash.z.toFixed(1)}`);
  if (Math.abs(a.at - g.t100) > 0.35) fail(`${g.name} 0-100 is ${a.at}`); if (Math.abs(a.top - g.top) > 6) fail(`${g.name} top is ${a.top}`);
  if (b.at <= a.at) fail(`${g.name} is not slowed by damage`); if (c.crash.speed < 5 || c.crash.z < 1) fail(`${g.name} did not feel a head-on wall`); if ((g.top / 3.6) * 1.17 > CITY_SPEED + 0.5) fail(`${g.name} can outrun the speed check`);
});
for (let i = 1; i < GARAGE.length; i++) if (GARAGE[i].hp <= GARAGE[i - 1].hp || GARAGE[i].top <= GARAGE[i - 1].top) fail(`${GARAGE[i].name} is not a step up`);
console.log(bad ? `${bad} failed` : `PASS  garage: ${GARAGE.length} cars`); process.exit(bad ? 1 : 0);
