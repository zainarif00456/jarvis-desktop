// A cover that opens: a birthday card whose front swings open (a 3D turn about its left edge) and
// something pops out. `cover` shows on the front, `inside` underneath. The blocks inside are drawn
// by the same renderer (ctx.renderBlock) and reported as parts of the card.
import { el } from '../../util.js';
import { pop } from '../effects.js';

export function renderReveal(block, ctx) {
  const covers = block.cover.map((b) => ctx.renderBlock(b));
  const insides = block.inside.map((b) => ctx.renderBlock(b));
  const front = el('button', { type: 'button', class: 'cv-front', 'aria-label': block.label, 'aria-expanded': 'false', onclick: () => set(true, true) },
    ...covers.map((c) => c.el), el('span', { class: 'cv-cta', text: block.label }));
  const inside = el('div', { class: 'cv-inside', 'aria-hidden': 'true' }, ...insides.map((c) => c.el));
  const node = el('div', { class: 'cb cb-reveal', dataset: { reveal: block.id } }, inside, front);
  let isOpen = false;

  function set(open, byHand = false) {
    if (isOpen === open) return false;
    isOpen = open; node.classList.toggle('open', open);
    front.setAttribute('aria-expanded', String(open)); inside.setAttribute('aria-hidden', String(!open));
    if (open && block.pop) pop(node, block.pop);
    for (const h of insides) h.lit?.(open, '');
    ctx.changed(); ctx.opened?.(block.id, open, byHand);
    return true;
  }
  if (block.open) { isOpen = true; node.classList.add('open'); front.setAttribute('aria-expanded', 'true'); inside.setAttribute('aria-hidden', 'false'); }
  node.addEventListener('click', (ev) => { if (isOpen && ev.target === node) set(false, true); });

  return {
    el: node, label: block.label, children: [...covers, ...insides], text: () => insides.map((h) => h.text?.() || '').filter(Boolean).join('\n'),
    parts: () => [{ id: block.id, kind: 'reveal', label: block.label, state: isOpen ? 'open' : 'closed' }],
    get isOpen() { return isOpen; },
    reveal({ open }) { return set(open) ? (open ? 'opened' : 'closed') : (open ? 'already open' : 'already closed'); },
    play({ pop: burst }) { if (burst || !isOpen) { if (!isOpen) set(true); else if (block.pop) pop(node, block.pop); } return block.pop ? `${block.pop}` : 'nothing to play'; },
    lit(on) { if (on && !isOpen) set(true); },
  };
}
