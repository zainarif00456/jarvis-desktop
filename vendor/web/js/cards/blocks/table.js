// A table and a row of big numbers.
import { el } from '../../util.js';

export function renderTable(block) {
  const head = el('tr', {}, ...block.columns.map((c) => el('th', { text: c })));
  const rows = block.rows.map((r) => el('tr', {}, ...r.map((c) => el('td', { text: c }))));
  const node = el('div', { class: 'cb cb-table' }, el('table', {}, el('thead', {}, head), el('tbody', {}, ...rows)));
  return { el: node, label: block.columns.join(', ').slice(0, 60), text: () => [block.columns, ...block.rows].map((r) => r.join('\t')).join('\n') };
}

export function renderStats(block) {
  const tiles = block.items.map((s) => el('div', { class: 'cb-stat' },
    el('b', { class: 'v', text: s.value }), el('span', { class: 'l', text: s.label }), s.note ? el('i', { class: 'n', text: s.note }) : null));
  return { el: el('div', { class: 'cb cb-stats' }, ...tiles), label: block.items.map((s) => s.label).join(', ').slice(0, 60), text: () => block.items.map((s) => `${s.label}: ${s.value}`).join('\n') };
}
