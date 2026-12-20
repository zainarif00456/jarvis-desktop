// A folder structure drawn as a tree: folders are implied by the paths, each entry may carry a
// note. One row per file or folder; lighting a row scrolls to it and marks it.
import { el } from '../../util.js';
import { pickPart } from './names.js';

/** Rows in tree order (folders first as they appear), each with its depth. */
function rows(entries) {
  const root = { kids: new Map() };
  entries.forEach((e, i) => {
    const dir = e.path.endsWith('/');
    const parts = e.path.split('/').filter(Boolean);
    let at = root;
    parts.forEach((name, k) => {
      const last = k === parts.length - 1;
      if (!at.kids.has(name)) at.kids.set(name, { name, kids: new Map(), dir: !last || dir, entry: null });
      const next = at.kids.get(name);
      if (last) { next.entry = e; next.index = i; next.dir = dir || next.kids.size > 0; }
      at = next;
    });
  });
  const out = [];
  const walk = (node, depth) => {
    const list = [...node.kids.values()];
    list.sort((a, b) => Number(b.dir) - Number(a.dir));
    for (const n of list) { out.push({ ...n, depth }); walk(n, depth + 1); }
  };
  walk(root, 0);
  return out;
}

export function renderTree(block, ctx) {
  const list = el('div', { class: 'tr-list', role: 'tree' });
  const all = rows(block.entries);
  const items = [];
  const rowEls = all.map((r) => {
    const row = el('div', { class: `tr-row ${r.dir ? 'dir' : 'file'}${r.entry ? ` tn-${r.entry.tone}` : ' implied'}`, role: 'treeitem' },
      el('span', { class: 'tr-ic', 'aria-hidden': 'true' }), el('span', { class: 'tr-name', text: r.name + (r.dir ? '/' : '') }),
      r.entry?.note ? el('span', { class: 'tr-note', text: r.entry.note }) : null);
    row.style.setProperty('padding-left', `${10 + r.depth * 18}px`);
    if (r.entry) { row.dataset.part = `${block.id}.${r.entry.id}`; items.push({ id: `${block.id}.${r.entry.id}`, keys: [r.entry.id, r.entry.path, r.name, r.entry.note], row, label: r.entry.path }); }
    return row;
  });
  list.append(...rowEls);
  const root = block.root ? el('div', { class: 'tr-root', text: block.root }) : null;
  const node = el('figure', { class: 'cb cb-tree' }, root, list, block.caption ? el('figcaption', { text: block.caption }) : null);
  const light = (id) => {
    for (const it of items) { const on = !!id && it.id === id; it.row.classList.toggle('lit', on); it.row.classList.toggle('dim', !!id && !on); }
    const hit = items.find((it) => it.id === id);
    if (hit) hit.row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  return {
    el: node, label: block.root || block.caption || 'files', text: () => block.entries.map((e) => e.path).join('\n'),
    parts: () => items.map((it) => ({ id: it.id, kind: 'mark', label: it.label })),
    pick: (name) => pickPart(items, name)?.id || null,
    focus(part) { light(part || ''); },
    lit(on, focus) { light(on ? (pickPart(items, focus)?.id || '') : ''); },
  };
}
