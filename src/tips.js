// What to do about whatever is coming up. Only the practice course uses these. [X] is drawn as a keycap.
const brake = (o) => (o.brakes === 'two' ? '[S] and [X]' : '[↓]');
/** advice for each kind of obstacle; `o` is the menu options, so the keys always match the player's setup */
export const TIPS = {
  rocksLight: () => 'Loose rocks roll under the tyres. Keep pedalling smoothly and don’t steer sharply.',
  rocks: () =>
    'Rock garden: weave through the gaps. Stop pedalling before a hit: loose arms and legs soak it up. The pointed rocks cut tyres.',
  steepRocks: () =>
    'Steep rock garden: brake before it, not in it. Pick the gap at the top, look at the bottom, and let the bike roll.',
  chute: () =>
    'Steep chute: get your speed down before the edge. Halfway down there is hardly any grip left for the brakes, so stay straight and let it roll out.',
  narrow: () =>
    'Narrow: look where you want to go, not at the rocks beside you. Small, early taps on the steering keep you on it.',
  roots: () =>
    'Roots: cross them straight, off the brakes. In the wet they are as slippery as ice. [space] hops over them.',
  long: () =>
    'These roots run along the trail. Stay between them, or cross at a sharp angle: a shallow one takes your front wheel away.',
  ruts: () => 'Ruts grab your wheels. To get out, slow down and steer harder, or hop out with [space].',
  camber: () => 'The trail tilts sideways here. Steer gently uphill and stay off the brakes.',
  edge: () => 'Exposed ridge: a long way down on the right. Stay in the middle.',
  drop: () =>
    'Drop: the left side is a gentle ramp. For the sheer side keep your speed up, because rolling off slowly sends you over the bars.',
  ledges: (o) =>
    `Ledges on a climb: ${o.gears === 'auto' ? '' : 'take an easier gear with [Z] and '}keep pedalling, so that every step rolls under you.`,
  steps: (o) => `Rock steps: slow down a little with ${brake(o)} and roll down in a straight line.`,
  berms: () => 'Berms: ride up on the banked outside and they hold you through the turn.',
  brakeBumps: () => 'Braking bumps rattle the bike. Brake before them, not on them, or take the smoother side.',
  bumps: () => 'Lumpy ground. One side is always smoother, so pick your line.',
  mud: () => 'Mud slows you down, and puddles soak the brakes: they howl and bite less until you dry them by braking.',
  bridge: () => 'Boardwalk: narrow, with no rails. Line up early and steer very little.',
  flyover: () => 'The course crosses itself here. Keep pedalling up the ramp and stay in the middle.',
  rollers: () =>
    'Rollers: pump them. Press [↑] as you come over each crest and let go on the way up. In rhythm, every wave gives you speed.',
  jump: () =>
    'Jump: hold your speed and take off straight. [space] at the lip gives you more height, and holding [W] in the air is a whip: let go to land straight.',
  double: () => 'Double: there is a gap between the two mounds, so [shift] sprint at it to clear it.',
  start: () =>
    'Hold [↑] to pedal and steer with [←] [→]. [R] puts you back on the trail if you get lost, and [backspace] starts again.',
  gears: (o) =>
    o.gears === 'auto'
      ? 'A climb: the bike shifts for you. Watch the needle at the bottom, the middle is comfortable.'
      : 'A climb: press [Z] for easier gears before your legs slow down, then [A] for harder ones on the flat.',
  sprint: () => 'Hold [shift] to sprint. It drains stamina, which comes back when you coast or spin an easy gear.',
  feed: () => 'Feed zone: ride slowly past the table to grab a bottle or a snack. [D] drinks, [C] eats.',
  tech: () =>
    'This is also the tech zone, where a mechanic changes a wheel. Press [F] any time to get a flat and practise: let go of [↑] to fix it yourself, or run here.',
  brakes: (o) =>
    `Downhill: brake with ${brake(o)} before the turns, not in them.` +
    (o.brakes === 'two' ? ' Too much [S] tips you over the front.' : ''),
  finish: () => 'Last stretch: [shift] sprint for the line. Then try it again in the rain.',
};
/** What to do about legs that are emptying: the first of these that is true is the reason. `falling`: stamina is dropping right now. Returns the key of a line in SAVE, or '' */
export function tiring(r, falling) {
  if (r.finished || !['ride', 'run'].includes(r.state)) return '';
  const low = r.stamina < 30,
    capped = r.energy < 55 && r.stamina > r.energy - 6; // stamina is as full as the reserve lets it be
  if (!r.light && r.water < 25 && r.stamina < 60) return r.bottles?.some((b) => b > 0) ? 'drink' : 'dry';
  if (!r.light && capped) return r.snacks > 0 ? 'eat' : 'hungry';
  if (!(low || (falling && r.stamina < 50))) return '';
  if (r.sprinting) return r.light ? 'burst' : 'sprint';
  if (r.pedalling && r.cadence > 100) return 'spin';
  if (r.pedalling && r.cadence < 68) return 'grind';
  return low && r.pedalling ? 'coast' : '';
}
const auto = (o) => o.gears === 'auto';
export const SAVE = {
  sprint: () =>
    'Stamina is draining fast: let go of [shift]. Sprint in short bursts, then give your legs a few seconds.',
  burst: () => 'Stamina is draining fast: sprint only out of slow turns, then let the hill and pumping carry you.',
  spin: (o) =>
    auto(o)
      ? 'Your legs are spinning too fast: let go of [↑] and roll until the bike shifts up.'
      : 'Your legs are spinning too fast: press [A] for a harder gear.',
  grind: (o) =>
    auto(o)
      ? 'This gear is too heavy to recover in: ease off before the climb, and keep some speed.'
      : 'This gear is too heavy to recover in: press [Z] for an easier one.',
  coast: () => 'Low on stamina: stop pedalling for a few seconds. Coasting brings it back almost twice as fast.',
  drink: () => 'You are too dry to recover: press [D] to drink, and your stamina comes back faster.',
  dry: () => 'You are too dry to recover and your bottles are empty: grab one in the feed zone.',
  eat: () => 'Stamina can’t rise above your energy, the gold bar. Press [C] to eat and raise it.',
  hungry: () =>
    'Energy is low, so stamina can’t fill up. Pick up a snack in the feed zone, and ride behind others to save it.',
};
const kind = (f) => (f.type === 'rocks' && f.light ? 'rocksLight' : f.steep ? 'steepRocks' : f.type);
/** every tip on a course as { s0, s1, key }, in riding order */
export function tipsOn(track) {
  const L = track.course.tips || [],
    own = track.callouts.filter((c) => c.label === 'long roots');
  return [
    ...L.map(([a, b, key]) => ({ s0: track.sAt(a), s1: track.sAt(b), key })),
    ...track.features.map((f) => ({
      s0: f.s0,
      s1: f.s1 + (['drop', 'jump', 'double'].includes(f.type) ? 3 : 0),
      key: kind(f),
    })),
    ...own.map((c) => ({ s0: c.s, s1: c.s + 13, key: 'long' })),
    ...track.chop
      .filter((c) => !L.some(([a, b]) => track.sAt(b) > c.s0 && track.sAt(a) < c.s1))
      .map((c) => ({ s0: c.s0, s1: c.s1, key: c.brake ? 'brakeBumps' : 'bumps' })),
    ...track.flyovers.map((f) => ({ s0: f.s0, s1: f.over, key: 'flyover' })),
  ].sort((a, b) => a.s0 - b.s0);
}
const AHEAD = 45; // metres of warning: about six seconds
export const HOLD = 3.5; // seconds a tip stays up at least, so there is time to read it
/** the tip for a rider at s: the obstacle under the wheels, else the next one within reach. A long obstacle gives way once it has had its turn, so nothing is announced too late. */
export function tipAt(list, s) {
  let on = null;
  for (const t of list) {
    if (t.s1 < s) continue;
    if (t.s0 - s > AHEAD) break;
    if (t.s0 <= s) {
      on = t;
      continue;
    }
    return on && (s - on.s0 < 10 || t.s0 - s > 37) ? on : t;
  }
  return on;
}
