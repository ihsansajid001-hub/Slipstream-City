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

Pick one of three cars. They share the track but not the feel:

| Car | Drive | 0-100 km/h | Top speed | Character |
|---|---|---|---|---|
| Tupai GT | Front | 4.8 s | 214 km/h | Light hatch, quick to turn |
| Ribut | Rear | 4.2 s | 230 km/h | Drifter, loose in rain |
| Taring | All | 3.7 s | 240 km/h | Heavy sedan, steady in rain |

All their numbers are in `shared/cars.ts`, and `npm test` checks them.

Your quickest lap is saved on your device and drives along as a ghost, one for each car in dry and in wet. About two races in five are rainy, with less grip.

Gamepads and touch screens work too.

## The open city (in progress)

The next version of the game is free driving in central Kuala Lumpur, at real scale. So far the map, driving, traffic paths and online rooms work on the server and in tests; the city is not drawn on screen yet, so the game you can play today is still the coast race.

- About 3.8 by 3.2 km around KLCC: 185 km of streets, 23 km of them raised on flyovers, and 6,127 buildings, from the Petronas Towers to Merdeka 118.
- `shared/kl-map.js` holds the map and `scripts/build-map.ts` makes it from an OpenStreetMap extract. Where the source has no height for a building, the script estimates one.
- `shared/city.ts` answers what is road, what is solid and how high the ground is. It also places trees, lamps, parked cars, repair shops and left-hand traffic.
- `shared/clock.ts` runs a full day in 24 minutes, with changing weather, the same for everyone online.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database Licence](https://opendatacommons.org/licenses/odbl/1-0/).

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

`npm test` drives the car model round the track, runs a full two-player race against a real server, then checks that the streets of Kuala Lumpur are open and that two people can meet in the city.

It needs a host that keeps a Node process running with WebSockets (Render, Railway, Fly.io or any server); serverless hosts such as Vercel will not work. Use the `Dockerfile`, or `npm run build` then `npm start`. The server listens on `PORT`.
