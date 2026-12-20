// One card: a hologram portal (HoloWindow, kind 'card') holding blocks drawn by the one generic
// renderer (blocks/index.js). It does what the server asks (`apply(op, args)`: size, zoom, step,
// click, reveal, expand, play, focus, update) and what the owner does by hand (the same functions),
// and reports exactly what it holds (`summary()` -> screen_state), so Jarvis can resolve "the error",
// "the Open button" or "step 2" against what is really there.

import { el } from '../util.js';
import { HoloWindow, windows } from '../holowin.js';
import { guard } from './spec.js';
import { sizeFor, MIN_SCALE, MAX_SCALE } from './placement.js';
import { buttonOp } from './actions.js';
import { ReadingClock } from './reading.js';
import { renderBlock, handles } from './blocks/index.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const MAX_PARTS = 150;
const SIZE_NAMES = ['small', 'medium', 'large', 'wide', 'tall'];

export class Card {
  /** deps: { send(payload), toast(text), fit(card, size) -> rect, at: rect, onClose(card) } */
  constructor({ id, spec, step = null, auto = false, ttl = 0, hold = false }, deps) {
    this.id = id; this.deps = deps; this.auto = auto;
    this.autoClosed = false;
    this.clock = new ReadingClock({
      ttl, onExpire: () => this.expire(),
      blocked: () => !!(this.win?.closed || this.win?.minimised || this.win?.full || this.deps.pinned?.(this)),
    });
    this.ttl = this.clock.ttl;
    this.zone = spec.zone || 'auto';
    this.size = spec.size; this.scaleBy = 1; this.step = null; this.zoomed = ''; this.zoomLevel = 1; this.zoomOwner = null;
    this.ctx = { changed: () => this.changed(), act: (b, how) => this.act(b, how) };
    const px = sizeFor(spec.size);
    this.win = new HoloWindow({
      id, kind: 'card', title: spec.title, width: px.w, height: px.h, minW: 240, minH: 160, at: deps.at,
      className: `card ac-${spec.accent} kd-${spec.kind}`, item: { type: 'card', id, name: spec.title, kind: spec.kind },
      tags: auto ? [el('span', { class: 'cd-tag', text: 'AUTO' })] : [],
      onClose: () => { this.clock.stop(); this.destroyBlocks(); deps.onClose?.(this); },
    });
    this.win.extra = () => ({ card: this.summary() });
    this.root = el('div', { class: 'cd' });
    this.win.body.append(this.root);
    this.build(spec);
    if (step !== null && step !== undefined) this.setStep(step, { scroll: false });
    this.watch();
    if (hold) this.clock.hold('voice');   // Jarvis is still speaking about it: the countdown waits for him
    this.rearm();
  }

  // ---- reading time: an untouched card closes itself ------------------------------------------
  // The server sends `ttl` seconds (0 = never). The timer stands still while the owner hovers,
  // clicks or has focus in the card, and starts again (in full) when they leave or after Jarvis has
  // acted on it by voice. A card the owner placed by hand (pinned) never closes by itself.
  watch() {
    const el = this.win.el, c = this.clock;
    el.addEventListener('pointerenter', () => c.hold('hover'));
    el.addEventListener('pointerleave', () => c.free('hover'));
    el.addEventListener('pointerdown', () => c.hold('press'));
    for (const ev of ['pointerup', 'pointercancel']) el.addEventListener(ev, () => c.free('press'));
    el.addEventListener('focusin', () => c.hold('focus'));
    el.addEventListener('focusout', () => c.free('focus'));
  }

  /** Start the full reading time again (nothing happens while the card is held, pinned or untimed). */
  rearm() { this.clock.rearm(); }

  expire() {
    if (this.win.closed) return;
    this.autoClosed = true;
    this.deps.onAuto?.(this);
    this.win.close();
  }

