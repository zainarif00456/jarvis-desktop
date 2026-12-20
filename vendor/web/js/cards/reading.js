// The reading clock of one card: an untouched card closes after `ttl` seconds, never while it is
// held. Pure (timers are passed in) so it is tested without a page.
//   hover / press / focus: the owner is on it. voice: Jarvis is still speaking about it (the server
//   holds it for the whole turn, or when he asks for a hold); it lets go by itself after
//   VOICE_SAFETY_MS without a word from the server (every spoken sentence and every action refreshes it), so a lost release never leaves a card open forever.
// Every action on the card (`touch`) and every release start the full reading time again.
export const VOICE_SAFETY_MS = 45000;

export class ReadingClock {
  constructor({ ttl = 0, onExpire, blocked = () => false, timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) } }) {
    this.ttl = Math.max(0, Number(ttl) || 0);
    this.onExpire = onExpire; this.blocked = blocked; this.t = timers;
    this.held = new Set(); this.timer = 0; this.safety = 0; this.dead = false;
  }

  get running() { return !!this.timer; }

  hold(why) {
    this.held.add(why); this.t.clear(this.timer); this.timer = 0;
    if (why === 'voice') { this.t.clear(this.safety); this.safety = this.t.set(() => this.free('voice'), VOICE_SAFETY_MS); }
  }

  free(why) {
    if (why === 'voice') { this.t.clear(this.safety); this.safety = 0; }
    if (this.held.delete(why)) this.rearm();
  }

  /** Jarvis acted on the card: the reading time starts again, and a voice hold is kept alive. */
  touch() {
    if (this.held.has('voice')) this.hold('voice');
    this.rearm();
  }

  rearm() {
    this.t.clear(this.timer); this.timer = 0;
    if (!this.ttl || this.dead || this.held.size || this.blocked()) return;
    this.timer = this.t.set(() => { this.timer = 0; this.expire(); }, this.ttl * 1000);
  }

  expire() {
    if (this.dead) return;
    if (this.held.size || this.blocked()) return this.rearm();   // still held, placed by hand, put away: not now
    this.onExpire();
  }

  stop() { this.dead = true; this.t.clear(this.timer); this.t.clear(this.safety); this.timer = this.safety = 0; }
}
