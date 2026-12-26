// Learning by doing. The practice lap teaches the controls one at a time, each until it has been used; the first race of every kind starts with the few things that are new in it.
/** the bars have been turned this way and that way */
const both = (r, m) => {
  if (r.steer > 0.3) m.l = true;
  if (r.steer < -0.3) m.r = true;
  return m.l && m.r;
};
const forA = (m, dt, on, s) => (m.t = on ? (m.t || 0) + dt : 0) > s;
const brake = (o) => (o.brakes === 'two' ? '[S] (front) and [X] (rear)' : '[↓]');
/**
 * `say`: what to do, with the player's own keys; `done(r, m, dt, did)`: has it been done (`m` is scratch paper for this lesson, `did` the keys pressed since it began);
 * `give`: seconds after which it moves on anyway; without `done` that is simply how long it stays; `only`: whether it applies to these menu options.
 */
export const LESSONS = [
  { key: 'pedal', say: () => 'Hold [↑] to pedal.', done: (r) => r.v > 4 },
  { key: 'steer', say: () => '[←] and [→] steer. Try both, gently.', done: both, give: 20 },
  {
    key: 'brake',
    say: (o) => `Hold ${brake(o)} to brake, and let go of [↑] first. Always brake before a turn, not in it.`,
    done: (r, m, dt) => forA(m, dt, r.braking, 0.5),
    give: 20,
  },
  {
    key: 'gears',
    only: (o) => o.gears !== 'auto',
    say: () => 'Change gear: [A] is harder, for speed. [Z] is easier, for climbs. Try both.',
    done: (r, m, dt, did) => did.has('harder') && did.has('easier'),
    give: 25,
  },
  {
    key: 'autogears',
    only: (o) => o.gears === 'auto',
    say: () => 'The bike changes gear by itself. Keep the needle at the bottom in the green.',
    give: 6,
  },
  {
    key: 'sprint',
    say: () => 'Hold [shift] while pedalling to sprint. Watch the white stamina bar go down.',
    done: (r, m, dt) => forA(m, dt, r.sprinting, 1),
    give: 20,
  },
  {
    key: 'recover',
    say: () => 'Now let go of everything and roll: coasting brings stamina back fastest.',
    done: (r, m, dt) => forA(m, dt, !r.pedalling && !r.braking, 1.6),
    give: 15,
  },
  {
    key: 'hop',
    say: () => 'Press [space] to jump over roots and small rocks.',
    done: (r, m, dt, did) => did.has('hop'),
    give: 20,
  },
  {
    key: 'feed',
    only: (o) => o.feed !== 'auto',
    say: () => 'Press [D] to drink. Long races also need food: that is [C]. Food refills the gold energy bar.',
    done: (r) => r.action === 'drink' || r.action === 'eat',
    give: 20,
  },
  {
    key: 'autofeed',
    only: (o) => o.feed === 'auto',
    say: () => 'You eat and drink by yourself. In long races, ride slowly past the feed table to take more.',
    give: 7,
  },
  {
    key: 'camera',
    say: () => 'Press [V] to change the camera. Find the one you like best.',
    done: (r, m, dt, did) => did.has('camera'),
    give: 20,
  },
  {
    key: 'balance',
    say: () =>
      'The bar in the middle is your balance. When it turns red, stop steering and braking, and roll straight.',
    give: 8,
  },
  {
    key: 'reset',
    say: () => 'Stuck or lost? [R] puts you back on the trail. Those are all the keys: next, a tip for every obstacle.',
    give: 7,
  },
];
/** well clear of the start gate */
const away = (r) => r.dist > 12;
/** what is new in the first race of each kind */
export const INTRO = {
  xco: [
    {
      key: 'pace',
      say: () =>
        'Cross-country is long: save your legs. Ride behind others, sprint in short bursts, coast when you can.',
      give: 8,
    },
    {
      key: 'food',
      say: (o) =>
        o.feed === 'auto'
          ? 'You eat and drink by yourself. The feed zone has more: ride slowly past the table.'
          : '[D] drinks and [C] eats. The feed zone has more: ride slowly past the table.',
      give: 8,
    },
    {
      key: 'flat',
      say: () => 'Pointed rocks cut tyres. With a flat, stop to fix it yourself, or run to the tech zone.',
      give: 8,
    },
  ],
  enduro: [
    {
      key: 'stages',
      say: () =>
        'Enduro: you climb first, and only the stages count. The clock at the top says when to be there: every second late is added to your time.',
      give: 8,
    },
    {
      key: 'rider',
      say: () =>
        'You may cut a corner here if you can ride it. Fly, and you may catch someone in trouble: you shout “rider!”, they move over.',
      give: 8,
    },
    {
      key: 'ledges',
      say: (o) =>
        `Climbs are steep and rough.${o.gears === 'auto' ? '' : ' Take an easy gear with [Z],'} Keep pedalling over the ledges${o.feed === 'auto' ? '.' : ', and eat [C] and drink [D] on the way up.'}`,
      give: 8,
    },
  ],
  four: [
    {
      key: 'gate',
      past: away,
      say: () => '4-cross: four riders, one short run. Pedal the moment the gate drops: the start decides a lot.',
      give: 7,
    },
    {
      key: 'pump',
      say: () => 'On the waves, press [↑] over each crest and let go on the way up. It gives you speed for free.',
      give: 7,
    },
    {
      key: 'whip',
      say: () => 'In the air, hold [W] for a whip and let go before you land. The crowd loves it.',
      give: 7,
    },
  ],
  down: [
    {
      key: 'gate',
      past: away,
      say: () =>
        'The start gate counts down from ten. From five on you may go: hold [↑]. Your time starts when you cross the line.',
      give: 9,
    },
    {
      key: 'clock',
      say: () =>
        'Downhill: you race the clock. Stay between the green poles: if you leave the course, you rejoin where you left it.',
      give: 8,
    },
    {
      key: 'power',
      say: (o) =>
        `Hold [↑] to sprint out of slow turns, then let the hill do the work. Brake with ${brake(o)} before the turns.`,
      give: 8,
    },
    {
      key: 'danger',
      say: () => 'A red “!” warns of a steep chute or a drop. Slow down before it, then roll straight, off the brakes.',
      give: 8,
    },
    { key: 'hot', say: () => 'Brake hard and short. Brakes held on too long overheat and stop working well.', give: 7 },
  ],
};
export class Tutor {
  constructor(list, o) {
    this.list = list.filter((l) => !l.only || l.only(o));
    this.i = 0;
    this.shown = false;
    this._next(0);
  }
  _next(i) {
    this.i = i;
    this.t = this.well = 0;
    this.m = {};
    this.keys = new Set();
  }
  get lesson() {
    return this.list[this.i] || null;
  }
  get over() {
    return !this.lesson;
  }
  /** a key was pressed */
  did(action) {
    if (this.shown) this.keys.add(action);
  }
  /** Advice whose moment is over is dropped (`past`). Otherwise only what is on the screen counts: a lesson hidden behind a tip about an obstacle waits. */
  step(dt, r) {
    let l = this.lesson;
    if (l?.past?.(r)) {
      this._next(this.i + 1);
      l = this.lesson;
    }
    if (!l || !this.shown) return;
    if (this.well > 0) {
      if ((this.well -= dt) <= 0) this._next(this.i + 1);
      return;
    }
    if (r.state !== 'ride') return;
    this.t += dt;
    if (l.done?.(r, this.m, dt, this.keys)) this.well = 1.2;
    else if (this.t > (l.give ?? Infinity)) this._next(this.i + 1);
  }
  say(o) {
    return this.lesson ? this.lesson.say(o) : '';
  }
  /** "2 of 11", or that it worked */
  get mark() {
    return this.well > 0 ? '✓ well done' : `${this.i + 1} of ${this.list.length}`;
  }
}