  // ---- building ---------------------------------------------------------------------------
  build(spec) {
    this.spec = spec;
    this.blocks = spec.blocks.map((b) => renderBlock(b, this.ctx));
    const body = el('div', { class: 'cd-scroll' }, ...this.blocks.map((h) => el('div', { class: 'cd-blk', dataset: { block: h.id } }, h.el)));
    this.pips = spec.steps.map((s, i) => el('button', { type: 'button', class: 'cd-pip', title: s.label, 'aria-label': `Step ${i + 1}: ${s.label}`, onclick: () => this.setStep(i), text: String(i + 1) }));
    const head = el('div', { class: 'cd-head' }, spec.subtitle ? el('p', { class: 'cd-sub', text: spec.subtitle }) : null,
      this.pips.length ? el('div', { class: 'cd-steps', role: 'group', 'aria-label': 'Steps' }, ...this.pips, this.stepLabel = el('span', { class: 'cd-steplabel' })) : null);
    this.root.replaceChildren(...(head.childNodes.length ? [head] : []), body);
    this.scroller = body;
  }

  destroyBlocks() { for (const h of handles(this.blocks || [])) { try { h.destroy?.(); } catch (err) { console.error(err); } } }

  all() { return [...handles(this.blocks)]; }
  byId(id) { return this.all().find((h) => h.id === id) || null; }
  ownerOf(part) { return this.all().find((h) => h.id === part || h.parts?.().some((p) => p.id === part)) || null; }
  changed() { windows.changed(this.win, 'card'); }

  // ---- what the server (and the owner) can do ---------------------------------------------
  /** Returns a short sentence on success; throws a plain Error when it cannot (sent back as the refusal). */
  async apply(op, a = {}) {
    if (op === 'hold') {   // Jarvis is speaking about it (on) / has finished (off: the reading time starts)
      if (a.on === false) this.clock.free('voice'); else this.clock.hold('voice');
      return a.on === false ? 'released' : 'held while he speaks';
    }
    this.clock.touch();   // Jarvis acted on it by voice: the reading time starts again
    switch (op) {
      case 'scale': return this.rescale(a);
      case 'zoom': return this.zoom(a);
      case 'step': return this.stepBy(a);
      case 'click': return this.click(a.button);
      case 'reveal': return this.reveal(a);
      case 'expand': return this.expand(a);
      case 'play': return this.play(a);
      case 'focus': case 'scroll': return this.focus(a);
      case 'light': return this.light(a);
      case 'update': return this.update(a);
      default: throw new Error(`a card cannot do ${op}`);
    }
  }

  rescale(a) {
    if (this.win.full) this.win.exitFull();
    const before = this.scaleBy; const sizeBefore = this.size;
    if (a.size) {
      if (!SIZE_NAMES.includes(a.size)) throw new Error(`sizes are ${SIZE_NAMES.join(', ')}`);
      this.size = a.size; this.scaleBy = 1;
    } else {
      const by = Number(a.by) || 1; const next = clamp(this.scaleBy * by, MIN_SCALE, MAX_SCALE);
      if (Math.abs(next - this.scaleBy) < 0.001) throw new Error(by > 1 ? 'it is already as big as a card goes' : 'it is already as small as a card goes');
      this.scaleBy = next;
    }
    const rect = this.deps.fit(this, sizeFor(this.size, this.scaleBy));
    this.win.moveTo(rect, { persist: false });
    this.changed();
    return before === this.scaleBy && sizeBefore === this.size ? `already ${this.size}` : `${this.size} x${this.scaleBy.toFixed(2)}`;
  }

  async zoom(a) {
    const level = a.level ?? 'in';
    if (a.part && !this.ownerOf(a.part)) { const hit = this.locate(a.block, a.part); if (hit) a = { ...a, part: hit.id, block: hit.owner.id }; }
    let owner = a.part ? this.ownerOf(a.part) : a.block ? this.byId(a.block) : null;
    if (!owner && level === 'reset') owner = this.zoomOwner;
    if (!owner) owner = this.zoomOwner || this.all().find((h) => h.zoom);
    if (!owner?.zoom) throw new Error('there is nothing in this card to zoom');
    if (level === 'reset' && this.zoomOwner && this.zoomOwner !== owner) await this.zoomOwner.zoom({ level: 'reset' });
    const part = a.part && a.part !== owner.id ? a.part : null;
    const res = await owner.zoom({ part, level, region: a.region || null });
    this.zoomOwner = res.z > 1.001 || res.label ? owner : null;
    this.zoomed = level === 'reset' ? '' : (res.label || '').slice(0, 80);
    this.zoomLevel = level === 'reset' ? 1 : Math.max(1, Math.min(8, res.z || 1));
    this.changed();
    return level === 'reset' ? 'zoom reset' : this.zoomed ? `zoomed into ${this.zoomed}` : `zoom ${this.zoomLevel.toFixed(1)}x`;
  }

