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

Gamepads and touch screens work too. On a gamepad the triggers drive and brake, A is nitro, B drifts, Y starts a race, X changes camera, LB looks behind and Start pauses; the stick or D-pad moves through the menus.

## The city

Central Kuala Lumpur at real scale, about 3.8 by 3.2 km round KLCC: 185 km of streets, 23 km of them raised on flyovers, and 6,127 buildings from the Petronas Towers to Merdeka 118. A full day passes in 24 minutes. In the city, T moves the clock on three hours and R takes you back to the start.

- `shared/kl-map.js` holds the map and `scripts/build-map.ts` makes it from an OpenStreetMap extract. Where the source has no height for a building, the script estimates one. Building fronts are drawn by the game, so they are not copies of the real ones.
- `shared/city.ts` answers what is road, what is solid and how high the ground is.
- `shared/clock.ts` sets the time and weather, the same for everyone online.
- `src/city/traffic.ts` is the drivers: they keep their distance, stop at red lights, give way, pull over for sirens and steer round a blocked lane. `src/bodies.ts` makes cars hit, spin and push each other as solid boxes.
- `src/city/` draws it all.

The Petronas Towers, KL Tower and Merdeka 118 are modelled one by one in `src/city/landmarks.ts`. Nobody walks the streets: the only living things are birds, bats at dusk and the odd airliner overhead (`src/city/fliers.ts`).

The scene is drawn with about a third to a half of the picture's pixels and rebuilt to full size from the frames before (`taaMat` in `src/city/engine.ts`). The game picks the exact share from how fast your computer is.

### Weather

Eight kinds, following Kuala Lumpur: sunny, hot and humid, cloudy, drizzle, monsoon rain, thunderstorm, morning mist and haze. Mist comes early, storms build in the late afternoon, long rain belongs to the turn of the year and smoke haze to June to October. Each day in the city is the next month. Alone, you can pick the weather in Settings. Settings can also show the frames per second. Graphics has four levels; Ultra is for computers with a separate graphics card. When a computer cannot keep up, the game first draws reflections less often and lowers the sharpness last, and only if that really helps.

### Cars, damage and repairs

Ten cars, from the 110 HP Semut to the 1,050 HP Garuda. You start with the first and unlock the rest. The names are the game's own and the badges are removed. `shared/garage.ts` holds their numbers.

Hits leave dents and scratches where they land, crack the glass and put out lamps. A badly damaged car is slower, pulls to one side and smokes. Drive through any of the seven repair shops (green on the map) to fix it. Other players see your damage.

