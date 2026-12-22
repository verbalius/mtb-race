# Loam: XCO mountain bike racing

A low-poly cross-country mountain bike race in the browser: gears, stamina, weather, punctures and courses modelled on real World Cup venues.

**Play it: https://verbalius.github.io/mtb-race/** (needs a keyboard)

Or download `index.html` and open it. No server or internet needed.

| Key | Action | Key | Action |
|---|---|---|---|
| ↑ | pedal | ← → | steer |
| A | harder gear | Z | easier gear |
| Shift | sprint | ↓ / Space | brake |
| D | drink | C | eat |
| R | back to trail | V | camera (chase, high, close, rider's view) |
| P / Esc | pause | M | mute |

## Pacing

- One bar holds stamina (bright) inside the energy reserve (gold): stamina can never be higher than the energy left.
- Stamina comes back through clever riding: coasting most, a comfortable cadence (68 to 100 rpm) a little, grinding or sprinting not at all.
- Food (C) is the only thing that refills the energy reserve. Drinking (D) only refills the water bar.
- Water runs down faster when working hard and in the sun, slower in rain and fog. Below a quarter you weaken and steer badly; at zero there is almost no power left.
- Easy gear, fast legs: loads the heart and drains stamina. Hard gear, slow legs: burns the energy reserve.
- Hitting another rider hard takes you both down; a slow touch is a shoulder fight. Rivals fight each other too, and whoever is worn down falls.
- Keep the heart rate above 174 bpm for about 6 seconds and you bonk: half power and no sprint until it drops below 145.
- Slow corners are steered with the bars, fast ones by leaning. Front and rear tyres grip separately: the front pushes wide, the rear spins or steps out, and braking or pedalling leaves less grip for turning.
- Where a course crosses itself, one trail goes over a wooden bridge and the other passes underneath (`over` in `src/courses.js` picks which).
- Automatic gears (menu) pick a comfortable gear for you and never strain the chain. A or Z overrides them for a few seconds.
- Roll off the sheer side of a drop below about 15 km/h and you go over the bars. The callout warns you in time to speed up or take the ramp.
- Some roots run along the trail. Stay off them or cross at a clear angle; drift onto one and the front wheel slides, worse with speed, rain or brakes.
- Finish on the podium with 2 seconds or more in hand and the rider sits up, arms out.
- The crowd reacts: a gasp and hands up when you fall, wild for whips and for sprinting past a rival.
- Rivals have an energy reserve too. Some start too fast and fade; everyone winds it up on the last lap and sprints for the line with whatever they have left.
- Rushing through several gears uphill while still pedalling strains the chain: it crunches as a warning, then can snap, which means a run to the tech zone. Lift off the pedals to shift safely.
- Riding through a puddle soaks the brakes: they howl and bite less until a second or so of braking clears them.
- Bike, suspension type, tyres and pressure trade speed against grip, comfort and punctures. The numbers live in `src/setup.js`.
- The minimap line is orange to red for climbs, blue for descents.

## Working on it

    npm install
    npm run dev     # live build at http://localhost:5178
    npm test        # riding simulation tests
    npm run build   # rebuild index.html from src/

- `src/track.js`: course layout, features, terrain (courses themselves are in `src/courses.js`)
- `src/physics.js`: riding, gears, stamina, crashes, punctures, rivals
- `src/world.js`, `src/bike.js`, `src/mechanic.js`, `src/weather.js`: rendering
- `src/hud.js`, `src/audio.js`, `src/main.js`: interface, sound, game loop

## Courses

`src/courses.js` holds every course as plain data: features, trail widths, scenery and colours. The race lines of the venue courses are in `src/lines.js`.

- Nové Město, Lake Placid, Andorra and Lenzerheide: outlines from the organisers' 2026 online spectator maps. Val di Sole: traced from the map in the UCI race book.
- Heights: EU-DEM 25 m (Europe) and USGS 10 m (Lake Placid) ground models along those lines, smoothed. The steepest pitches are limited so every rider can climb them.
- Everything is at half size. Passes that would overlap at that size are moved a few metres apart. Obstacle positions follow known section names where published; the rest are made up.

Run `npm test` after a change: every course is ridden dry and wet and checked for spots where a rider could get stuck.

## Deploying

Every push to `main` runs the tests, builds the game and publishes it to GitHub Pages (`.github/workflows/pages.yml`).

## Credits

- [three.js](https://threejs.org) (MIT licence), bundled into `index.html`.
- Elevation: EU-DEM, produced using Copernicus data and information funded by the European Union; USGS 3D Elevation Program. Read through [Open Topo Data](https://www.opentopodata.org).
- An unofficial fan project. Not affiliated with or endorsed by the UCI, the event organisers or the venues.