  stepBy(a) {
    const n = this.spec.steps.length;
    if (!n) throw new Error('this card has no steps');
    if (a.to !== undefined && a.to !== null) return this.setStep(clamp(Number(a.to) | 0, 0, n - 1));
    const next = (this.step ?? -1) + (Number(a.by) || 1);
    if (next >= n) throw new Error('it is already at the last step');
    if (next < 0) throw new Error('it is already at the first step');
    return this.setStep(next);
  }

  setStep(i, { scroll = true } = {}) {
    const steps = this.spec.steps; const st = steps[i];
    if (!st) return '';
    if (this.step !== null && this.step !== i) { const old = steps[this.step]; const h = old?.block ? this.byId(old.block) : null; h?.el.classList.remove('lit-step'); h?.lit?.(false, ''); }
    this.step = i;
    this.pips.forEach((p, k) => { p.classList.toggle('on', k === i); p.classList.toggle('done', k < i); p.setAttribute('aria-current', k === i ? 'step' : 'false'); });
    if (this.stepLabel) this.stepLabel.textContent = st.label;
    if (st.reveal) { const r = this.byId(st.reveal); if (r?.reveal) r.reveal({ open: true }); }
    const h = st.block ? this.byId(st.block) : null;
    if (h) {
      h.el.classList.add('lit-step'); h.lit?.(true, st.focus);
      if (scroll) h.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    this.changed();
    return `step ${i + 1} of ${steps.length}: ${st.label}`;
  }

  async click(id) {
    for (const h of this.all()) {
      const b = h.buttons?.find((x) => x.id === id);
      if (b) { h.press?.(id); return this.act(b, 'voice').then((d) => `clicked '${b.label}'${d ? ` (${d})` : ''}`); }
    }
    throw new Error(`there is no button ${id}`);
  }

  reveal(a) {
    const key = a.block || a.part;
    const target = key ? this.byId(key) : this.all().find((h) => h.reveal && h.isOpen !== a.open);
    if (!target?.reveal) throw new Error('there is nothing to open or close here');
    return target.reveal({ open: a.open !== false });
  }

  expand(a) {
    const key = a.block || a.part;
    const owners = key ? [this.ownerOf(key)].filter(Boolean) : this.all().filter((h) => h.expand);
    if (!owners.length || !owners.some((h) => h.expand)) throw new Error('there is nothing to fold or unfold here');
    const part = a.part && a.part !== a.block && !this.byId(a.part) ? a.part : null;
    return owners.filter((h) => h.expand).map((h) => h.expand({ part, open: a.open !== false, toggle: !!a.toggle })).join('; ');
  }

  play(a) {
    const key = a.block || a.part;
    const targets = key ? [this.ownerOf(key)].filter(Boolean) : this.all().filter((h) => h.play);
    const done = targets.filter((h) => h.play).map((h) => h.play({ pop: !!a.pop }));
    if (!done.length) throw new Error('there is nothing to play in this card');
    this.changed();
    return done.join('; ');
  }

  /** The part a speaker means ("Log in", "spec.py", "Option A"): its block's handle and full id. */
  locate(blockId, name) {
    const pool = blockId ? [this.byId(blockId)].filter(Boolean) : this.all();
    for (const h of pool) {
      if (!h.pick) continue;
      const id = name ? h.pick(name) : null;
      if (id) return { owner: h, id };
    }
    return null;
  }

  /** Light one part (or one block) and leave it lit until the next beat: the screen follows the voice. */
  async light(a) {
    this.unlight();
    if (a.off) { this.changed(); return 'cleared'; }
    let owner; let id = '';
    if (a.part) {
      const hit = this.locate(a.block, a.part) || (this.ownerOf(a.part) && { owner: this.ownerOf(a.part), id: a.part });
      if (!hit) throw new Error(`there is nothing called '${a.part}' in this card`);
      ({ owner, id } = hit);
    } else owner = a.block ? this.byId(a.block) : this.all()[0];
    if (!owner) throw new Error(`there is no block '${a.block}' in this card`);
    this.lit = owner;
    if (id && owner.lit) owner.lit(true, id); else owner.el.classList.add('lit-step');
    owner.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (a.zoom && id && owner.zoom) await this.zoom({ part: id, block: owner.id });
    else if (this.zoomOwner) await this.zoom({ level: 'reset' });
    this.changed();
    return id ? `lit ${id}` : `lit ${owner.label || owner.type}`;
  }

  unlight() {
    const h = this.lit; this.lit = null;
    if (!h) return;
    h.el.classList.remove('lit-step');
    try { h.lit?.(false, ''); } catch (err) { console.error(err); }
  }

  focus(a) {
    const owner = a.part ? this.ownerOf(a.part) : a.block ? this.byId(a.block) : null;
    if (!owner) throw new Error('that part is not in this card');
    owner.focus?.(a.part && a.part !== owner.id ? a.part : null);
    owner.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    owner.el.classList.remove('flash'); void owner.el.offsetWidth; owner.el.classList.add('flash');
    this.changed();
    return `pointed at ${owner.label || owner.type}`;
  }

  update(a) {
    const { spec } = guard(a.spec);
    const keep = a.keep_step !== false ? this.step : null;
    this.unlight(); this.destroyBlocks(); this.step = null; this.zoomed = ''; this.zoomLevel = 1; this.zoomOwner = null;
    this.win.setTitle(spec.title); this.win.setItem({ type: 'card', id: this.id, name: spec.title, kind: spec.kind });
    this.build(spec);
    if (keep !== null && keep < spec.steps.length) this.setStep(keep, { scroll: false });
    this.changed();
    return 'updated';
  }

  // ---- buttons ----------------------------------------------------------------------------
  async act(button, how = 'hand') {
    const route = buttonOp(button, { steps: this.spec.steps.length });
    if (!route) return '';
    try {
      if (route.special) return this.special(button, route);
      return await this.apply(route.op, route.args);
    } catch (err) {
      if (how === 'hand') this.deps.toast?.(String(err.message || err));
      throw err;
    }
  }

  special(button, route) {
    if (route.special === 'close') { this.win.close(); return 'closed'; }
    if (route.special === 'ask') { this.deps.send({ type: 'card_action', card: this.id, action: 'ask', button: button.id || '' }); this.deps.toast?.('Asked Jarvis about this card'); return 'asked'; }
    const target = route.target ? this.byId(route.target) : null;
    const text = target ? target.text?.() || '' : this.all().map((h) => (h.type === 'reveal' ? '' : h.text?.() || '')).filter(Boolean).join('\n');
    navigator.clipboard?.writeText(text).then(() => this.deps.toast?.('Copied'), () => this.deps.toast?.('Could not copy'));
    return 'copied';
  }

  // ---- what is reported to the server -------------------------------------------------------
  summary() {
    const parts = [];
    for (const h of this.all()) {
      if (h.label) parts.push({ id: h.id, kind: 'block', label: h.label.slice(0, 160), block: '', block_type: h.type });
      for (const p of h.parts?.() || []) parts.push({ block: h.id, block_type: h.type, ...p, label: String(p.label || '').slice(0, 160), id: String(p.id).slice(0, 80) });
    }
    this.spec.steps.forEach((s, i) => parts.push({ id: `step${i + 1}`, kind: 'step', label: s.label.slice(0, 160), block: s.block || '', block_type: '', state: i === this.step ? 'lit' : '' }));
    const counts = {};
    for (const h of this.all()) for (const [k, v] of Object.entries(h.counts?.() || {})) counts[k] = (counts[k] || 0) + v;
    return {
      id: this.id, title: this.spec.title.slice(0, 160), kind: this.spec.kind, size: this.size, scale: Math.round(this.scaleBy * 100) / 100,
      step: this.step, steps: this.spec.steps.map((s) => s.label.slice(0, 160)), zoomed: this.zoomed, zoom: Math.round(this.zoomLevel * 10) / 10,
      parts: parts.slice(0, MAX_PARTS), counts,
    };
  }

  close() { this.win.close(); }
}
