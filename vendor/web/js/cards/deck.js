// The cards on this page: open one (server's `card_open`), run an operation on one (`card_op`),
// and keep them all clear of each other. Several cards can be open at once, in any size; a new card
// goes to a free place beside what is already there (placement.js), and when something else opens
// later and lands on a card, the card steps aside, unless the owner placed it by hand (pinned: the
// workspace leaves it, and so do we).

import { windows, isCompact } from '../holowin.js';
import { coreZone } from '../workspace/dock.js';
import { Card } from './card.js';
import { guard } from './spec.js';
import { findSpot, sizeFor, overlaps, touchesCircle, resizeAround } from './placement.js';

export const MAX_OPEN = 12;
const SETTLE_ON = new Set(['open', 'close', 'min', 'restore', 'full', 'moved']);
const SETTLE_DELAY_MS = 260;

export class CardDeck {
  /** workspace: js/workspace/workspace.js (area, pins); send(payload); toast(text); showStage() */
  constructor({ workspace, send, toast, showStage }) {
    this.workspace = workspace; this.send = send; this.toast = toast; this.showStage = showStage;
    this.cards = new Map(); this.timer = 0;
    windows.onChange((win, what) => { if (SETTLE_ON.has(what)) this.later(); });
    window.addEventListener('resize', () => this.later());
  }

  area() {
    return this.workspace?.area?.() || { x: 84, y: 64, w: window.innerWidth - 108, h: window.innerHeight - 168 };
  }

  core() { return coreZone(window.innerWidth, window.innerHeight); }

  /** The boxes of every other portal on the stage (they are obstacles for a card). */
  others(except = null) {
    return windows.all()
      .filter((w) => w !== except?.win && !w.minimised && !w.full && w.movable !== false && !w.closed && !w.el.classList.contains('sheet'))
      .map((w) => w.geo());
  }

  get(id) {
    const card = this.cards.get(id);
    if (!card) throw new Error(`no card called ${id} is open`);
    return card;
  }

  /** card_open: draw a new card (or replace the one with this id). Throws a plain Error when it cannot. */
  open({ id, spec, step = null, auto = false, ttl = 0, hold = false, zone = '' }) {
    if (!id) throw new Error('a card needs an id');
    if (this.cards.has(id)) return this.get(id).update({ spec, keep_step: false });
    const { spec: clean, notes } = guard(spec);
    if (this.cards.size >= MAX_OPEN) throw new Error('too many cards are open on this screen');
    this.showStage?.();
    const at = isCompact() ? null : findSpot(sizeFor(clean.size), this.area(), this.others(), this.core(), zone || clean.zone);
    const card = new Card({ id, spec: clean, step, auto, ttl, hold }, {
      send: this.send, toast: this.toast, at,
      fit: (c, size) => this.fit(c, size),
      pinned: (c) => !!this.workspace?.pins?.has(c.id),
      onAuto: (c) => this.send({ type: 'card_closed', card: c.id, reason: 'auto' }),   // tell the server: its screen state stays true
      onClose: (c) => { this.cards.delete(c.id); },
    });
    this.cards.set(id, card);
    return `${clean.title} opened${notes.length ? ` (${notes.join('; ')})` : ''}`;
  }

  /** card_op: one operation on one card. */
  async op(id, args) {
    const card = this.get(id);
    const { op, ...rest } = args || {};
    if (card.win.minimised && op !== 'update') card.win.restore();
    return card.apply(op, rest);
  }

  /** Where a card goes when it changes size: around its middle if that is free, else the nearest free place. */
  fit(card, size) {
    const area = this.area(); const here = card.win.geo();
    const grown = resizeAround(here, size, area);
    const others = this.others(card); const core = this.core();
    if (isCompact() || (!others.some((o) => overlaps(grown, o, 0)) && !touchesCircle(grown, core))) return grown;
    const spot = findSpot(size, area, others, core, card.zone);
    return spot.overlap ? grown : { x: spot.x, y: spot.y, w: spot.w, h: spot.h };
  }

  /** The pins were let go (an arrangement): every card's reading time starts again. */
  rearmAll() { for (const c of this.cards.values()) c.rearm(); }

  later() { clearTimeout(this.timer); this.timer = setTimeout(() => this.settle(), SETTLE_DELAY_MS); }

  /** Cards that something else now covers step aside (never a pinned one, never a card full screen). */
  settle() {
    if (isCompact() || !this.cards.size) return;
    const pins = this.workspace?.pins || new Set(); const area = this.area(); const core = this.core();
    for (const card of this.cards.values()) {
      const w = card.win;
      if (w.closed || w.full || w.minimised || pins.has(w.id)) continue;
      const rect = w.geo(); const others = this.others(card);
      if (!others.some((o) => overlaps(rect, o, 0)) && !touchesCircle(rect, core)) continue;
      const spot = findSpot({ w: rect.w, h: rect.h }, area, others, core, card.zone);
      if (!spot.overlap) w.moveTo({ x: spot.x, y: spot.y, w: spot.w, h: spot.h }, { persist: false });
    }
  }
}
