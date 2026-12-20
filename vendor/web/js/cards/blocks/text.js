// Plain text and headings: textContent only.
import { el } from '../../util.js';

export function renderText(block) {
  const node = el('p', { class: `cb cb-text tone-${block.tone}${block.mono ? ' mono' : ''}`, text: block.text });
  return { el: node, label: block.text.slice(0, 60), text: () => block.text };
}

export function renderHeading(block) {
  const node = el('div', { class: `cb cb-h l${block.level}`, role: 'heading', 'aria-level': String(block.level + 1), text: block.text });
  return { el: node, label: block.text, text: () => block.text };
}
