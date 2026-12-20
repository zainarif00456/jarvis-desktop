// A drawn interface: labelled elements (a login page, a dashboard) laid out in the block's own
// pixels, scaled to fit the panel. Walked through by lighting one element at a time (its note
// appears beside it) and zooming into it. Everything is DOM built from the spec with classes and
// CSSOM styles (the spec carries no markup); the camera is the same Zoomer as pictures and drawings.
import { el } from '../../util.js';
import { Zoomer } from '../zoom.js';
import { pickPart } from './names.js';

export function renderUi(block, ctx) {
  const W = block.width; const H = block.height;
  const canvas = el('div', { class: 'ui-canvas' });
  canvas.style.setProperty('width', `${W}px`); canvas.style.setProperty('height', `${H}px`);
  const frame = el('div', { class: 'cb-frame ui-frame' }, canvas);
  const host = el('div', { class: 'cb-uibox' }, frame);
  const zoomer = new Zoomer(host, frame);
  const bubble = el('div', { class: 'ui-note', hidden: true });
  const strip = el('div', { class: 'ui-strip', hidden: true });   // the same note, outside the camera: readable when zoomed in
  const nodes = block.elements.map((e) => {
    const n = el('div', { class: `ui-el k-${e.kind} tn-${e.tone}`, dataset: { part: `${block.id}.${e.id}` } });
    const s = n.style;
    s.setProperty('left', `${e.x}px`); s.setProperty('top', `${e.y}px`); s.setProperty('width', `${e.w}px`); s.setProperty('height', `${e.h}px`);
    s.setProperty('font-size', `${Math.max(9, Math.min(15, Math.round(e.h * 0.4)))}px`);
    if (e.text && !['window', 'panel', 'card', 'list', 'chart', 'divider'].includes(e.kind)) n.append(el('span', { class: 'ui-tx', text: e.text }));
    else if (e.text) n.append(el('span', { class: 'ui-cap', text: e.text }));
    if (e.kind === 'list') for (let i = 0; i < 3; i += 1) n.append(el('i', { class: 'ui-row' }));
    if (e.kind === 'chart') for (const k of [0.4, 0.7, 0.5, 0.9, 0.6]) { const b = el('i', { class: 'ui-bar' }); b.style.setProperty('height', `${Math.round(k * 100)}%`); n.append(b); }
    return n;
  });
  canvas.append(...nodes, bubble);
  const BAR = block.title ? 24 : 0;   // the mock window's title bar sits above the canvas, never over an element
  if (BAR) {
    host.prepend(el('div', { class: 'ui-titlebar' }, el('i'), el('i'), el('i'), el('span', { text: block.title })));
    frame.style.setProperty('top', `${BAR}px`);
  }
  host.append(strip);

  const items = block.elements.map((e, i) => ({ id: `${block.id}.${e.id}`, keys: [e.id, e.label, e.text, e.kind], i }));
  const fit = () => {   // scale the design pixels to the panel: its width, and the height it has
    const room = host.closest('.cd-scroll')?.clientHeight || 0;
    const wide = (host.parentElement?.clientWidth || W);
    const k = Math.max(0.3, Math.min(1.8, wide / W, room ? (room - 40 - BAR) / H : Infinity));
    canvas.style.setProperty('transform', `scale(${k})`); canvas.style.setProperty('transform-origin', '0 0');
    host.style.setProperty('width', `${Math.round(W * k)}px`);
    host.style.setProperty('height', `${Math.round(H * k) + BAR}px`);
  };
  const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;

  let lit = '';
  const light = (id) => {
    lit = id;
    nodes.forEach((n, i) => { const on = !!id && items[i].id === id; n.classList.toggle('lit', on); n.classList.toggle('dim', !!id && !on); });
    const at = items.findIndex((it) => it.id === id);
    const e = block.elements[at];
    if (e && (e.note || e.label)) {
      bubble.textContent = e.note || e.label; bubble.hidden = false;
      const below = e.y < 70;
      bubble.style.setProperty('left', `${Math.max(4, Math.min(W - 190, e.x))}px`);
      bubble.style.setProperty('top', `${below ? e.y + e.h + 8 : Math.max(2, e.y - 40)}px`);
    } else bubble.hidden = true;
    sync();
  };
  const sync = () => {   // zoomed in: the note goes to the strip at the bottom (the camera would cut a bubble)
    const text = lit ? (block.elements[items.findIndex((it) => it.id === lit)]?.note || '') : '';
    const zoomed = zoomer.zoomed;
    strip.textContent = text; strip.hidden = !(zoomed && text);
    if (zoomed) bubble.hidden = true;
  };
  const node = el('figure', { class: 'cb cb-ui' }, host, block.caption ? el('figcaption', { text: block.caption }) : null);
  watch?.observe(node);
  requestAnimationFrame(fit);

  return {
    el: node, label: block.title || block.caption || 'interface', text: () => block.elements.map((e) => e.text || e.label).filter(Boolean).join('\n'),
    parts: () => items.map((it, i) => ({ id: it.id, kind: 'mark', label: block.elements[i].label || block.elements[i].text || block.elements[i].kind })),
    pick: (name) => pickPart(items, name)?.id || null,
    zoom({ part, level, region }) {
      if (part) {
        const i = items.findIndex((it) => it.id === part);
        if (i < 0) throw new Error(`the interface has no ${part}`);
        light(part); zoomer.fit(zoomer.base(nodes[i])); sync();
        return { label: block.elements[i].label || block.elements[i].kind, z: zoomer.z };
      }
      if (level === 'reset' || level === 'out') light('');
      zoomer.level(level ?? 'in', region); sync();
      return { label: zoomer.zoomed ? (region || 'the interface') : '', z: zoomer.z };
    },
    focus(part) { light(part || ''); },
    lit(on, focus) { light(on ? (pickPart(items, focus)?.id || '') : ''); },
    get litPart() { return lit; },
    destroy() { watch?.disconnect(); zoomer.destroy(); },
  };
}
