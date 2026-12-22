import { LINES } from './lines.js';
// Course data only. The five venue courses follow the real race lines (lines.js) at half size, with real gradients.
// Which obstacle sits where is partly from the organisers' section names and partly made up.
//   cp: control points [x, z, altitude] of a closed loop. Every other position is an index into that list (4.5 = halfway from 4 to 5).
//   kind: 'four' (4-cross: four riders and a start gate), 'down' (downhill: alone against the clock) or nothing for cross-country laps.
//   steep: how many times steeper than the line says; the real downhills are eased in the line and get most of it back here.
//   fine: heights in the line are real metres and it has a point every 5 m, like the real courses.
//   finish: for the first two, where the run ends. The rest of the loop is out of sight and never ridden.
//   air: how quickly stamina comes back (thin air at altitude). Theme colours override the defaults in world.js.
const f = (type, a, b, label, o = {}) => ({ type, a, b, label, ...o });
const drop = (a, b, h, label = 'drop') => f('drop', a, b, label + ': left is safer', { h, safe: 1 });
const glade = (a, b, label = 'big trees') => f('glade', a, b, label); // a wide, steep piece with trees standing in the trail; give it about 5.4 m of width
const slab = (a, h = 2.2, label = 'boulder: left goes round') => f('slab', a, a, label, { h, safe: 1 }); // a boulder to ride over, h metres high; a is its top. Leave about 25 m clear before it and 12 m after
const maze = (a, b, label = 'big boulders') => f('boulders', a, b, label); // rocks as tall as the rider, left and right in turn
const loam = (a, b) => f('steps', a, b, 'loamy steps', { h: .42, loam: 1 }); // soft ledges of earth stepping down through the woods, about 4.6 m apart
const gap = (a, h = 1, len = 4) => f('double', a, a + len, 'gap', { h, gap: .55 }); // two mounds with nearly nothing between them
const canyon = (a, h, wide, label = 'canyon gap') => f('double', a, a + 8, label, { h, gap: .7, wide }); // a gap `wide` metres across, taken flat out; coming up short means the far side
const rubble = (a, b, h, label = 'steep rock garden') => f('rocks', a, b, label, { steep: h }); // a rock garden pitched steeper than the hill: h metres of extra drop, cut into it
const thin = (a, b, half = .85, label = 'narrow: hold your line') => f('narrow', a, b, label, { half }); // singletrack `half` metres to each side, with trunks or boulders just off the edge
const chasm = (a, h, wide, deep, label) => f('double', a, a + 8, label, { h, gap: .7, wide, deep, safe: 1 }); // a real canyon, `deep` metres down. A ledge of rock on the left is the only other way across
const line = (id) => LINES[id].split(' ').map((p) => p.split(',').map(Number)); // real courses: one point every 5 m, so position 10 is 50 m in; the others: every 10 m
const jump = (a, h = 1.1, label = 'jump', len = .55) => f('jump', a, a + len, label, { h });
const double = (a, h = 1.1, len = .55) => f('double', a, a + len, 'double', { h });

