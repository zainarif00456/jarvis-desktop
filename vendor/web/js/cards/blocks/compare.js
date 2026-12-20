// Two or three options side by side ("we can do it this way or that way"): a column each with its
// tag, a few good/bad points, optional pictures/drawings inside (drawn by the same renderer) and a
// verdict. Lighting a side dims the others.
import { el } from '../../util.js';
import { pickPart } from './names.js';

export function renderCompare(block, ctx) {
  const kids = [];
  const cols = block.sides.map((s) => {
    const body = s.body.map((b) => { const h = ctx.renderBlock(b); kids.push(h); return el('div', { class: 'cmp-body' }, h.el); });
    return el('section', { class: 'cmp-side', dataset: { part: `${block.id}.${s.id}` } },
      el('header', {}, s.tag ? el('span', { class: 'cmp-tag', text: s.tag }) : null, el('h4', { text: s.title })),
      s.summary ? el('p', { class: 'cmp-sum', text: s.summary }) : null,
      ...body,
      s.points.length ? el('ul', { class: 'cmp-pts' }, ...s.points.map((p) => el('li', { class: `pt-${p.tone}`, text: p.text }))) : null,
      s.verdict ? el('footer', { class: 'cmp-verdict', text: s.verdict }) : null);
  });
  const node = el('figure', { class: `cb cb-compare n${cols.length}` }, el('div', { class: 'cmp-grid' }, ...cols), block.caption ? el('figcaption', { text: block.caption }) : null);
  const items = block.sides.map((s) => ({ id: `${block.id}.${s.id}`, keys: [s.id, s.tag, s.title, s.verdict] }));
  const light = (id) => cols.forEach((c, i) => { const on = !!id && items[i].id === id; c.classList.toggle('lit', on); c.classList.toggle('dim', !!id && !on); });
  return {
    el: node, label: block.caption || 'comparison', children: kids,
    text: () => block.sides.map((s) => [s.tag, s.title, ...s.points.map((p) => p.text)].filter(Boolean).join(': ')).join('\n'),
    parts: () => items.map((it, i) => ({ id: it.id, kind: 'mark', label: [block.sides[i].tag, block.sides[i].title].filter(Boolean).join(' - ') })),
    pick: (name) => pickPart(items, name)?.id || null,
    focus(part) { light(part || ''); },
    lit(on, focus) { light(on ? (pickPart(items, focus)?.id || '') : ''); },
  };
}
