// The downhill start: ten seconds on the clock, the rider may leave from five on, and their own time begins when the front wheel pushes the wand aside.
export const START = { from: 10, open: 5, wand: -1.05, wheel: 0.6 };
/** where a bike has to get to (its middle, metres along the course) for the clock to run */
export const LINE = START.wand - START.wheel;
export class StartGate {
  constructor(from = START.from) {
    this.left = from;
    this.shown = 0;
    this.away = false;
    this.late = false; // the countdown ran out with the rider still standing there
  }
  /** riders may push off */
  get open() {
    return this.left <= START.open;
  }
  /** One step on. Says what happened: a number to show, 'go' (the countdown is over), 'away' (across the line: the clock runs), or null. */
  step(dt, dist) {
    if (this.away) return null;
    if (this.open && dist >= LINE) {
      this.away = true;
      return 'away';
    }
    if (this.late) return null;
    this.left -= dt;
    const n = Math.ceil(this.left);
    if (n <= 0) {
      this.late = true;
      return 'go';
    }
    if (n === this.shown) return null;
    return (this.shown = n);
  }
}