export const COURSES = {
  practice: {
    label: 'practice', place: 'the training loop', note: 'One short lap with every obstacle and a tip for each. You ride alone, so take your time.', practice: true, cp: line('practice'), over: [1],
    features: [
      f('rocks', 11.06, 11.96, 'loose rocks', { light: true }), f('roots', 13.27, 14.48, 'roots'), f('ruts', 16.49, 17.6, 'ruts'), f('camber', 23.12, 24.43, 'off-camber', { tilt: -.15 }),
      f('edge', 25.14, 30.57, 'exposed ridge', { side: -1, depth: 9 }), f('rocks', 27.15, 28.45, 'rock garden'), drop(32.17, 32.5, 1.5), f('steps', 34.79, 35.59, 'rock steps', { h: .38 }),
      f('berms', 36.4, 47.26, 'berms'), f('mud', 53.09, 53.99, 'mud'), f('bridge', 61.93, 62.84, 'boardwalk'), f('rollers', 65.55, 67.16, 'rollers'), jump(68.57, 1.05, 'jump', 1.8), double(71.79, 1.05, 1.9),
      rubble(51.5, 52.5, 2), thin(48.3, 49.5, .95),
    ],
    tips: [[0, 2.82, 'start'], [3.02, 6.03, 'sprint'], [6.64, 8.45, 'gears'], [8.65, 9.55, 'feed'], [32.78, 34.18, 'brakes'], [63.64, 64.55, 'tech'], [77.42, 81.94, 'finish']], // the rest come from the obstacles themselves
    wide: [[0, 3.02, 3.4], [3.02, 8.45, 2.4], [8.45, 10.05, 2.7], [10.05, 24.13, 1.35], [24.13, 31.67, 2], [31.67, 34.69, 2.3], [34.69, 35.99, 2], [35.99, 52.28, 2.3], [52.28, 54.8, 2.4], [54.8, 61.13, 2], [61.13, 61.73, 1.7], [61.73, 63.04, 1], [63.04, 65.35, 2.7], [65.35, 74.9, 2.4], [74.9, 79.93, 2.6], [79.93, 83, 3.4]],
    forest: [[10.26, 23.73]], zones: [[8.75, 9.45], [63.74, 64.45]], theme: {},
  },

  fourcross: {
    label: 'bike park', place: 'the 4-cross track', note: 'Four riders out of one gate, straight down the hill over jumps and through three big berms. No laps, no feed zone: first to the bottom wins.', kind: 'four', cp: line('fourcross'), finish: 48, // the race ends here; the rest of the loop is the track back up
    features: [
      double(2.1, 1, 1.85), jump(4.5, 1.1, 'table', 1.7), drop(6.9, 7.74, 1.2, 'step-down'), f('berms', 9.6, 15.6, 'berm'),
      f('rollers', 16.4, 18, 'rollers'), double(18.8, 1.1, 1.85), f('berms', 22.6, 28.8, 'berm'),
      double(29.8, 1.2, 1.85), jump(32.4, 1.2, 'table', 1.7), f('berms', 35.6, 42.4, 'last berm'), jump(43.6, 1.2, 'finish jump', 1.7),
      f('narrow', 16.4, 18, 'narrow', { half: 1.9, open: true }),
    ],
    wide: [[0, 47, 2.9], [47, 53, 3.4], [53, 78, 1.6], [78, 82, 3.2]],
    forest: [], zones: [],
    theme: { grass: ['#7fa04e', '#8fae55', '#a3b75c', '#6d9148'], dirt: '#c08a58', dirt2: '#a87447' },
  },

  stadium: {
    label: 'stadium', place: 'under the grandstands', note: 'Short, tight and loud. Three steep hairpins stacked under each other with a jump between every one, so there is always a way past on the inside.', kind: 'four', cp: line('stadium'), finish: 45.3,
    features: [
      double(2.4, 1, 1.85), jump(4.7, 1.1, 'table', 1.7), f('berms', 7, 13.7, 'berm'), f('rollers', 14.4, 16, 'rollers'), double(16.6, 1.1, 1.85), f('berms', 18.8, 25.8, 'berm'),
      drop(26.3, 27.14, 1.2, 'step-down'), jump(28.3, 1.2, 'table', 1.7), f('berms', 30.6, 38, 'last berm'), double(38.8, 1.2, 1.85), jump(42, 1.2, 'finish jump', 1.7),
      f('narrow', 14.4, 16, 'narrow', { half: 1.9, open: true }),
    ],
    wide: [[0, 44, 2.9], [44, 50, 3.4], [50, 68, 1.6], [68, 72, 3.2]],
    forest: [], zones: [],
    theme: { grass: ['#8a9a58', '#99a660', '#7a8c50', '#a8ad68'], dirt: '#b58158', dirt2: '#9a6b46', trees: { max: 900, base: .04, pine: .3 } },
  },

  alpine: {
    label: 'alpine', place: 'down the ski slope', note: 'The fast one. A long first straight with three big jumps, two wide hairpins, and a last straight where a good pump can still win it.', kind: 'four', cp: line('alpine'), finish: 56.4,
    features: [
      double(2.6, 1.1, 1.85), jump(5.2, 1.2, 'table', 1.7), double(7.9, 1.2, 1.85), f('berms', 11.4, 21.2, 'berm'), f('rollers', 22.2, 24, 'rollers'), double(24.8, 1.2, 1.85),
      jump(28.8, 1.3, 'big table', 1.75), drop(32.4, 33.24, 1.3, 'step-down'), f('berms', 35.4, 43.6, 'berm'), jump(44.4, 1.2, 'table', 1.7), double(47.6, 1.2, 1.85), jump(50.4, 1.3, 'finish jump', 1.75),
      f('narrow', 22.2, 24, 'narrow', { half: 1.9, open: true }),
    ],
    wide: [[0, 55, 3], [55, 62, 3.4], [62, 109, 1.6], [109, 113, 3.2]],
    forest: [], zones: [], boulders: 160, lift: [[60, 24], [140, 175]],
    theme: { grass: ['#74a850', '#88b858', '#9cc264', '#639a48'], dirt: '#9c7452', dirt2: '#805d40', leaves: ['#88a84c', '#6d984b'], trees: { max: 1600, base: .08, pine: .95 }, far: { h: [170, 180], r: [110, 90], c: '#e9eeee' } },
  },

  pines: {
    label: 'pines', place: 'in the deep woods', note: 'Hardly a straight on it. Big sweeping berms swing you down through tall pines, with one patch of roots the builders never cleared.', kind: 'four', cp: line('pines'), finish: 54.7,
    features: [
      jump(2.2, 1, 'table', 1.7), double(4.5, 1.1, 1.85), f('berms', 7, 20.2, 'S-berms'), drop(20.8, 21.64, 1.2, 'step-down'), f('roots', 23, 24.2, 'roots'), f('berms', 25.6, 34, 'berm'),
      f('rollers', 34.6, 36.2, 'rollers'), f('berms', 37.4, 47.3, 'the long berm'), double(47.8, 1.2, 1.85), jump(51.1, 1.2, 'finish jump', 1.7),
      f('narrow', 34.6, 36.2, 'narrow', { half: 1.9, open: true }),
    ],
    wide: [[0, 53, 2.9], [53, 60, 3.4], [60, 83, 1.6], [83, 87, 3.2]],
    forest: [[8, 47]], zones: [],
    theme: { grass: ['#6c8f4a', '#7f9c50', '#5a7f42', '#93a055'], forest: '#45683c', dirt: '#8a6142', dirt2: '#6f4c33', leaves: ['#c98a3a', '#a9a24a', '#7ba049'], trees: { max: 5600, base: .6, pine: .9 } },
  },

  blackrun: {
    label: 'black run', place: 'the forest downhill', note: 'Steep, dark and rough: roots, rock gardens and three drops between the trees. You ride alone against the clock.', kind: 'down', steep: 1.3, cp: line('blackrun'), finish: 83.6,
    features: [
      f('roots', 2.6, 4.4, 'roots'), f('rocks', 5.4, 6.8, 'loose rocks', { light: true }), f('berms', 7.6, 11, 'berms'), drop(12, 12.94, 1.9), f('rocks', 14.8, 16.2, 'rock garden'),
      f('berms', 17.8, 21.8, 'berms', { quiet: true }), f('roots', 22.8, 24.4, 'root chute'), jump(25.8, 1.1, 'jump', 1.75), f('ruts', 28.8, 30.6, 'ruts'), f('berms', 31.6, 34.8, 'berms'),
      f('steps', 36.2, 37.3, 'rock steps', { h: .38 }), maze(38.5, 40.5), f('berms', 41.8, 47.2, 'berms', { quiet: true }), f('roots', 47.6, 49, 'roots'), f('berms', 49.8, 52.2, 'berm', { quiet: true }),
      f('mud', 53.4, 55, 'mud'), f('berms', 56.4, 60.4, 'berms', { quiet: true }), drop(61.7, 62.78, 2.7, 'big drop'), f('berms', 65.4, 68.8, 'berms'),
      f('berms', 73.2, 77, 'berms', { quiet: true }), jump(78.4, 1, 'finish jump', 1.75), glade(42, 47), glade(56.6, 60.2), glade(73.4, 77),
      rubble(69.9, 71.4, 3), thin(72, 72.9),
    ],
    wide: [[0, 1.2, 3.2], [1.2, 83, 2], [12, 14.4, 2.3], [22.4, 24.8, 1.6], [28.4, 31, 1.7], [47.4, 49.4, 1.6], [62, 64.4, 2.4], [41.5, 47.3, 3.9], [56, 60.7, 3.9], [72.9, 77.5, 3.9], [82, 93, 3.4], [93, 125, 1.6]],
    forest: [[1.6, 80]], zones: [], land: { rise: .9 },
    theme: { grass: ['#5f8a48', '#6e9750', '#7da257', '#527c41'], forest: '#3a5a37', dirt: '#7a5a42', dirt2: '#5f4532', leaves: ['#6f9446', '#87a24c', '#58844a'], trees: { max: 5600, base: .8, pine: .9 } },
  },

  hardline: {
    label: 'hard line', place: 'the slate quarry', note: 'The hardest run of all: rock rolls straight out of the gate, a 5 metre cliff, two walls of loose rock and a canyon 16 metres across. Hit the canyon flat out, or creep over the ledge on its left. Fall in and it’s the helicopter.', kind: 'down', fine: true, cp: line('hardline'), finish: 188,
    features: [
      f('rocks', 6.5, 9.5, 'loose slate', { light: true }), slab(17, 2.6), drop(24, 27.5, 3.4, 'big drop'), f('berms', 35, 42, 'berm'), rubble(44, 47.6, 4, 'the scree wall'), f('steps', 49, 51.4, 'rock steps', { h: .38 }), maze(53, 57.6),
      glade(60, 75.5), loam(70.6, 74.6), canyon(79, 2, 9, 'road gap'), f('berms', 91, 97, 'berm', { quiet: true }), drop(97, 102, 5, 'the cliff'), f('berms', 110.5, 117, 'berm'), f('berms', 121, 126.5, 'berm', { quiet: true }),
      slab(130.5, 3), f('roots', 135, 138, 'roots'), glade(139.5, 151.5), chasm(155.5, 1.9, 16, 8, 'canyon: flat out, or the ledge on the left'), jump(176, 1.1, 'finish jump', 4),
      rubble(107, 110, 3, 'the quarry steps'), thin(31.2, 33.8, .9),
    ],
    wide: [[0, 4, 3.2], [4, 184, 2.7], [59, 76.5, 5.4], [77, 90, 3], [94, 109, 3.2], [138.5, 152.5, 5.4], [153.5, 171, 3.4], [184, 199, 3.4], [199, 465, 1.6]],
    forest: [[4, 184]], zones: [], boulders: 480, land: { rise: 1 },
    theme: { grass: ['#6f8a48', '#81964f', '#95995a', '#5d7a42'], forest: '#4c6b3c', dirt: '#7d6a5c', dirt2: '#675649', stone: '#7f8894', trees: { max: 5800, base: 0.6, pine: .9 }, far: { h: [170, 170], r: [110, 90], c: '#dfe5ea' } },
  },

  timber: {
    label: 'timber', place: 'the steep woods', note: 'Three times the trail opens out and winds down through the forest, over a gap and loamy steps, with trees standing in the middle of it. Look past the trunks at the gaps, and brake before you go in.', kind: 'down', steep: 1.15, fine: true, cp: line('timber'), finish: 191,
    features: [
      f('rocks', 4, 7, 'loose rocks', { light: true }), glade(13, 36), loam(29.5, 34.6), drop(38.8, 41.8, 2.8, 'big drop'), rubble(46.8, 49.8, 3), jump(53.8, 1.2, 'table', 4), gap(61.5),
      glade(59.5, 94.3), loam(89.6, 93.6), drop(98.5, 101.5, 3.2, 'huge drop'), f('roots', 106.5, 109.5, 'roots'), f('mud', 111.5, 114, 'mud'), jump(116.5, 1.3, 'big table', 4), f('ruts', 124.5, 127.5, 'ruts'),
      glade(130.5, 150.3), drop(155.3, 158.3, 2.5, 'big drop'), maze(162.6, 167), double(171.3, 1.2, 4), jump(180.3, 1.3, 'finish jump', 4),
      slab(10.4, 2.2),
      thin(95.3, 97),
    ],
    wide: [[0, 4, 3.2], [4, 187.3, 2.3], [12, 36.8, 5.4], [36.8, 45.8, 2.7], [58.5, 95, 5.4], [96.5, 105.5, 2.8], [129.5, 151.3, 5.4], [153.3, 162.3, 2.7], [187.3, 208, 3.4], [208, 453, 1.6]],
    forest: [[8, 178.3]], zones: [], land: { rise: 1 },
    theme: { grass: ['#5f8c4a', '#6f9a52', '#547f43', '#7fa557'], forest: '#3d6039', dirt: '#855f43', dirt2: '#684832', leaves: ['#7f9c49', '#a8a24a', '#6d8f45'], trees: { max: 5800, base: 0.85, pine: .9 }, far: { h: [130, 150], r: [120, 90], c: '#b9ccc0' } },
  },

  cliffs: {
    label: 'cliffs', place: 'the freeride face', note: 'Seven drops down one steep face, the last of them four metres high. The left side always rolls; the right side flies. Come in too slowly there and you go over the bars.', kind: 'down', steep: 1.2, fine: true, cp: line('cliffs'), finish: 166,
    features: [
      f('rocks', 3.5, 6.5, 'scree', { light: true }), drop(11, 13.5, 2), drop(20.6, 23.6, 2.8, 'big drop'), glade(28.1, 41), loam(37, 40.7), drop(45.5, 48.9, 3.4, 'the cliff'), f('steps', 53.5, 55.7, 'rock steps', { h: .36 }), maze(57.7, 62.2),
      jump(64.5, 1.3, 'big table', 4), glade(72.5, 86), loam(82.6, 85.6), drop(90.6, 93.6, 3, 'big drop'), rubble(99.1, 102.1, 3), drop(106.6, 109.6, 2.6, 'big drop'), drop(115.6, 118.2, 2.2), glade(121.5, 139.9), gap(122.5),
      drop(143.9, 148, 4, 'the big one'), jump(155.5, 1.3, 'finish jump', 4),
      slab(18, 2.8),
      thin(103.5, 105.6),
    ],
    wide: [[0, 4, 3.2], [4, 162, 2.6], [27.1, 41.5, 5.4], [41.5, 53.5, 3], [71.5, 86.6, 5.4], [86.6, 97.6, 3], [120.8, 140.9, 5.4], [140.9, 154, 3.2], [162, 183, 3.4], [183, 416, 1.6]],
    forest: [[4, 159]], zones: [], boulders: 420, land: { rise: 1 },
    theme: { grass: ['#8f9a58', '#a1a862', '#7f8c50', '#b0a96a'], forest: '#5f7446', dirt: '#b08a66', dirt2: '#94714f', stone: '#a39c92', leaves: ['#a8a84c', '#c2ab4d', '#8fa04a'], trees: { max: 5800, base: 0.5, pine: .95 }, far: { h: [180, 190], r: [110, 80], c: '#e4e2dc' } },
  },

  fortwilliam: {
    label: 'Fort William', place: 'Aonach Mor, Scotland', note: 'The long one: rock and bog up top, then deep into the woods, then flat out over the big jumps to the finish. Route from OpenStreetMap contributors, obstacles placed by hand.', kind: 'down', steep: 1.3, real: true, cp: line('fortwilliam'), finish: 293,
    features: [
      f('rocks', 5, 9, 'moorland rocks', { light: true }), f('berms', 10, 20, 'berms'), f('rocks', 22, 26, 'rock garden'), drop(29, 31.3, 1.9), f('berms', 35, 47, 'berms', { quiet: true }), f('mud', 53, 57, 'peat bog'),
      f('berms', 61, 73, 'berms'), maze(75, 79.7), f('steps', 81, 83.2, 'rock steps', { h: .36 }), f('berms', 85, 115, 'berms', { quiet: true }), f('roots', 121, 125, 'forest roots'), drop(129.4, 132.2, 2.6, 'big drop'),
      f('berms', 137, 157, 'berms', { quiet: true }), f('roots', 158.5, 162, 'roots'), f('ruts', 168.5, 172, 'ruts'), f('berms', 173.5, 180, 'berms', { quiet: true }), f('berms', 183, 193, 'berms', { quiet: true }),
      jump(197, 1.2, 'table', 3.8), rubble(205, 209, 4), f('berms', 218, 227, 'berms'), jump(231, 1.2, 'table', 3.8), f('berms', 242, 250, 'berms', { quiet: true }),
      f('rollers', 97.2, 103.6, 'waves: pump them'), double(254, 1.2, 4), jump(262, 1.3, 'motorway table', 4), double(270, 1.2, 4), jump(279, 1.3, 'finish jump', 4),
      glade(138, 156.5), loam(142.5, 146), glade(183.5, 192.5),
      slab(213.5, 2.4),
      thin(105.8, 108.2),
    ],
    wide: [[0, 4, 3.2], [4, 250, 2.1], [250, 289, 2.6], [289, 312, 3.4], [312, 744, 1.6], [137, 157.5, 4.1], [182.5, 193.5, 4.1]],
    forest: [[4, 287]], zones: [], boulders: 240, land: { rise: .9 },
    theme: { grass: ['#8a8f4c', '#9d9a55', '#7c8a48', '#a68f58'], forest: '#4d6a42', dirt: '#8f7a68', dirt2: '#75624f', stone: '#8f9092', leaves: ['#8f9446', '#b08a45', '#6d8a4a'], trees: { max: 5800, base: 0.6, pine: .85 }, far: { h: [130, 150], r: [120, 100], c: '#d9dfe0' } },
  },

  leogang: {
    label: 'Leogang', place: 'Speedster, Austria', note: 'Fast berms and huge tables cut through the forest, then a steep, rooty plunge between the trees to the finish. Route from OpenStreetMap contributors, obstacles placed by hand.', kind: 'down', steep: 1.3, real: true, cp: line('leogang'), finish: 227,
    features: [
      f('berms', 3, 19, 'berms'), jump(22.5, .9, 'table', 3.9), f('rocks', 29, 33, 'rock garden'), f('berms', 36, 59, 'berms', { quiet: true }), f('steps', 61, 63.2, 'rock steps', { h: .36 }), f('berms', 65, 75, 'berms', { quiet: true }),
      drop(77.5, 79.9, 2), jump(87, 1.2, 'table', 4), f('berms', 95, 100, 'berm', { quiet: true }), jump(104, 1.3, 'motorway table', 4.1), double(112, 1.2, 4.2), jump(120.5, 1.3, 'big table', 4.2), double(134, 1.2, 4.2),
      f('berms', 148, 157, 'berms'), f('roots', 159, 163, 'steep roots'), f('berms', 165, 181, 'berms', { quiet: true }), rubble(185, 188.5, 3.2), f('berms', 189.5, 203, 'berms', { quiet: true }),
      f('roots', 205, 208.5, 'root chute'), drop(211, 213.4, 2.6, 'big drop'), jump(219.5, 1.2, 'finish jump', 4),
      f('rollers', 150.2, 157.2, 'waves: pump them'), glade(166, 184.4), loam(181.6, 184.3), glade(190, 202.5),
      slab(85, 2.4),
      thin(34, 36.3),
    ],
    wide: [[0, 4, 3.2], [4, 76, 2.1], [76, 147, 2.7], [147, 210, 1.9], [210, 224, 2.4], [224, 246, 3.4], [246, 472, 1.6], [165, 185, 4.1], [189, 203.5, 4.1]],
    forest: [[4, 222]], zones: [], land: { rise: .9 }, 
    theme: { grass: ['#7ea64c', '#93b655', '#a8c161', '#6d9747'], forest: '#426a3e', dirt: '#a98260', dirt2: '#8d694c', stone: '#a8a7a2', trees: { max: 5800, base: 0.65, pine: .92 }, far: { h: [180, 200], r: [120, 90], c: '#eef1f0' } },
  },

  msa: {
    label: 'Mont-Sainte-Anne', place: 'Quebec, Canada', note: 'Steep from top to bottom: a rocky start, jumps between the maples, and long, rough woods all the way to the line. Route from OpenStreetMap contributors, obstacles placed by hand.', kind: 'down', steep: 1.3, real: true, cp: line('msa'), finish: 266,
    features: [
      f('berms', 1, 8, 'berms'), f('rocks', 11, 15, 'rock garden'), drop(19, 21.2, 1.9), f('berms', 29, 38, 'berms', { quiet: true }), jump(43.5, 1.2, 'table', 3.7), double(51.5, 1.2, 3.9), jump(59, 1.1, 'table', 3.7),
      f('berms', 67, 90, 'berms', { quiet: true }), maze(91.6, 96.4), f('roots', 99, 103, 'roots'), drop(107.5, 109.8, 2.9, 'big drop'), f('rocks', 115.5, 119, 'loose rocks', { light: true }), f('berms', 121, 129, 'berms', { quiet: true }),
      f('ruts', 131, 135, 'ruts'), f('steps', 138, 140, 'rock steps', { h: .36 }), f('roots', 145, 149, 'root chute'), f('berms', 153, 161, 'berms'), jump(165.5, 1.3, 'big table', 3.8), gap(172.5),
      f('berms', 180, 198, 'berms', { quiet: true }), rubble(200, 204, 3.6), f('mud', 206.5, 210, 'mud'), drop(214, 216.2, 2), f('berms', 222, 232, 'berms', { quiet: true }), f('roots', 233, 237, 'last roots'),
      f('berms', 240, 256, 'berms', { quiet: true }), jump(259, 1.2, 'finish jump', 3.7),
      f('rollers', 218, 223.8, 'waves: pump them'), glade(171, 197.5), loam(184, 188), glade(240.5, 254),
      slab(26.2, 2.3),
      thin(141, 143.7),
    ],
    wide: [[0, 4, 3.2], [4, 262, 2.1], [262, 284, 3.4], [284, 590, 1.6], [170, 198.5, 4.1], [239.5, 255, 4.1]],
    forest: [[4, 260]], zones: [], land: { rise: .9 },
    theme: { grass: ['#6f9a4c', '#84a854', '#98b25c', '#5f8a45'], forest: '#3f6440', dirt: '#94745a', dirt2: '#785b45', stone: '#9a9a98', leaves: ['#d8772f', '#d9a53a', '#b8452f', '#8f9c45'], trees: { max: 5800, base: 0.75, pine: .55 }, far: { h: [70, 80], r: [150, 120], c: '#8fa58a' } },
  },

  schladming: {
    label: 'Schladming', place: 'Planai, Austria', note: 'Steep, and it stays steep. Tight turns stacked down the ski mountain, and a last set of berms into the stadium. Route from OpenStreetMap contributors, obstacles placed by hand.', kind: 'down', steep: 1.3, real: true, cp: line('schladming'), finish: 243.5,
    features: [
      f('rocks', 3, 7, 'loose rocks', { light: true }), f('berms', 9, 20.6, 'berms'), drop(22.5, 25.2, 2), rubble(28.6, 32, 3), f('berms', 33, 39, 'berms', { quiet: true }), f('ruts', 40, 44, 'ruts'), f('berms', 45, 57, 'berms', { quiet: true }), f('berms', 59, 65.5, 'berms', { quiet: true }),
      jump(69.3, 1.1, 'table', 4.4), f('berms', 75, 79.5, 'berms', { quiet: true }), drop(82, 84.7, 2.8, 'big drop'), f('berms', 91, 108.8, 'berms'), maze(110.4, 115.2), f('steps', 117, 119.5, 'rock steps', { h: .36 }),
      f('berms', 121, 127, 'berms', { quiet: true }), f('berms', 131.5, 137.5, 'berms', { quiet: true }), f('roots', 138.5, 142.5, 'root chute'), f('berms', 143.5, 164.8, 'the switchbacks'), f('berms', 169, 191, 'berms', { quiet: true }), gap(193, 1, 4.6),
      f('berms', 201, 208.5, 'berms', { quiet: true }), f('berms', 210.5, 219, 'berms', { quiet: true }), jump(220.7, .9, 'finish jump', 4.4), f('berms', 226.5, 242.5, 'stadium turns'),
      f('rollers', 145, 152.8, 'waves: pump them'), glade(45.5, 57), glade(169.5, 200),
      thin(125.6, 128.4),
    ],
    wide: [[0, 4, 3.2], [4, 225, 2.1], [225, 238, 2.6], [238, 262, 3.4], [262, 561, 1.6], [44.5, 58, 4.1], [168.5, 201, 4.1]],
    forest: [[4, 238]], zones: [], lift: [[60, 20], [420, 330]], land: { rise: 1.2 },
    theme: { grass: ['#6da548', '#82b651', '#97c05c', '#5b9742'], forest: '#416a3a', dirt: '#86603f', dirt2: '#6b4b31', leaves: ['#88a84c', '#a3b552', '#6d984b'], trees: { max: 5800, base: 0.65, pine: .93 }, far: { h: [150, 170], r: [110, 80], c: '#dfe7e6' } },
  },

  vallnord: {
    label: 'Vallnord', place: 'La Massana, Andorra', note: 'The 2019 World Cup line: loose scree at the top, a fast middle, then rough woods down to the village. Route from OpenStreetMap contributors, obstacles placed by hand.', kind: 'down', steep: 1.35, real: true, cp: line('vallnord'), finish: 196,
    features: [
      f('rocks', 3, 7, 'scree', { light: true }), f('berms', 9, 17, 'berms'), drop(19.6, 22, 2), f('roots', 24.5, 28, 'pine roots'), rubble(32, 36, 3.4), f('berms', 37.3, 55.5, 'berms', { quiet: true }), f('berms', 59.5, 79.5, 'berms', { quiet: true }),
      f('steps', 81, 83.4, 'rock steps', { h: .36 }), f('berms', 87.5, 108.6, 'berms'), drop(110.6, 113, 2.7, 'big drop'), jump(116, 1.2, 'table', 4.1), double(122, 1.2, 4.2), f('berms', 127, 133, 'berms', { quiet: true }), f('mud', 136, 139.5, 'spring mud'),
      maze(142.4, 147.4), f('berms', 151.5, 159, 'berms', { quiet: true }), f('ruts', 164.5, 168.5, 'ruts'), f('berms', 173, 181, 'last berms'), jump(184, 1.2, 'finish jump', 4.1),
      glade(38, 55), loam(42.6, 46.2), glade(88, 107),
      thin(149.4, 151.9),
    ],
    wide: [[0, 4, 3.2], [4, 184, 2.1], [184, 192, 2.6], [192, 214, 3.4], [214, 387, 1.6], [37, 56, 4.1], [87, 108, 4.1]],
    forest: [[4, 190]], zones: [], boulders: 260, land: { rise: 1.4 },
    theme: { grass: ['#a3a457', '#b6b061', '#8f9a50', '#c2b66e'], forest: '#7d8a4c', dirt: '#c49a72', dirt2: '#a98059', stone: '#a9a29a', leaves: ['#a8a84c', '#c2ab4d', '#8fa04a'], trees: { max: 5800, base: 0.55, pine: .94 }, far: { h: [160, 180], r: [110, 90], c: '#efece6' } },
  },

  snowshoe: {
    label: 'Snowshoe', place: 'West Virginia, USA', note: 'Rock, roots and more rock under the hardwoods, broken up by long fast runs with some of the biggest jumps here. Route from OpenStreetMap contributors, obstacles placed by hand.', kind: 'down', steep: 1.35, real: true, cp: line('snowshoe'), finish: 222,
    features: [
      f('rocks', 3, 7, 'loose rocks', { light: true }), f('berms', 7.8, 21, 'berms'), drop(23.8, 26.1, 2.1), f('rocks', 29, 33, 'rock garden'), f('berms', 35, 40, 'berms', { quiet: true }), jump(43, 1.2, 'table', 3.9), double(50.5, 1.2, 4), f('roots', 57, 61, 'roots'),
      f('berms', 65, 71, 'berms', { quiet: true }), f('mud', 74, 77.5, 'mud'), maze(80.4, 85.6), f('berms', 87, 91, 'berms', { quiet: true }), jump(95, 1.3, 'big table', 4), double(103, 1.2, 4), f('rocks', 109.5, 112.5, 'loose rocks', { light: true }), drop(115, 117.3, 2.8, 'big drop'),
      f('berms', 119, 127.6, 'berms'), f('roots', 129, 132.5, 'root chute'), f('berms', 133.5, 142.6, 'berms', { quiet: true }), f('steps', 145, 147.2, 'rock steps', { h: .36 }), f('ruts', 150, 154, 'ruts'), f('berms', 163, 171, 'berms', { quiet: true }), rubble(174, 178, 4, 'last rock garden'),
      f('rollers', 13.2, 20.2, 'waves: pump them'), glade(181, 202), gap(183), loam(196, 200), f('berms', 202.5, 208.6, 'berms', { quiet: true }), jump(211, 1.2, 'finish jump', 3.9),
      glade(134, 142.5),
      slab(158, 2.4),
      thin(162.1, 164.4),
    ],
    wide: [[0, 4, 3.2], [4, 208, 2.1], [180, 202.5, 5], [208, 218, 2.6], [218, 240, 3.4], [240, 468, 1.6], [133, 143.5, 4.1]],
    forest: [[4, 216]], zones: [], boulders: 200, land: { rise: .8 },
    theme: { grass: ['#7f9c4e', '#94a957', '#a8ae5e', '#6d8c46'], forest: '#6c7440', dirt: '#8c684a', dirt2: '#6f5139', stone: '#94928c', leaves: ['#cf5a2e', '#e08a35', '#d8b045', '#a7a848', '#b8452f'], trees: { max: 5800, base: 0.7, pine: .35 }, far: { h: [60, 60], r: [160, 120], c: '#a9b596' } },
  },

  loam: {
    label: 'loam', place: 'the home course', note: 'A bit of everything: rooty singletrack, an exposed ridge, a boardwalk and three big drops.',
    cp: [
      [0, 0, 0], [40, 0, 0], [80, -4, .5], [110, -20, 2], [118, -50, 5], [100, -76, 9], [66, -84, 12], [36, -92, 15],
      [28, -112, 17], [46, -128, 20], [80, -126, 23], [112, -128, 26], [132, -146, 28.5], [126, -172, 31], [98, -182, 33],
      [62, -178, 34], [28, -186, 34], [-6, -180, 33], [-34, -164, 30], [-44, -136, 21.5], [-28, -112, 18], [-36, -86, 14.5],
      [-62, -76, 11], [-82, -92, 8], [-104, -84, 5], [-108, -56, 3], [-90, -36, 2], [-96, -8, 2], [-120, 14, 5],
      [-124, 44, 11.5], [-98, 60, 13], [-64, 56, 14], [-40, 66, 12], [-10, 72, 9], [30, 64, 6], [64, 70, 4], [92, 58, 2],
      [96, 36, 1], [70, 28, .5], [30, 30, 0], [-10, 30, 0], [-36, 20, 0], [-34, 2, 0],
    ],
    features: [
      f('roots', 8.5, 9.5, 'forest roots'), f('ruts', 10, 11.4, 'ruts'), f('rocks', 12.9, 13.8, 'loose rocks', { light: true }), f('rollers', 14.3, 15.2, 'rollers'),
      f('edge', 15.4, 18.3, 'exposed ridge', { side: -1, depth: 9 }), f('rocks', 16, 17.3, 'rock garden'), drop(17.72, 18.04, 2.1, 'big drop'), f('steps', 18.42, 18.95, 'rock steps', { h: .42 }),
      f('roots', 19.1, 20.2, 'root chute'), f('berms', 20.5, 24, 'berms'), drop(22.3, 22.62, 1.5), rubble(24.25, 24.8, 2.8),
      f('jump', 25.45, 26, 'jump', { h: 1.05 }), f('mud', 26.25, 27.2, 'mud'), f('ruts', 29.8, 30.7, 'ruts'), f('camber', 30.95, 31.9, 'off-camber roots', { tilt: -.2 }),
      f('roots', 31.05, 31.8, 'off-camber roots'), f('jump', 32.4, 33, 'jump', { h: 1.2 }), f('double', 33.35, 34, 'double', { h: 1.15 }),
      drop(34.5, 34.85, 1.8, 'big drop'), f('berms', 35.2, 38.3, 'berms'), f('bridge', 38.85, 39.4, 'boardwalk'), f('mud', 39.6, 40.4, 'mud'),
      thin(27.36, 27.68),
    ],
    wide: [[42.2, 43, 3.4], [0, 2.4, 3.4], [2.4, 7.2, 2.3], [7.2, 12.7, 1.15], [16, 17.3, 2.1], [17.3, 18.3, 2.3], [18.3, 20.4, 1.4], [20.5, 24, 2.3], [24, 25.2, 2], [25.2, 27.4, 2.7], [27.4, 28.3, 2], [28.3, 32, 1.2], [32, 38.3, 2.4], [38.3, 38.75, 1.8], [38.75, 39.5, .95], [39.5, 42.2, 2.7]],
    forest: [[7.3, 12.8], [18.3, 20.4], [28.2, 32]], zones: [[1.35, 2.05], [26.35, 27.05]], theme: {},
  },

  nove: {
    label: 'Nové Město', place: 'Vysočina Arena, Czech Republic', note: 'Out of the biathlon stadium into dark spruce, up to the forest top and back. Rock gardens, steep little climbs and a 2 m vertical drop.', real: true, cp: line('nove'), over: [1],
    features: [
      jump(21, 1.1, 'grey line', 3.4), f('rocks', 66, 71, 'rocky climb', { light: true }), f('ruts', 73, 78, 'ruts'), f('roots', 80, 87, 'expert climb'),
      f('rocks', 98, 106, "rock'n'robe"), f('roots', 124, 131, 'super climb'), f('ruts', 136, 141, 'ruts'), drop(158, 160.1, 2.1, 'vertical drop'),
      f('rocks', 179, 184, 'rock garden'), f('roots', 198, 204, 'forest roots'), f('rollers', 210, 216, 'BMX track'), f('ruts', 222, 227, 'pro climb'),
      drop(233, 235.1, 1.5, 'drop'), f('berms', 240.8, 253, 'S-bends'), jump(257, 1.1, 'jump', 3.4), f('berms', 275, 282, 'last turn'),
      double(306, 1.1, 3.4), f('berms', 5, 8, 'berms', { quiet: true }), f('berms', 92, 96, 'berms', { quiet: true }), f('berms', 112, 118, 'berms', { quiet: true }),
      f('berms', 151, 157, 'berms', { quiet: true }), f('berms', 167, 172, 'berms', { quiet: true }), f('berms', 205, 208, 'berms', { quiet: true }), f('berms', 217, 220, 'berms', { quiet: true }),
      f('berms', 270, 273, 'berms', { quiet: true }), f('berms', 287, 289, 'berms', { quiet: true }), f('berms', 289, 295, 'berms', { quiet: true }),
      rubble(108.6, 111.2, 3), thin(163.1, 165.6),
    ],
    wide: [[0, 322, 2.2], [64, 108, 1.35], [122, 150, 1.35], [196, 207, 1.35], [219, 238, 1.35], [98, 106, 2], [179, 184, 2], [256, 263, 2], [20, 28, 2.3], [157, 165, 2.3], [232, 240, 2.3], [256, 264, 2.3], [305, 313, 2.3], [10, 17.6, 2.7], [186, 193.6, 2.7], [313, 322, 3.2], [0, 5, 3]],
    forest: [[64, 108], [122, 150], [196, 207], [219, 238]], zones: [[11, 16.6], [187, 192.6]], paved: [[300, 320], [0, 8]],
    stands: true, huts: [[-20, 20, .75, 'lodge']], range: [52, 98], land: { rise: .7 },
    theme: { grass: ['#6f9450', '#7f9c50', '#8fa256', '#5c8349'], forest: '#3f6239', dirt: '#8d6a4a', dirt2: '#6f523b', leaves: ['#7ba049', '#93ad4e', '#5f8f4a', '#a9b14c'], trees: { max: 6800, base: .9, pine: .95, where: (x, z) => (z > -12 && x < 118 ? .03 : 1) }, far: { h: [35, 45], r: [150, 110], c: '#c7dcc0' } },
  },

  placid: {
    label: 'Lake Placid', place: 'Mt Van Hoevenberg, USA', note: 'From the lodge up through autumn woods to the summit loop, round the lake, then a run of huge berms copied from the bobsled track.', real: true, cp: line('placid'),
    features: [
      f('ruts', 22, 26.2, 'ski-trail ruts'), f('rocks', 50, 55, 'loose rocks', { light: true }), f('rocks', 65, 71, 'rock garden'), f('roots', 84, 91, 'forest roots'),
      f('ruts', 98, 104, 'ruts'), f('rocks', 117, 123, 'rock garden'), f('roots', 131, 137, 'summit roots'), drop(145, 147.1, 1.6, 'drop'),
      f('roots', 152.8, 159, 'loamy roots'), f('rocks', 180, 185, 'lakeside rocks'), f('berms', 189, 222, 'bobsled run', { bob: true }), drop(227, 229.1, 1.8, 'big drop'),
      f('roots', 235, 240, 'roots'), jump(262, 1.2, 'hip jump', 3.4), f('rollers', 249, 257, 'dual slalom', { gates: true }), double(281, 1.1, 3.4),
      f('berms', 10, 13, 'berms', { quiet: true }), f('berms', 15, 17, 'berms', { quiet: true }), f('berms', 56, 58, 'berms', { quiet: true }), f('berms', 93, 97, 'berms', { quiet: true }),
      f('berms', 274, 278, 'berms', { quiet: true }), f('berms', 290, 294, 'berms', { quiet: true }), f('berms', 294, 300, 'berms', { quiet: true }),
      rubble(244.3, 246.9, 2.8), thin(138.4, 140.9),
    ],
    wide: [[0, 313, 2.2], [78, 103, 1.35], [112, 160, 1.35], [226, 242, 1.35], [65, 71, 2], [117, 123, 2], [180, 185, 2], [144, 152, 2.3], [226, 234, 2.3], [261, 269, 2.3], [280, 288, 2.3], [26, 33.6, 2.7], [166, 173.6, 2.7], [304, 313, 3.2], [0, 5, 3]],
    forest: [[78, 103], [112, 160], [226, 242]], zones: [[27, 32.6], [167, 172.6]],
    lake: { x: 22, z: 170, r: 7.6, y: 25.9 }, huts: [[10, -16, .2, 'lodge']], land: { rise: .9 },
    theme: { grass: ['#8fa455', '#a5b25a', '#c2b05f', '#789350'], forest: '#8a7a42', dirt: '#a9764e', dirt2: '#8e6241', leaves: ['#d9502f', '#e8842f', '#efb23f', '#c23c30', '#e39038', '#b8a045'], trees: { max: 5000, base: .55, pine: .16, where: (x, z) => (z < 40 ? .35 : 1) }, far: { h: [60, 80], r: [150, 100], c: '#d6d3c0' } },
  },

  andorra: {
    label: 'Andorra', place: 'Pal Arinsal, Pyrenees', note: 'High, dry and open. Dusty ski pistes strewn with boulders, one long wooded loop at each end, and thin air that slows your recovery.', air: .82, real: true, cp: line('andorra'), over: [0],
    features: [
      f('rocks', 6, 12, 'dusty climb', { light: true }), f('roots', 44, 50, 'wooded roots'), drop(63, 65.1, 2, 'big drop'), f('roots', 78, 83, 'root-lined woods'),
      f('rocks', 91, 97, 'loose rocks', { light: true }), drop(105, 107.1, 1.5, 'drop'), f('ruts', 113, 118, 'ruts'), f('camber', 128, 134, 'off-camber', { tilt: 0.15 }),
      f('rocks', 142, 148, 'natural rock garden'), f('ruts', 168, 174, 'ruts'), f('roots', 192, 198, 'wooded roots'), f('edge', 199, 209, 'exposed ridge', { side: -1, depth: 9 }),
      f('rocks', 203, 208, 'ridge rocks', { light: true }), drop(221, 223.1, 1.6, 'drop'), jump(34, 1.1, 'piste jump', 3.4), f('roots', 240, 245, 'roots'),
      f('berms', 53, 58, 'berms', { quiet: true }), f('berms', 72, 77, 'berms', { quiet: true }), f('berms', 84, 89, 'berms', { quiet: true }), f('berms', 121, 126, 'berms', { quiet: true }),
      f('berms', 136, 138, 'berms', { quiet: true }), f('berms', 233, 235, 'berms', { quiet: true }), f('berms', 237, 239, 'berms', { quiet: true }), f('berms', 267, 271, 'berms', { quiet: true }),
      f('berms', 271, 274, 'berms', { quiet: true }),
      rubble(247.6, 250.2, 2.8), thin(68.2, 70.5),
    ],
    wide: [[0, 283, 2.2], [42, 84, 1.35], [187, 212, 1.35], [61, 68, 2], [142, 148, 2], [62, 70, 2.3], [104, 112, 2.3], [220, 228, 2.3], [33, 41, 2.3], [19, 26.6, 2.7], [180, 187.6, 2.7], [274, 283, 3.2], [0, 5, 3]],
    forest: [[42, 84], [187, 212]], zones: [[20, 25.6], [181, 186.6]],
    lift: [[36, -6], [150, -210]], huts: [[24, 8, .6, 'stone'], [-22, -8, .2, 'stone']], boulders: 420, land: { rise: 1.5 },
    theme: { grass: ['#b4a95c', '#c6b765', '#d2c076', '#a09c58'], forest: '#a39a56', dirt: '#dcb98c', dirt2: '#c9a072', stone: '#aaa49e', leaves: ['#a8a84c', '#c2ab4d', '#8fa04a'], trees: { max: 1500, base: .05, pine: .9 }, far: { h: [170, 190], r: [110, 90], c: '#f2efea' } },
  },

  lenzer: {
    label: 'Lenzerheide', place: 'Graubünden, Switzerland', note: 'Alpine meadows, then roots everywhere: a climb to a cliff drop, wet woods, a boardwalk and tight chutes home past the chalets.', real: true, cp: line('lenzer'), over: [1],
    features: [
      f('roots', 6, 10, 'roots'), f('roots', 24, 29, 'root climb'), f('ruts', 32, 37, 'ruts'), f('camber', 55, 61, 'off-camber roots', { tilt: 0.15 }),
      f('roots', 55, 61, 'off-camber roots'), drop(72, 74.1, 2.2, 'the cliff'), f('rocks', 84, 89, 'rock garden'), f('mud', 98, 103, 'mud'),
      f('roots', 106, 112, 'root climb'), drop(119, 121.1, 1.5, 'drop'), f('roots', 134, 140, 'root chute'), f('bridge', 142, 145, 'boardwalk'),
      f('ruts', 148, 153, 'ruts'), f('roots', 160, 166, 'roots'), f('rocks', 172, 178, 'rock garden'), f('mud', 186, 191, 'mud'),
      jump(237, 1.1, 'jump', 3.4), double(247, 1.1, 3.4), f('berms', 49, 52, 'berms', { quiet: true }), f('berms', 68, 71, 'berms', { quiet: true }),
      f('berms', 91, 95, 'berms', { quiet: true }), f('berms', 113, 115, 'berms', { quiet: true }), f('berms', 127, 133, 'berms', { quiet: true }), f('berms', 199, 203, 'berms', { quiet: true }),
      f('berms', 222, 228, 'berms', { quiet: true }), f('berms', 228, 231, 'berms', { quiet: true }),
      rubble(231.9, 234.5, 3), thin(168.2, 170.7),
    ],
    wide: [[0, 267, 2.2], [24, 38, 1.35], [50, 62, 1.35], [93, 118, 1.35], [134, 166, 1.35], [181, 197, 1.35], [84, 89, 2], [172, 178, 2], [71, 79, 2.3], [118, 126, 2.3], [236, 244, 2.3], [246, 254, 2.3], [141.6, 145.4, 1], [40, 47.6, 2.7], [214, 221.6, 2.7], [258, 267, 3.2], [0, 5, 3]],
    forest: [[24, 38], [50, 62], [93, 118], [134, 166], [181, 197]], zones: [[41, 46.6], [215, 220.6]],
    lift: [[34, 30], [190, -60]], huts: [[-20, -8, .3, 'chalet'], [-24, 14, -.2, 'chalet'], [30, 24, .5, 'chalet'], [-42, -4, .1, 'chalet']], cows: 34, land: { rise: 1.3 },
    theme: { grass: ['#6faa45', '#84bb4c', '#9cc659', '#5c9a40'], forest: '#4f8440', dirt: '#7d573a', dirt2: '#614229', leaves: ['#88a84c', '#a3b552', '#6d984b'], trees: { max: 3000, base: .16, pine: .92 }, far: { h: [150, 170], r: [100, 80], c: '#e9eeee' } },
  },

  valdisole: {
    label: 'Val di Sole', place: 'Daolasa, Italy', note: 'Start in the valley meadows by the river, then up into the dark forest wall: a long traverse, switchbacks, boulders and big drops, and bike-park jumps to finish.', real: true, cp: line('valdisole'), over: [0],
    features: [
      f('ruts', 30, 35, 'ruts'), f('roots', 52, 58, 'forest roots'), drop(38, 40.1, 1.5, 'drop'), f('rocks', 78, 84, 'boulder garden'),
      f('roots', 90, 95, 'roots'), f('steps', 119, 122, 'rock steps', { h: .38 }), f('roots', 127, 133, 'root chute'), f('rocks', 150, 156, 'boulder field'),
      f('ruts', 172, 178, 'ruts'), f('roots', 198, 206, 'long root climb'), f('rocks', 208, 214, 'loose rocks', { light: true }), f('ruts', 240, 246, 'ruts'),
      drop(263, 265.1, 1.6, 'drop'), f('mud', 271, 276, 'mud'), jump(291, 1.2, 'bike-park jump', 3.4), double(298, 1.2, 3.4),
      f('rollers', 308, 314, 'rollers'), jump(318, 1.1, 'jump', 3.4), f('berms', 8, 11, 'berms', { quiet: true }), f('berms', 20, 24, 'berms', { quiet: true }),
      f('berms', 24, 26, 'berms', { quiet: true }), f('berms', 85, 89, 'berms', { quiet: true }), f('berms', 101, 106, 'berms', { quiet: true }), f('berms', 123, 125, 'berms', { quiet: true }),
      f('berms', 135, 137, 'berms', { quiet: true }), f('berms', 162, 168, 'berms', { quiet: true }), f('berms', 179, 182, 'berms', { quiet: true }), f('berms', 277, 281, 'berms', { quiet: true }),
      f('berms', 282, 286, 'berms', { quiet: true }), f('berms', 286, 290, 'berms', { quiet: true }), f('berms', 325, 327, 'berms', { quiet: true }), f('berms', 329, 332, 'berms', { quiet: true }),
      rubble(232.7, 235.4, 2.8), thin(214.9, 217.4),
    ],
    wide: [[0, 339, 2.2], [46, 64, 1.35], [86, 98, 1.35], [124, 186, 1.35], [200, 262, 1.35], [78, 84, 2], [150, 156, 2], [37, 45, 2.3], [262, 270, 2.3], [290, 298, 2.3], [297, 305, 2.3], [317, 325, 2.3], [12, 19.6, 2.7], [219, 226.6, 2.7], [330, 339, 3.2], [0, 5, 3]],
    forest: [[46, 64], [86, 98], [124, 186], [200, 262]], zones: [[13, 18.6], [220, 225.6]],
    river: { z: -52, w: 9, y: -4 }, orchard: [[-150, -30, 34, 20], [-60, -30, 40, 16]], lift: [[112, -8], [150, 230]], huts: [[128, -16, .1, 'chalet'], [150, 2, -.3, 'chalet'], [172, -14, .2, 'chalet'], [18, -16, 0, 'chalet']], land: { rise: 2.2 },
    theme: { grass: ['#8dae4d', '#a6bd55', '#c0c45f', '#769e4b'], forest: '#4f7440', dirt: '#c0946a', dirt2: '#a77e58', stone: '#b3aba0', leaves: ['#9aad4c', '#c7ad48', '#7d9c49', '#d8a23f'], trees: { max: 5000, base: .7, pine: .82, where: (x, z) => (z < 44 || (x > 70 && x < 190 && z < 62) ? .035 : 1) }, far: { h: [170, 200], r: [130, 90], c: '#dfe6df' } },
  },
};
export const MODES = { xco: 'XCO', four: '4-cross', down: 'Downhill' }, kindOf = (id) => COURSES[id]?.kind || 'xco';
export const BANNER = { four: 'LOAM 4X', down: 'LOAM DH' }; // what the barriers and the podium say; cross-country is LOAM XCO
export const courseOf = (id) => COURSES[id] || COURSES.loam;