The files in `public/cars` and the building fronts are made by `scripts/build-cars.ts`, `scripts/car-textures.py`, `scripts/street-props.py` and `scripts/facades.py`. Each one says at the top how to run it; the `.py` ones run inside [Blender](https://www.blender.org).

### Races, police and levels

Gold rings mark nine races, each against faster cars. Drive into one and press E. Winning a race unlocks the next car, and so does a high enough driver level, which grows as you drive, race and escape. Race past a patrol above 95 km/h, or crash in front of one, and the police chase you: heat rises from one star to five, with more and faster cars. Get out of their sight to escape, or stop near them and you are busted: you pay a fine and the car loses a tenth of its horsepower, up to 30%, until you drive through a repair shop. Every chase is worth money, paid only if you get away: beat speed traps and road blocks and wreck police cars to raise it. Speed traps, road blocks and spikes are only on the streets during a chase. Road blocks start at heat two, a helicopter joins at heat three until it runs low on fuel, and spikes come at heat four. To lose them, leave the blue circle on the map or stop somewhere out of sight. Nitro opens at driver level 3. Prize money buys engine, tyre and boost upgrades, three stages each. Your progress is kept in your browser; Settings gives you a code that carries it to another device.

Red rings are duels with the ten most wanted drivers, one at a time from number ten to number one. A rival accepts once you have won enough races. Violet rings are getaways: the police are already after you and you have to lose them before time runs out. The Most wanted screen shows your place and your records, and leads you to the next rival on the map.

The garage also changes how a car looks: sixteen paints in three finishes, two extra sets of wheels, a lip or a track wing, and three kinds of stickers. Other players see them.

With friends in the city, starting a race gives everyone 15 seconds to join with E; the server lines them up, counts the gates and decides who won. If nobody joins, you race computer drivers. Traffic is the same for everyone, and you see the police cars chasing other players.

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

`npm test` drives the car model round the track, runs a full two-player race against a real server, checks the ten cars, drives all nine city races, then checks that the streets of Kuala Lumpur are open and that two people can meet, race and see each other's police in the city.

### Put it online for free

[Render](https://render.com) runs it from this repository at no cost, using `render.yaml`:

1. Sign up at render.com with your GitHub account.
2. Choose New, then Blueprint, and pick this repository.
3. Press Apply. The first build takes a few minutes, then the page shows the game's address to share.

Every push to `main` updates the game. On the free plan the server sleeps after 15 minutes with nobody playing, and the next visitor waits about a minute while it wakes. The plan includes 750 hours a month, enough for one server that never stops, and a monthly amount of data; browsers keep the game's files, so only a first visit downloads them all.

Any other host works if it keeps a Node process running with WebSockets (Railway, Fly.io or your own server); serverless hosts such as Vercel will not. Use the `Dockerfile`, or `npm run build` then `npm start`. The server listens on `PORT` and answers `/health`.

## Credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the [Open Database Licence](https://opendatacommons.org/licenses/odbl/1-0/).
- Ground and wall photos from [Poly Haven](https://polyhaven.com) and the glass front from [ambientCG](https://ambientcg.com), both CC0.
- Cars, all under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changed for this game: badges, lettering and plates removed, repainted, simplified and split into parts. The cars here carry the game's own names and are not connected with any car maker.
  - Semut: from [a model by Lexyc16](https://sketchfab.com/3d-models/toyota-corolla-ae86-trueno-fe02fba6302e450ea8424591493341ea)
  - Belalang: from [a model by Martin Trafas](https://sketchfab.com/3d-models/bmw-e36-m3-762b90efd3dc413cb61c3e3c8097b8ac)
  - Ribut: from [a model by Lexyc16](https://sketchfab.com/3d-models/mazda-rx-7-fd-d35ff630df614771b82e7b2f59035b1e)
  - Taring: from [a model by Lexyc16](https://sketchfab.com/3d-models/nissan-skyline-r34-gt-r-ff8fb2251dfa4bb9979e7022c5a6666c)
  - Todak: from [a model by Lexyc16](https://sketchfab.com/3d-models/honda-nsx-1990-1cc15628a00a4739a6b6c01128927c8d)
  - Helang: from [a model by SDC PERFORMANCE™️](https://sketchfab.com/3d-models/free-dodge-challenger-srt-38a1fd572beb433fa2d26d8c1070c8fa)
  - Harimau GT: from [a model by ChevroletSS](https://sketchfab.com/3d-models/porsche-911-gt3-78d5c47ab2554c2592b7e499179a0792)
  - Naga: from [a model by Hari](https://sketchfab.com/3d-models/2019-chevrolet-corvette-c8-stingray-790c40ccff6843eab0b7b4bd18421ff8)
  - Garuda: from [a model by SDC PERFORMANCE™️](https://sketchfab.com/3d-models/lamborghini-centenario-lp-770-baby-blue-sdc-f15037dd5fcd4f09b13fb9f2ce9e21cc)
  - The police car: from [a model by Mateusz Woliński](https://sketchfab.com/3d-models/police-car-9166b13b6ae341f4bfc093edb71d74f4)
  - Everyday traffic: from [a model by Comrade1280](https://sketchfab.com/3d-models/generic-passenger-car-pack-20f9af9b8a404d5cb022ac6fe87f21f5)
  - Tupai GT: from [a model by Lexyc16](https://sketchfab.com/3d-models/mazda-miata-mx-5-na-d51fcd44b74f4daf8012c41e0400c041)
- Building fronts from [ambientCG](https://ambientcg.com) (Facade 001, 006 and 018A to 025A) and street objects from [Poly Haven](https://polyhaven.com), both CC0.
