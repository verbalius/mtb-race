# Loam: MTB racing

A realistic mountain bike racing simulation in the browser, in four modes (cross-country, enduro, 4-cross and downhill): gears, stamina, weather, punctures and courses modelled on real World Cup venues.

**Play it: https://verbalius.github.io/mtb-race/** (needs a keyboard or gamepad; a phone can only watch races)

Or download `index.html` and open it. No server or internet needed.

| Key | Action | Key | Action |
|---|---|---|---|
| ↑ | pedal | ← → | steer |
| A | harder gear | Z | easier gear |
| Shift or E | sprint | ↓ | brake (or S front, X rear) |
| D | drink | C | eat |
| R | back to trail | V | camera (chase, high, close, rider's view) |
| P / Esc | pause | M | mute |
| Space | jump (bunny hop) | W | whip: hold it in the air, let go before you land |
| T | microphone, when racing friends | Backspace | restart |

On your first visit the game offers a riding lesson: the keys one at a time, each until you have used it, then a tip for every obstacle. You can repeat it from the settings. The first cross-country, enduro, 4-cross and downhill race each start with a few lines on what is new in them.

Every key can be changed in the settings, and a gamepad works too, with analogue steering and brakes. The settings also hold the volumes, camera shake, motion blur and picture quality.

## Modes

- **XCO**: laps against seven rivals, on the home course and five real World Cup outlines.
- **Enduro**: eight places from the enduro world (Finale Ligure, Bielsko-Biała, Aletsch, Tweed Valley, Loudenvielle, Val di Fassa, Derby and Whistler; the stages wind like real trails there, the names and obstacles are invented) with one to five named, timed stages, five unless you choose. Every stage begins with a climb, the first one too: steep, technical and off the clock. At the top a marshal sits with the start list, and a clock in front of you counts down from five: a foot on the ground first, a track-stand from three. You have a time to be there: each second late, up to 60, is added to your result. The stages are narrow, twisty singletrack with rock gardens, tight rocks, chutes, small jumps, drops and steps in a different order on each; at Aletsch one runs along a bare ridge. The last ends in a round arena with a crowd and screens. The lowest total time wins, and you see your place after every stage.
- **4-cross**: four invented tracks (bike park, stadium, alpine, pines). Four riders out of one gate, 450 to 560 m down over jumps, rollers and berms. First to the bottom wins.
- **Downhill**: Fort William, Leogang, Mont-Sainte-Anne, Schladming, Vallnord and Snowshoe at half size, plus four invented courses, alone against the clock. The seven others (Goldwater, Hollenz, Seabrook and company, all invented) have already set their times, and you get your gap at three splits. With friends everyone goes together, as ghosts. When you watch, the eight ride one at a time, slowest first, with the camera on each run; → skips to the next rider. Trunks within reach wear blue crash pads, which forgive a slower knock, and Fort William starts on open moorland above the trees. The clock and the three splits are shown as on television: green when you are ahead of the best, red when behind, with your place.

Each has its own bike and kit: cross-country race bikes, enduro bikes with knee pads for enduro and 4-cross, and downhill bikes with 200 mm of travel, built on the published size S4 numbers of the Specialized Demo 11. The last two wear full-face helmets.

Set in `src/courses.js` by `kind` and `finish`. The enduro trails are drawn by `src/enduro.js`: every stage winds like a stretch of a real trail near the place it is named after (`src/trails.js`, © OpenStreetMap contributors, ODbL), and the climbs, gradients and obstacles are added from a seed. The real downhill routes are © OpenStreetMap contributors (ODbL), with heights from EU-DEM, SRTM and USGS; adjusted for the game: the downhills are half size with their gradient and forest exaggerated and their tightest turns opened up, and the obstacles are placed by hand.

## Practice

Pick "practice" as the course for a short lap (0.8 km, about two minutes) with every obstacle in the game and a tip for each as you reach it. You ride it alone. Press F there for a flat tyre, to try fixing it yourself or running to the tech zone.

## Watching

"Watch a race" in the menu runs a race between eight computer riders. ← → switches rider, V changes the camera (trackside, chase, high, close, rider's view), P pauses.

## Pacing

- One bar holds stamina (bright) inside the energy reserve (gold): stamina can never be higher than the energy left.
- Stamina comes back through clever riding: coasting most, a comfortable cadence (68 to 100 rpm) a little, grinding or sprinting not at all.
- When stamina drains fast or runs low, a tip says why and what to do: stop sprinting, change gear, coast, drink or eat. To keep the reserve high, eat before it is half empty, avoid heavy gears, ride behind others and sprint in short bursts.
- A downhill starts in a gate with a ten-second countdown. From five on you may go when you like, and your time starts when your front wheel crosses the line. A voice counts, and the clock beside the ramp shows the countdown and then your time. The finish is a round arena behind two towers of screens. On berms the bike helps you carve the turn and find the good line; steer out of the bend and it lets go. With friends everyone starts together on “go”.
- Downhill has no food or water: a run is too short to need it.
- Big boulders on ten downhills: some lie in the trail with a long back and a steep face (roll it slowly, fly off it fast, or go round on the left, through a bog that is safe but much slower), others stand left and right in turn and are solid.
- Hard line is the toughest downhill: rock rolls, a 5 m cliff, a road gap, two walls of loose rock and a canyon 16 m across. The canyon needs about 48 km/h; slower, take the ledge on its left. Fall in and the run is over.
- Every course but the 4-cross tracks has a steep rock garden cut into the hill, and every course has a narrow piece where you have to hold your line.
- Downhills are built to flow: wide trail, banked turns and a clear fast line past every rock and trunk. A clean run averages about 40 km/h.
- A brutal landing in a downhill (12 m/s or more straight down, or the canyon) ends the run: a helicopter comes and lifts you out on a stretcher.
- Pump the waves, in all three modes: press ↑ as you come over each crest and let go on the way up. In rhythm every wave gives you speed; holding the key is just pedalling.
- The g-force readout above the speed shows what you feel now, and the peak of the last few seconds.
- In downhill with friends everyone is a see-through ghost: you see each other but never touch.
- Enduro with friends: you are ghosts too. Everyone waits at the bottom so that you climb together, and again at the top so that you start the stage together (45 seconds at most).
- Ride a stage much faster than everyone else (10% under the fastest rival's pace) and you may catch somebody who is in trouble and needs over twice the fastest time. You shout “rider!” by yourself as you come up behind; give them a moment to move to the edge, then go past. They are solid: run into them and either of you can go down.
- In an enduro you may cut a corner between the trees, if you can ride it. On a downhill you go back to where you left the course.
- Rock ledges on enduro climbs: take an easy gear and keep pedalling.
- Tyre inserts (bike setup: none, front, rear or both) add a little weight. With one in the tyre you can ride on with a flat, a bit less stable, and stop anywhere to fix it, such as on a climb between stages.
- An enduro makes you hungry and thirsty faster than a cross-country race. Eat (C) and drink (D) on the climbs, and refill at the feed zones on the climbs to stages 2 and 4.
- Eating and drinking can be automatic (menu, more race options): the rider then does both in time, on calm pieces of trail. You still have to pass the feed zone for more. New players start with it on.
- Food (C) is the only thing that refills the energy reserve. Drinking (D) only refills the water bar.
- Water runs down faster when working hard and in the sun, slower in rain and fog. Below a quarter you weaken and steer badly; at zero there is almost no power left.
- Easy gear, fast legs: loads the heart and drains stamina. Hard gear, slow legs: burns the energy reserve.
- Bikes collide too. Touch the wheel ahead and it turns your bars and drains your balance; steer out of it in time or you go down, and so may its rider; rivals can clip your rear wheel as well. Drifting across a rear wheel from the side is the worst.
- Hitting another rider hard takes you both down; leaning on them at close to the same speed is a shoulder fight. Just riding side by side is neither. Rivals fight each other too, and whoever is worn down falls.
- Keep the heart rate above 174 bpm for about 6 seconds and you bonk: half power and no sprint until it drops below 145.
- Slow corners are steered with the bars, fast ones by leaning. Front and rear tyres grip separately: the front pushes wide, the rear spins or steps out, and braking or pedalling leaves less grip for turning.
- Where a course crosses itself, one trail goes over a wooden bridge and the other passes underneath (`over` in `src/courses.js` picks which).
- Downhill help (menu) has three levels. "Brake for me" slows you when you are too fast for what is ahead, "help me a bit" only takes the edge off, and "on my own" (the default) is off. Fall three times in 75 seconds and the game asks once if you want help. Hold Shift to override it.
- Brakes (menu): one key works both in a safe balance, or choose separate levers, S for the front and X for the rear. The front stops hardest, but squeezed hard it washes out in corners and can throw you over the bars on steep ground. The rear is weaker, locks up and lets the tail slide. Tap for a little, hold for everything.
- Automatic gears (the default) pick a comfortable gear for you and never strain the chain. A or Z overrides them for a few seconds.
- Roll off the sheer side of a drop below about 15 km/h and you go over the bars. The callout warns you in time to speed up or take the ramp.
- Roots in the root sections grow from the trees beside the trail. The race line winds through them where the roots are thinnest; nothing marks it, so read the ground.
- Ruts are real grooves. The wheels drop in and the walls hold them: fighting it at speed rocks you off balance, so slow down and turn firmly to climb out. Some corners have ruts worn right round them: follow one and it carries you through.
- In the big trees, on every downhill, the trail is wide, steep and full of trunks. Expect turns, loamy steps and gaps in there; the mats don't make the trunks any softer.
- Rivals look ahead: they brake for slower or fallen riders, keep off the wheel in front and ease over rocks and roots when tired, so they fall rarely. They still race you for every place.
- On a downhill bike you lose balance about half as fast.
- A second, upright bar is your balance front to back. Grabbing the front brake on a steep slope, hitting a rock square on, landing nose first or charging down a chute pushes it up: at the top you go over the bars. Letting go of the brakes brings it back. Hauling on the pedals with the front wheel light pushes it down, and you loop out.
- The balance bar is level in the middle. Whatever upsets you pushes it to that side; in the red the rider is thrown off that way.
- Downhill ground is rough: lumps, holes, loose stones and braking bumps. The worn line is the smoothest way down.
- Every downhill has up to three steep chutes, 60 to 85 % steep. Roll in at about 30 km/h and they are easy; at 50 km/h or more the bike gets away from you.
- Marshals in orange stand along every downhill, before the chutes, jumps and rocks. Two blasts of the whistle warn the crowd that you are coming; three and a waved yellow flag mean a rider is down.
- The downhill bike has six gears, the others twelve.
- Roots are solid too: each wheel climbs over them and the suspension works.
- Roots go by angle. Meet one squarely and it is only a bump, even in the wet, unless you brake or turn hard on it. At a shallow angle the front tyre slides along it and costs balance until it comes off the end; if you have any left, you ride on.
- Some roots run along the trail. Stay off them or cross at a clear angle; drift onto one and the front wheel slides, worse with speed, rain or brakes.
- Win with 2 seconds or more in hand and the rider looks back over a shoulder, sits up and puts their arms out. In the rider's view the camera looks back with them. If someone is close behind, they look but keep hold of the bars. Second place thumps the bars and shakes their head, and third sometimes gets a "yesss!" fist pump. Then comes the podium: the top three hop onto their steps, the winner lifts the trophy, and the champagne flies. Press Enter to go straight to the results.
- The rider balances by themselves: tipping to one side, they steer into it and then back to the line they were on, so on straight ground you only have to pedal. Hold the bars the other way and you undo it. A knock that is too hard still ends in a fall.
- The bike moves only when the pedals turn the wheel: the leg going down pushes the cranks, the chain and then the rear wheel. After coasting, the cranks first have to catch up with the wheel before you feel any push. A gear too hard for the slope will not get you going.
- Nearly stopped, the rider balances on the spot with both feet up for about three seconds, and puts one down only at the last moment. Pedal to set off again. Grinding to a halt on a climb goes the same way, except where it is too steep to stand: there they topple over.
- Cross-country starts: on three, two, one, everyone takes their foot off the ground and balances until the off.
- Balance is about mistakes, not rough ground. Roots and rocks shake and slow you, but ridden straight they never add up to a fall. Sliding, grabbing the front brake on a steep slope, braking or turning hard on wet roots, landing crooked or flat, and hitting a big rock square on are what throw you off.
- On a hard climb you can see the rider work: chest low, body rocking over each pedal stroke.
- Losing balance is not always a fall: the rider may save it with a foot down and a wobble. Fresh riders manage it more often than tired ones, a second save straight after is rare, and a brutal landing cannot be saved.
- In cross-country and downhill everyone is clipped in. Topple over at walking pace and you go down still attached to the bike; at speed the shoes twist out one after the other; over the bars they are ripped out. 4-cross uses flat pedals.
- Fall and the rider tumbles loose, gets up, fetches the bike, runs it back to the trail and jumps on. The further off you land, the longer it takes.
- Cross-country is raced like the real thing: rivals sit in a line and save their legs for the first half, then attack on the climbs in the second. Tired ones make mistakes and lose a few seconds.
- Gaps are shown in seconds, and a table of times comes up at every half lap. The winner lifts the bike overhead before the prize giving.
- Lime poles mark both edges of a downhill, closer together in the turns. They bend and spring back when you clip one, and knock you towards the trail. A solid padded block stands on the inside of the real corners, so nobody cuts them.
- Leave a downhill course and you have to go back in where you left it. Rejoin further down, or press R, and you are put back at that place.
- A yellow "!" beside the trail and on the screen warns of the worst: chutes, big drops, exposed edges, gaps, boulders and steep rock gardens.
- Raw downhill ground takes speed off you above about 45 km/h, more so in the churned-up run-in to a chute. Running a little wide is forgiven: outside the glades the trees stand back from the trail.
- Downhills have torn-up stretches and one to five steep chutes. Flying down a chute saves nothing: you pay for it on landing. Some cross-country descents have chutes and rough ground too.
- Pick a man or a woman as your rider. Everybody races together and has the same power.
- In the rider's view you hear the wind and your own breathing, and rough ground shakes the camera (the shake can be turned off in the settings). The sides of the picture streak past at speed while the trail ahead stays clear, more so the faster you go, and the picture bends like that of an action camera (the streaks are part of the motion blur setting).
- The game draws at most 60 pictures a second, also on faster screens.
- The crowd reacts: a gasp and hands up when you fall, wild for sprinting past a rival. A whip gets them going, and landing it straight makes them lose their minds: the bigger the whip, the louder, higher and longer.
- Enduro can be raced at night: a wide lamp on the handlebar lights the ground and follows the front wheel, a narrow one on the helmet reaches further and follows the rider's eyes. Every rider has a red tail light. Floodlights stand at the feed zones and at the start and the end of every stage. Night times are kept apart from day ones.
- Riders look along the trail and into the next corner; in the rider's view the camera turns a little with the head.
- With automatic gears an enduro stage starts in 9th, for the way down.
- The arrow keys ease the bars over: a tap is a small correction, holding the key turns further.
- Rivals come in four levels in every discipline: easy, medium, hard and pro. Medium is the default: a clean ride ends mid-field, a really good one can win.
- Everyone sprints off the line to reach the narrow trail first. On easy they give up sooner.
- Rivals have an energy reserve too. Some start too fast and fade; everyone winds it up on the last lap and sprints for the line with whatever they have left.
- Rushing through several gears uphill while still pedalling strains the chain: it crunches as a warning, then can snap, which means a repair. Lift off the pedals to shift safely.
- In the rain the brakes squeal again a couple of seconds after you last used them, without getting weaker.
- On a downhill, pedalling is always a sprint out of the saddle, so use it in short bursts and let the hill do the rest.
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
- Sag (setup) is how far the bike sinks under the rider: 15 % front and 25 % rear for cross-country, 20 % and 30 % for 4-cross and downhill unless you change it. More is softer, less is firmer.
- Each frame has its own leverage curve: cross-country bikes pedal firmly, 4-cross bikes pop, and downhill bikes soak up the ground.
- Each wheel has its own suspension and load. Braking loads the front, climbing the rear, and a wheel that goes light over bumps grips less.
- Bumps come in two kinds: braking bumps before corners and natural ones elsewhere. One side is always smoother.
- The rider has weight of their own. Brakes and hard hits throw it forward, slides and off-camber ground throw it sideways, landings push it down, and where it is decides how much each tyre grips. Arms and legs soak up rocks and roots, best when you are fresh and not pedalling, worst when tired or drinking. Too much at once and the rider is left hanging on; hit something else before they recover and they go over the bars or get bucked off.
- Rocks are solid: tyres roll up and over them. Hit a tall one slowly and it stops the wheel; clip its edge and it pushes you aside. The few dark, pointed ones in rock gardens cut tyres, even at moderate speed; tougher tyres and more pressure help.
- Tyres grip by slipping a little: most just before they slide, less once they do, so ease off to catch one. Braking, pedalling and turning share the same grip, and a locked wheel does not steer. The line in the middle of the trail is packed hard; the loose stones beside it grip less, except in berms.
- Position matters in the air: coast fast and the rider tucks in by themselves, which is quicker than pedalling out a tall gear. Sprinting makes you bigger.
- Hold the brakes on for long stretches of a downhill and the discs overheat: they scream, bite up to 40 % less and tire your arms. Brake late and hard, then let go so they cool.
- Riding close behind someone saves up to 30% of the air resistance.
- Geometry: the bikes use the published size L (S4) numbers of the Specialized Epic 8 in its low setting: 65.9° head angle, 475 mm reach, 610 mm stack, 435 mm chainstays, 1210 mm wheelbase, 120 mm travel.
- Seat post: the dropper lowers the saddle by itself on descents and adds 0.55 kg. The fixed post is lighter, but fast descents get very nervous. The downhill bike has no dropper: its saddle is bolted down low.
- Riders keep a finger on each brake lever and pull it when they brake: the left one is the front brake, the right one the rear.
- Best times are kept apart for each downhill help level and for dry, wet, snowy, icy and changeable weather.
- Snow is as slippery as light rain and holds the wheels back a little. Icy weather is worse than a storm, and the hollows that hold puddles in the rain are sheets of ice: roll over them straight, off the brakes. Mud freezes hard, and brakes stay dry.
- Pedalling only ever pushes at the rear wheel's contact with the ground: with no grip there it spins, and in the air it does nothing. Times from before the split show as "earlier best" until you set a new one.
- The minimap line is orange to red for climbs, blue for descents.

## Working on it

    npm install
    npm run dev     # live build at http://localhost:5178
    npm test        # riding simulation tests
    npm run build   # rebuild index.html from src/
    npm run format  # tidy the code (checked on every push)

The big test file is `test/sim.cases.js`; `test/sim-1` to `sim-6` each run a share of it, so they run side by side.

- `src/track.js`: course layout, features, terrain (courses themselves are in `src/courses.js`)
- `src/rubber.js`: how tyres grip, slip and lock
- `src/linkage.js`: leverage curves, springs and pedalling of each frame
- `src/keys.js`, `src/pad.js`, `src/settings.js`: keys, gamepad and the settings panel
- `src/ragdoll.js`: the loose body in a fall
- `src/smooth.js`: even motion on fast screens, by drawing between two simulation steps
- `src/bests.js`: where best times are kept
- `src/parts.js`, `src/people.js`: bike parts; faces, hair and caps
- `src/recorded.js`, `src/sounds/`: real recordings, with their sources in `src/sounds/README.md`
- `src/borrowed.js`, `src/sounds/borrowed/`: pieces cut from other people's videos, **not cleared for publishing**; its README says how to build without them
- `src/samples.js`: sounds worked out in code
- `src/flora.js`, `src/surface.js`, `src/lens.js`: trees, ground and rock surfaces, camera effects
- `src/net.js`, `src/voice.js`, `src/online.js`, `src/remote.js`: browser connections, voice chat, the lobby and shared race, and friends' riders
- The lobby says who can hear you. A voice call that gets lost is made again by itself, and you are told if the browser is blocking sound or your microphone is silent.
- A starter's pistol fires when the countdown ends, and a bell at the finish line rings for the last lap (races of two laps or more).
- Crowds, whistles and other riders are heard from where they stand: they rise in pitch and volume as you ride at them and drop once you are past, on speakers as well as headphones.
- The crowd roars louder as you get close, claps, whistles, rings cowbells and sounds horns. A coasting freehub clicks once for every tooth, at the speed the wheel turns. Riders grunt when they shove each other, and get angry if it goes on. They yell when they fall, and overheated brakes squeal, very high.
- The menu shows a version code at the bottom, so you can tell whether a refresh gave you the newest copy.
- `src/physics.js`: riding, gears, stamina, crashes, punctures, rivals
- `src/world.js`, `src/bike.js`, `src/mechanic.js`, `src/weather.js`: rendering
- `src/surface.js`: every texture (soil, grass, rock, bark, foliage), painted in code when the game starts, and the materials that use them
- `src/lens.js`: the camera: high dynamic range, contact shade, haze, sun rays, glow and film curve. It lowers its own resolution when the computer struggles, and asks for the faster graphics card where there are two.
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

Every push to `main` or `dev` runs the tests. A push to `main` also builds the game and publishes it to GitHub Pages (`.github/workflows/pages.yml`).

## Credits

- [three.js](https://threejs.org) (MIT licence), bundled into `index.html`.
- Elevation: EU-DEM, produced using Copernicus data and information funded by the European Union; USGS 3D Elevation Program. Read through [Open Topo Data](https://www.opentopodata.org).
- An unofficial fan project. Not affiliated with or endorsed by the UCI, the event organisers or the venues.
