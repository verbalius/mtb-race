// The start official: a woman's voice from the browser itself, so nothing has to be downloaded.
const WOMEN =
  /samantha|ava|allison|zoe|susan|karen|moira|tessa|serena|kate|fiona|victoria|zira|jenny|aria|sonia|libby|michelle|hazel|google (us|uk) english( female)?$|female/i;
const MEN = /\b(male|daniel|alex|fred|david|mark|guy|ryan|george|tom|aaron|arthur|gordon|rishi)\b/i;
/** the best English voice for the job, or null */
export function pick(voices) {
  const en = voices.filter((v) => /^en/i.test(v.lang)),
    worth = (v) =>
      (WOMEN.test(v.name) ? 4 : 0) -
      (MEN.test(v.name) ? 8 : 0) +
      (v.localService ? 1 : 0) + // no wait for a server between the numbers
      (/premium|enhanced|natural/i.test(v.name) ? 1 : 0) +
      (/US|GB/i.test(v.lang) ? 0.5 : 0);
  return en.sort((a, b) => worth(b) - worth(a))[0] || null;
}
/** what is said at each number of the countdown */
export const line = (n) =>
  n === 10 ? 'ten seconds' : n >= 1 && n <= 5 ? ['one', 'two', 'three', 'four', 'five'][n - 1] : '';
export class Caller {
  constructor(synth = globalThis.speechSynthesis) {
    this.synth = synth;
    synth?.getVoices?.(); // browsers fetch the list only once asked
  }
  /** what a rider calls out on the trail, in their own kind of voice */
  shout(text, volume, woman) {
    const all = (this.synth?.getVoices() || []).filter((v) => /^en/i.test(v.lang)),
      v = woman ? pick(all) : all.find((q) => MEN.test(q.name)) || pick(all);
    if (!v || volume <= 0) return !!v;
    const u = new SpeechSynthesisUtterance(text);
    Object.assign(u, { voice: v, lang: v.lang, volume: Math.min(1, volume), rate: 1.25, pitch: woman ? 1.25 : 1.1 });
    this.synth.cancel();
    this.synth.speak(u);
    return true;
  }
  /** Says it at this volume. False if this browser has no voice, so that a beep can take over */
  say(text, volume) {
    const v = this.synth && text ? pick(this.synth.getVoices()) : null;
    if (!v) return false;
    this.synth.cancel(); // never late: the next number matters more than the end of the last one
    if (volume <= 0) return true;
    const u = new SpeechSynthesisUtterance(text);
    u.voice = v;
    u.lang = v.lang;
    u.volume = Math.min(1, volume);
    u.rate = 1.1;
    u.pitch = 1.05;
    this.synth.speak(u);
    return true;
  }
  hush() {
    this.synth?.cancel();
  }
}
