# Slipstream City

An online racing game for the browser: up to eight drivers, three laps of a neon coast road that dives through a glass tunnel under the sea.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3100. To race someone, open a second window, or share your computer's address on the same network. To try multiplayer alone, run `node scripts/bot.ts` for quick race, or `node scripts/bot.ts ABCDE` to join room ABCDE.

| Key | Action |
|---|---|
| W A S D or arrows | Drive |
| Space | Drift (fills boost, then a turbo when you let go) |
| Shift | Boost |
| C | Change camera: near, far, bonnet |
| Q (hold) | Look behind |

Hold a drift and let go for a free turbo, tuck in behind a car for a slipstream, drive over the green arrows for a burst, and press drive just before GO for a flying start.

Your quickest lap is saved on your device and drives along as a ghost, one for dry races and one for wet. About two races in five are rainy, with less grip.

Gamepads and touch screens work too.

## How multiplayer works

One Node server (`server/`) serves the page and runs the races over WebSockets, 20 updates a second. Each browser drives its own car, so steering is instant. The server checks every move against the top speed and the barriers, and it alone counts laps and finishing times. Other cars are drawn 120 ms in the past and blended between updates. Computer drivers fill the grid up to four cars.

Rooms live in memory: run a single server instance, and a restart ends current races.

## The 12 effects

| # | Effect | Where to see it | Code |
|---|---|---|---|
| 1 | Procedural noise | Puddles, terrain, clouds, waves, mist | `src/gfx/glsl.ts`, `textures.ts` |
| 2 | Normal mapping | Asphalt grain, ground, concrete, rocks | `textures.ts` |
| 3 | Roughness maps | Dry asphalt against slick puddles | `textures.ts`, `world.ts` |
| 4 | Ambient occlusion | Under cars, along barriers | `engine.ts` (`aoMat`) |
| 5 | Soft directional shadows | Moon shadows of palms and cars | `engine.ts` (`moon`) |
| 6 | Subsurface scattering | Palm leaves against the light, jellyfish | `world.ts` (palms, jellyfish) |
| 7 | Planar reflections | Wet road and sea | `engine.ts` (`reflect`) |
| 8 | Water caustics | Tunnel road and sea bed | `glsl.ts` (`caustic`) |
| 9 | Fresnel rim lighting | Edges of the cars | `car.ts` |
| 10 | Volumetric fog | Glow round lamps, light shafts under water | `engine.ts` (`fogMat`) |
| 11 | Emissive bloom | Neon, tail lights, windows | `engine.ts` (`bloom`) |
| 12 | ACES filmic tone mapping | The whole picture | `engine.ts` (`outMat`) |

All 12 stay on at every graphics level; lower levels use less resolution and fewer samples.

## Test and deploy

`npm test` drives the car model round the track, then runs a full two-player race against a real server.

It needs a host that keeps a Node process running with WebSockets (Render, Railway, Fly.io or any server); serverless hosts such as Vercel will not work. Use the `Dockerfile`, or `npm run build` then `npm start`. The server listens on `PORT`.
