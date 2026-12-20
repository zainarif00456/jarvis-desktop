// Buttons: each carries one fixed action (actions.js). A click and a spoken "click open" both end
// up in ctx.act(button).
import { el } from '../../util.js';

export function renderButtons(block, ctx) {
  const nodes = new Map();
  for (const b of block.items) {
    const node = el('button', { type: 'button', class: `cb-btn a-${b.action}`, dataset: { button: b.id }, text: b.label, onclick: () => ctx.act(b, 'hand') });
    nodes.set(b.id, node);
  }
  return {
    el: el('div', { class: 'cb cb-buttons' }, ...nodes.values()),
    label: block.items.map((b) => b.label).join(', '),
    buttons: block.items,
    parts: () => block.items.map((b) => ({ id: b.id, kind: 'button', label: b.label, action: b.action })),
    /** Pressed by voice: it flashes like a real press. */
    press(id) { const n = nodes.get(id); if (!n) return; n.classList.add('pressed'); setTimeout(() => n.classList.remove('pressed'), 650); },
  };
}
