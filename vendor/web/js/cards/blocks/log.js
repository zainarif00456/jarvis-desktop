// A readable log: timestamp, a severity colour and word, the line, and a fold for a stack trace or
// long output. Up to 500 entries; rows are plain DOM with content-visibility so a long log stays
// light. Parts reported to the server: the entries that matter (errors, warnings, anything with a
// fold) first, then the newest, at most MAX_PARTS, so "open the error" resolves to a real line.
import { el } from '../../util.js';

const MAX_PARTS = 48;
const LABEL = { debug: 'DEBUG', info: 'INFO', ok: 'OK', warn: 'WARN', error: 'ERROR', critical: 'CRIT' };
const BAD = new Set(['error', 'critical']);

export function renderLog(block, ctx) {
  const rows = block.entries.map((e, i) => {
    const id = `${block.id}.e${i}`;
    const open = el('button', { type: 'button', class: 'lg-fold', 'aria-expanded': 'false', 'aria-label': 'Show details', text: '+' });
    const detail = e.detail ? el('pre', { class: 'lg-detail', text: e.detail }) : null;
    const node = el('div', { class: `lg-row lv-${e.level}${detail ? ' has-detail' : ''}`, dataset: { entry: id, level: e.level } },
      el('span', { class: 'lg-ts', text: e.ts }), el('span', { class: 'lg-lv', text: LABEL[e.level] }),
      el('span', { class: 'lg-tx', text: e.source ? `${e.source}: ${e.text}` : e.text }), detail ? open : null, detail);
    const row = { id, e, node, open, detail, isOpen: false };
    const toggle = () => { if (detail) set(row, !row.isOpen); };
    if (detail) { open.addEventListener('click', (ev) => { ev.stopPropagation(); toggle(); }); node.addEventListener('click', toggle); }
    return row;
  });
  const errors = rows.filter((r) => BAD.has(r.e.level)).length;
  const warns = rows.filter((r) => r.e.level === 'warn').length;
  let filter = 'all';
  const chips = [['all', `All ${rows.length}`], ['errors', `Errors ${errors}`], ['warn', `Warnings ${warns}`]].map(([key, label]) =>
    el('button', { type: 'button', class: `lg-chip${key === 'all' ? ' on' : ''}`, dataset: { filter: key }, text: label, onclick: () => setFilter(key) }));
  const list = el('div', { class: 'lg-list', role: 'log' }, ...rows.map((r) => r.node));
  const head = el('div', { class: 'lg-head' }, ...chips, el('span', { class: 'spacer' }),
    block.source ? el('span', { class: 'lg-src', text: block.source }) : null,
    block.omitted ? el('span', { class: 'lg-omit', text: `${block.omitted} older lines left out` }) : null);
  const node = el('div', { class: 'cb cb-log' }, head, list);

  function set(row, open) {
    if (!row.detail || row.isOpen === open) return;
    row.isOpen = open; row.node.classList.toggle('open', open); row.open.textContent = open ? '-' : '+';
    row.open.setAttribute('aria-expanded', String(open)); row.open.setAttribute('aria-label', open ? 'Hide details' : 'Show details');
    ctx.changed();
  }
  function setFilter(key) {
    filter = key;
    chips.forEach((c) => c.classList.toggle('on', c.dataset.filter === key));
    for (const r of rows) r.node.hidden = !(key === 'all' || (key === 'errors' && BAD.has(r.e.level)) || (key === 'warn' && r.e.level === 'warn'));
    ctx.changed();
  }
  const find = (id) => { const r = rows.find((x) => x.id === id); if (!r) throw new Error(`the log has no entry ${id}`); return r; };
  const show = (row) => {
    if (row.node.hidden) setFilter('all');
    row.node.scrollIntoView({ block: 'center', behavior: 'auto' });
    row.node.classList.remove('flash'); void row.node.offsetWidth; row.node.classList.add('flash');
  };

  return {
    el: node, label: block.source || 'log', text: () => block.entries.map((e) => `${e.ts} ${LABEL[e.level]} ${e.text}`).join('\n'),
    counts: () => ({ entries: rows.length, errors, warnings: warns }),
    parts() {
      const notable = rows.filter((r) => BAD.has(r.e.level) || r.e.level === 'warn' || r.detail);
      const rest = rows.filter((r) => !notable.includes(r)).slice(-Math.max(0, MAX_PARTS - notable.length));
      return [...notable, ...rest].slice(0, MAX_PARTS).sort((a, b) => rows.indexOf(a) - rows.indexOf(b))
        .map((r) => ({ id: r.id, kind: 'entry', label: r.e.text.slice(0, 120), level: r.e.level, state: r.detail ? (r.isOpen ? 'open' : 'closed') : '' }));
    },
    expand({ part, open, toggle }) {
      if (part) { const r = find(part); if (!r.detail) return 'that line has nothing to unfold'; set(r, toggle ? !r.isOpen : open); show(r); return r.isOpen ? 'unfolded' : 'folded'; }
      const folds = rows.filter((r) => r.detail);
      if (!folds.length) return 'nothing to unfold in the log';
      const want = toggle ? !folds.every((r) => r.isOpen) : open;
      folds.forEach((r) => set(r, want)); return want ? 'all unfolded' : 'all folded';
    },
    zoom({ part }) {
      if (!part) { list.scrollTo({ top: 0 }); return { label: '', z: 1 }; }
      const r = find(part); if (r.detail) set(r, true); show(r); return { label: r.e.text.slice(0, 60), z: 1 };
    },
    focus(part) { const r = find(part); show(r); },
    lit(on, focus) { if (on && focus) { const r = rows.find((x) => x.id === focus); if (r) show(r); } },
  };
}
