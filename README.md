# Loam: mountain bike racing

A realistic mountain bike racing simulation in the browser, in three modes (cross-country, 4-cross and downhill): gears, stamina, weather, punctures and courses modelled on real World Cup venues.

**Play it: https://verbalius.github.io/mtb-race/** (needs a keyboard; a phone can only watch races)

Or download `index.html` and open it. No server or internet needed.

| Key | Action | Key | Action |
|---|---|---|---|
| ↑ | pedal | ← → | steer |
| A | harder gear | Z | easier gear |
| Shift | sprint | ↓ | brake (or S front, X rear) |
| D | drink | C | eat |
| R | back to trail | V | camera (chase, high, close, rider's view) |
| P / Esc | pause | M | mute |
| Space | jump (bunny hop) | W | whip: hold it in the air, let go before you land |
| T | microphone, when racing friends | | |

## Modes

- **XCO**: laps against seven rivals, on the home course and five real World Cup outlines.
- **4-cross**: four invented tracks (bike park, stadium, alpine, pines). Four riders out of one gate, 450 to 560 m down over jumps, rollers and berms. First to the bottom wins.
- **Downhill**: Fort William, Leogang, Mont-Sainte-Anne, Schladming, Vallnord and Snowshoe at half size, plus four invented courses, alone against the clock. The seven others (Goldstone, Minnaar, Bruni and company) have already set their times, and you get your gap at three splits. With friends everyone goes together, as ghosts. When you watch, the eight ride one at a time, slowest first, with the camera on each run; → skips to the next rider.

Each has its own bike and kit: cross-country race bikes, enduro bikes with knee pads for 4-cross, and downhill bikes with 200 mm of travel, built on the published size S4 numbers of the Specialized Demo 11. The last two wear full-face helmets.

Set in `src/courses.js` by `kind` and `finish`. The real downhill routes are © OpenStreetMap contributors (ODbL), with heights from EU-DEM, SRTM and USGS; adjusted for the game: the downhills are half size with their gradient and forest exaggerated and their tightest turns opened up, and the obstacles are placed by hand.

## Practice

Pick "practice" as the course for a short lap (0.8 km, about two minutes) with every obstacle in the game and a tip for each as you reach it. You ride it alone. Press F there for a flat tyre, to try fixing it yourself or running to the tech zone.

## Watching

"Watch a race" in the menu runs a race between eight computer riders. ← → switches rider, V changes the camera (trackside, chase, high, close, rider's view), P pauses.

## Pacing

- One bar holds stamina (bright) inside the energy reserve (gold): stamina can never be higher than the energy left.
- Stamina comes back through clever riding: coasting most, a comfortable cadence (68 to 100 rpm) a little, grinding or sprinting not at all.
- Downhill has no food or water: a run is too short to need it.
- Big boulders on ten downhills: some lie in the trail with a long back and a steep face (roll it slowly, fly off it fast, or go round on the left), others stand left and right in turn and are solid.
- Hard line is the toughest downhill: rock rolls, a 5 m cliff, a road gap, two walls of loose rock and a canyon 16 m across. The canyon needs about 48 km/h; slower, take the ledge on its left. Fall in and the run is over.
- Every course but the 4-cross tracks has a steep rock garden cut into the hill, and every course has a narrow piece where you have to hold your line.
- Downhills are built to flow: wide trail, banked turns and a clear fast line past every rock and trunk. A clean run averages about 40 km/h.
- A brutal landing in a downhill (12 m/s or more straight down, or the canyon) ends the run: a helicopter comes and lifts you out on a stretcher.
- Pump the waves, in all three modes: press ↑ as you come over each crest and let go on the way up. In rhythm every wave gives you speed; holding the key is just pedalling.
- The g-force readout above the speed shows what you feel now, and the peak of the last few seconds.
- In downhill with friends everyone is a see-through ghost: you see each other but never touch.
- Food (C) is the only thing that refills the energy reserve. Drinking (D) only refills the water bar.
- Water runs down faster when working hard and in the sun, slower in rain and fog. Below a quarter you weaken and steer badly; at zero there is almost no power left.
- Easy gear, fast legs: loads the heart and drains stamina. Hard gear, slow legs: burns the energy reserve.
- Bikes collide too. Touch the wheel ahead and you wobble or fall, and so may its rider; rivals can clip your rear wheel as well. Drifting across a rear wheel from the side is the worst.
- Hitting another rider hard takes you both down; leaning on them at close to the same speed is a shoulder fight. Just riding side by side is neither. Rivals fight each other too, and whoever is worn down falls.
- Keep the heart rate above 174 bpm for about 6 seconds and you bonk: half power and no sprint until it drops below 145.
- Slow corners are steered with the bars, fast ones by leaning. Front and rear tyres grip separately: the front pushes wide, the rear spins or steps out, and braking or pedalling leaves less grip for turning.
- Where a course crosses itself, one trail goes over a wooden bridge and the other passes underneath (`over` in `src/courses.js` picks which).
- Downhill help (menu) has three levels. "Brake for me" slows you when you are too fast for what is ahead, "help me a bit" (the default) only takes the edge off, and "on my own" is off. Hold Shift to override it.
- Brakes (menu): one key works both in a safe balance, or choose separate levers, S for the front and X for the rear. The front stops hardest, but squeezed hard it washes out in corners and can throw you over the bars on steep ground. The rear is weaker, locks up and lets the tail slide. Tap for a little, hold for everything.
- Automatic gears (the default) pick a comfortable gear for you and never strain the chain. A or Z overrides them for a few seconds.
- Roll off the sheer side of a drop below about 15 km/h and you go over the bars. The callout warns you in time to speed up or take the ramp.
- Roots in the root sections grow from the trees beside the trail. The race line winds through them where the roots are thinnest; nothing marks it, so read the ground.
- Ruts are real grooves. The wheels drop in and the walls hold them: fighting it at speed rocks you off balance, so slow down and turn firmly to climb out. Some corners have ruts worn right round them: follow one and it carries you through.
- In the big trees, on every downhill, the trail is wide, steep and full of trunks. Expect turns, loamy steps and gaps in there; the mats don't make the trunks any softer.
- Rivals look ahead: they brake for slower or fallen riders, keep off the wheel in front and ease over rocks and roots when tired, so they fall rarely. They still race you for every place.
- On a downhill bike you lose balance about half as fast.
- Roots are solid too: each wheel climbs over them and the suspension works.
- Some roots run along the trail. Stay off them or cross at a clear angle; drift onto one and the front wheel slides, worse with speed, rain or brakes.
- Win with 2 seconds or more in hand and the rider looks back over a shoulder, sits up and puts their arms out. If someone is close behind, they look but keep hold of the bars. Second place thumps the bars and shakes their head, and third sometimes gets a "yesss!" fist pump. Then comes the podium: the top three hop onto their steps, the winner lifts the trophy, and the champagne flies. Press Enter to go straight to the results.
- Balance is about mistakes, not rough ground. Roots and rocks shake and slow you, but ridden straight they never add up to a fall. Sliding, grabbing the front brake on a steep slope, braking or turning hard on wet roots, landing crooked or flat, and hitting a big rock square on are what throw you off.
- On a hard climb you can see the rider work: chest low, body rocking over each pedal stroke.
- Losing balance is not always a fall: the rider may save it with a foot down and a wobble. Fresh riders manage it more often than tired ones, a second save straight after is rare, and a brutal landing cannot be saved.
- In cross-country and downhill everyone is clipped in. Topple over at walking pace and you go down still attached to the bike; at speed the shoes twist out one after the other; over the bars they are ripped out. 4-cross uses flat pedals.
- Fall and the rider tumbles loose, gets up, fetches the bike, runs it back to the trail and jumps on. The further off you land, the longer it takes.
- Cross-country is raced like the real thing: rivals sit in a line and save their legs for the first half, then attack on the climbs in the second. Tired ones make mistakes and lose a few seconds.
- Gaps are shown in seconds, and a table of times comes up at every half lap. The winner lifts the bike overhead before the prize giving.
- The crowd reacts: a gasp and hands up when you fall, wild for whips and for sprinting past a rival.
- Everyone sprints off the line to reach the narrow trail first. On easy they give up sooner.
- Rivals have an energy reserve too. Some start too fast and fade; everyone winds it up on the last lap and sprints for the line with whatever they have left.
- Rushing through several gears uphill while still pedalling strains the chain: it crunches as a warning, then can snap, which means a repair. Lift off the pedals to shift safely.
- Riding through a puddle soaks the brakes: they howl and bite less until a second or so of braking clears them.
- Race friends: press "race friends" and send the link to up to three people. Browsers connect directly to each other (WebRTC), so the game still only needs static hosting; the free public PeerJS service introduces the players. The host picks the course and their browser rides the computer riders, so the race ends for everyone if the host leaves. Players can see each other's IP addresses. Some strict networks block direct connections.
- Voice chat: turn on your microphone in the lobby, or with T during the race. It is off until you do, voices go straight from browser to browser, and you can listen without a microphone.
- Your rider: name, race number (1 to 99) and colour.
- A cut tyre takes a second or two to go flat. The bike feels soft and vague before the rider knows.
- Contact follows the speed at which two things meet: square into a tree is a crash, a glancing blow turns you along it. Netting stretches and throws you back. Run into someone from behind and you go down first; they only follow if you were much faster.
- Puncture or snapped chain: run to a tech zone, where a mechanic needs 6.5 s, or let go of ↑ and fix it yourself where you stand, which takes 14 s for a tyre and 12 s for a chain. Set off again at any time; the work done so far counts.
- Downhill tyres have a thick double wall and seldom puncture. If one does, you can ride on: it drags, wanders and slides, so go gently, or brake to a stop to plug it (14 s). In XCO and 4-cross you get off and run.
- XCO tyres: slick, semi-slick, medium, knobby. Each step rolls slower and grips better. Downhill and 4-cross tyres: dry, mixed, mud, each best in its own conditions.
- Roots fork, and some branches run along the trail. Those are harmless when dry and take the wheel away when wet.
- Bike, suspension type, tyres and pressure trade speed against grip, comfort and punctures. XCO, 4-cross and downhill each remember their own setup. The numbers live in `src/setup.js`.
- Forks and shocks come from two makers. Socks (red) pedals and sprints more efficiently; Kitty (orange) is more plush over rough ground.
- Each wheel has its own suspension and load. Braking loads the front, climbing the rear, and a wheel that goes light over bumps grips less.
- Bumps come in two kinds: braking bumps before corners and natural ones elsewhere. One side is always smoother.
- The rider has weight of their own. Brakes and hard hits throw it forward, slides and off-camber ground throw it sideways, landings push it down, and where it is decides how much each tyre grips. Arms and legs soak up rocks and roots, best when you are fresh and not pedalling, worst when tired or drinking. Too much at once and the rider is left hanging on; hit something else before they recover and they go over the bars or get bucked off.
- Rocks are solid: tyres roll up and over them. Hit a tall one slowly and it stops the wheel; clip its edge and it pushes you aside. The dark, pointed ones in rock gardens cut tyres, even at moderate speed; tougher tyres and more pressure help.
- Tyres grip hardest just before they slide, then let go: ease off to catch one. The line in the middle of the trail is packed hard; the loose stones beside it grip less, except in berms.
- Position matters in the air: coast fast and the rider tucks in by themselves, which is quicker than pedalling out a tall gear. Sprinting makes you bigger.
- Drag the brakes down a whole hill and the discs overheat and bite less. Brake late and hard, then let go so they cool.
- Riding close behind someone saves up to 30% of the air resistance.
- Geometry: the bikes use the published size L (S4) numbers of the Specialized Epic 8 in its low setting: 65.9° head angle, 475 mm reach, 610 mm stack, 435 mm chainstays, 1210 mm wheelbase, 120 mm travel.
- Seat post: the dropper lowers the saddle by itself on descents and adds 0.55 kg. The fixed post is lighter, but fast descents get very nervous.
- Best times are kept apart for each downhill help level and for dry, wet and changeable weather. Times from before that show as "earlier best" until you set a new one.
- The minimap line is orange to red for climbs, blue for descents.

## Working on it

    npm install
    npm run dev     # live build at http://localhost:5178
    npm test        # riding simulation tests
    npm run build   # rebuild index.html from src/

- `src/track.js`: course layout, features, terrain (courses themselves are in `src/courses.js`)
- `src/ragdoll.js`: the loose body in a fall
- `src/smooth.js`: even motion on fast screens, by drawing between two simulation steps
- `src/bests.js`: where best times are kept
- `src/parts.js`, `src/people.js`: bike parts; faces, hair and caps
- `src/recorded.js`, `src/sounds/`: real recordings, with their sources in `src/sounds/README.md`
- `src/samples.js`: sounds worked out in code
- `src/flora.js`, `src/surface.js`, `src/lens.js`: trees, ground and rock surfaces, camera effects
- `src/net.js`, `src/voice.js`, `src/online.js`, `src/remote.js`: browser connections, voice chat, the lobby and shared race, and friends' riders
- The lobby says who can hear you. A voice call that gets lost is made again by itself, and you are told if the browser is blocking sound or your microphone is silent.
- A starter's pistol fires when the countdown ends, and a bell at the finish line rings for the last lap (races of two laps or more).
- The crowd roars louder as you get close, claps, whistles, rings cowbells and sounds horns. A coasting freehub clicks once for every tooth, at the speed the wheel turns. Riders grunt when they shove each other, and get angry if it goes on. They yell when they fall, and dry brakes held for a very long time squeal, very high.
- The menu shows a version code at the bottom, so you can tell whether a refresh gave you the newest copy.
- `src/physics.js`: riding, gears, stamina, crashes, punctures, rivals
- `src/world.js`, `src/bike.js`, `src/mechanic.js`, `src/weather.js`: rendering
- `src/surface.js`: every texture (soil, grass, rock, bark, foliage), painted in code when the game starts, and the materials that use them
- `src/lens.js`: the camera: high dynamic range, contact shade, haze, sun rays, glow and film curve. It lowers its own resolution when the computer struggles.
- `src/flora.js`: trees, ferns, bushes and grass. Detailed ones exist only near the camera.
- `src/mould.js`: draws the frame as one smooth carbon skin over its tubes
- `src/stone.js`: chipped, angular rocks
- `src/ground.js`: dirt, dust, splashes and tyre marks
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
