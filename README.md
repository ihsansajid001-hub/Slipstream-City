# Slipstream City

Drive the real streets of Kuala Lumpur in your browser, alone or with up to eight friends, while the day turns to evening and the weather changes. There is also a separate neon coast race for up to eight drivers.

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

## The city

Central Kuala Lumpur at real scale, about 3.8 by 3.2 km round KLCC: 185 km of streets, 23 km of them raised on flyovers, and 6,127 buildings from the Petronas Towers to Merdeka 118. A full day passes in 24 minutes. In the city, T moves the clock on three hours and R takes you back to the start.

- `shared/kl-map.js` holds the map and `scripts/build-map.ts` makes it from an OpenStreetMap extract. Where the source has no height for a building, the script estimates one. Building fronts are drawn by the game, so they are not copies of the real ones.
- `shared/city.ts` answers what is road, what is solid and how high the ground is.
- `shared/clock.ts` sets the time and weather, the same for everyone online.
- `src/city/` draws it all.

### Cars, damage and repairs

Ten cars, from the 110 HP Semut to the 1,050 HP Garuda, all open for now. The names and shapes are the game's own, not real brands. `shared/garage.ts` holds their numbers.

Hits leave dents and scratches where they land, crack the glass and put out lamps. A badly damaged car is slower, pulls to one side and smokes. Drive through any of the seven repair shops (green on the map) to fix it. Other players see your damage.

To rebuild the car files: run `scripts/cars.py` in [Blender](https://www.blender.org) with the Khronos model, then `node scripts/build-car.ts <folder>`.

## How multiplayer works

One Node server (`server/`) serves the page and runs the races over WebSockets, 20 updates a second. Each browser drives its own car, so steering is instant. The server checks every move against the top speed and the barriers, and it alone counts laps and finishing times. Other cars are drawn 120 ms in the past and blended between updates. Computer drivers fill the grid up to four cars.

Rooms live in memory: run a single server instance, and a restart ends current races.

## The 12 effects

| # | Effect | Where to see it in the city | Code in `src/city/` |
|---|---|---|---|
| 1 | Procedural noise | Puddles, clouds, worn tarmac, stains | `light.ts` (`bakeNoise`) |
| 2 | Normal mapping | Tarmac grain, paving, grass, ripples | `streets.ts` |
| 3 | Roughness maps | Dry tarmac against slick puddles | `streets.ts` |
| 4 | Ambient occlusion | Under cars, where walls meet the ground | `engine.ts` (`aoMat`) |
| 5 | Soft directional shadows | Sun and moon shadows of towers, trees, cars | `engine.ts`, `light.ts` |
| 6 | Subsurface scattering | Sunlight through leaves | `props.ts` |
| 7 | Planar reflections | Puddles, wet roads, park lakes | `engine.ts` (`reflect`) |
| 8 | Water caustics | Park lakes and pools | `streets.ts` |
| 9 | Fresnel rim lighting | Edges of the cars | `cars.ts` |
| 10 | Volumetric fog | Haze between towers, glow round street lamps | `engine.ts` (`fogMat`) |
| 11 | Emissive bloom | Lit windows, shop signs, tail lights | `engine.ts` (`bloom`) |
| 12 | ACES filmic tone mapping | The whole picture | `engine.ts` (`outMat`) |

All 12 stay on at every graphics level; lower levels use less resolution and fewer samples.

## Test and deploy

`npm test` drives the car model round the track, runs a full two-player race against a real server, then checks that the streets of Kuala Lumpur are open and that two people can meet in the city.

It needs a host that keeps a Node process running with WebSockets (Render, Railway, Fly.io or any server); serverless hosts such as Vercel will not work. Use the `Dockerfile`, or `npm run build` then `npm start`. The server listens on `PORT`.

## Credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the [Open Database Licence](https://opendatacommons.org/licenses/odbl/1-0/).
- Ground and wall photos from [Poly Haven](https://polyhaven.com) and the glass front from [ambientCG](https://ambientcg.com), both CC0.
- Car bodies adapted from the Khronos [Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) model, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Reshaped into ten cars, with logos and number plate removed.
