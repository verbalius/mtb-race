import { LINES } from './lines.js';
// Course data only. The five venue courses follow the real race lines (lines.js) at half size, with real gradients.
// Which obstacle sits where is partly from the organisers' section names and partly made up.
//   cp: control points [x, z, altitude] of a closed loop. Every other position is an index into that list (4.5 = halfway from 4 to 5).
//   air: how quickly stamina comes back (thin air at altitude). Theme colours override the defaults in world.js.
const f = (type, a, b, label, o = {}) => ({ type, a, b, label, ...o });
const drop = (a, b, h, label = 'drop') => f('drop', a, b, label + ': left is safer', { h, safe: 1 });
const line = (id) => LINES[id].split(' ').map((p) => p.split(',').map(Number)); // one point every 5 m, so position 10 is 50 m in
const jump = (a, h = 1.1, label = 'jump', len = .55) => f('jump', a, a + len, label, { up: 6.5, top: 3.5, down: 7, h });
const double = (a, h = 1.1, len = .55) => f('double', a, a + len, 'double', { up: 6.5, top: 5.5, down: 7, h });

export const COURSES = {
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
      f('roots', 19.1, 20.2, 'root chute'), f('berms', 20.5, 24, 'berms'), drop(22.3, 22.62, 1.5), f('rocks', 24.2, 25.1, 'boulder field'),
      f('jump', 25.45, 26, 'jump', { up: 5, top: 3.5, down: 7, h: 1.05 }), f('mud', 26.25, 27.2, 'mud'), f('ruts', 29.8, 30.7, 'ruts'), f('camber', 30.95, 31.9, 'off-camber roots', { tilt: -.2 }),
      f('roots', 31.05, 31.8, 'off-camber roots'), f('jump', 32.4, 33, 'jump', { up: 5, top: 4, down: 7, h: 1.2 }), f('double', 33.35, 34, 'double', { up: 5, top: 5, down: 7, h: 1.15 }),
      drop(34.5, 34.85, 1.8, 'big drop'), f('berms', 35.2, 38.3, 'berms'), f('bridge', 38.85, 39.4, 'boardwalk'), f('mud', 39.6, 40.4, 'mud'),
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
    ],
    wide: [[0, 339, 2.2], [46, 64, 1.35], [86, 98, 1.35], [124, 186, 1.35], [200, 262, 1.35], [78, 84, 2], [150, 156, 2], [37, 45, 2.3], [262, 270, 2.3], [290, 298, 2.3], [297, 305, 2.3], [317, 325, 2.3], [12, 19.6, 2.7], [219, 226.6, 2.7], [330, 339, 3.2], [0, 5, 3]],
    forest: [[46, 64], [86, 98], [124, 186], [200, 262]], zones: [[13, 18.6], [220, 225.6]],
    river: { z: -52, w: 9, y: -4 }, orchard: [[-150, -30, 34, 20], [-60, -30, 40, 16]], lift: [[112, -8], [150, 230]], huts: [[128, -16, .1, 'chalet'], [150, 2, -.3, 'chalet'], [172, -14, .2, 'chalet'], [18, -16, 0, 'chalet']], land: { rise: 2.2 },
    theme: { grass: ['#8dae4d', '#a6bd55', '#c0c45f', '#769e4b'], forest: '#4f7440', dirt: '#c0946a', dirt2: '#a77e58', stone: '#b3aba0', leaves: ['#9aad4c', '#c7ad48', '#7d9c49', '#d8a23f'], trees: { max: 5000, base: .7, pine: .82, where: (x, z) => (z < 44 || (x > 70 && x < 190 && z < 62) ? .035 : 1) }, far: { h: [170, 200], r: [130, 90], c: '#dfe6df' } },
  },
};
export const courseOf = (id) => COURSES[id] || COURSES.loam;
