// A picture with optional marks (boxes/circles with a label) and a camera for "zoom into the top
// left" or "zoom into the red box". Callouts are numbered pins with a note ("this text is written
// here") and arrows point from one place to another; all are named, so a script can light one and
// zoom into it. The address was checked twice (server and spec.js): it can only be one of our own
// picture roads (a screenshot is served from the server's own folder).
import { el } from '../../util.js';
import { Zoomer } from '../zoom.js';
import { pickPart } from './names.js';

const NS = 'http://www.w3.org/2000/svg';

export function renderImage(block, ctx) {
  const img = el('img', { class: 'cb-img', src: block.src, alt: block.alt || block.caption || 'picture', decoding: 'async', draggable: 'false' });
  const marksEl = el('div', { class: 'cb-marks' });
  const frame = el('div', { class: 'cb-frame' }, img, marksEl);
  const host = el('div', { class: 'cb-imgbox' }, frame);
  const zoomer = new Zoomer(host, frame);
  const pid = (k, i) => `${block.id}.${(block[k][i].id) || `${k[0]}${i + 1}`}`;
  const markEls = block.marks.map((m, i) => el('i', { class: `cb-mark ${m.shape}`, dataset: { mark: pid('marks', i) }, title: m.label || '' }, m.label ? el('b', { text: m.label }) : null));
  const pinEls = block.callouts.map((c, i) => el('div', { class: 'cb-pin', dataset: { mark: pid('callouts', i) } },
    el('b', { class: 'pn', text: String(i + 1) }), el('span', { class: 'pl', text: c.label }), c.text ? el('em', { class: 'pt', text: c.text }) : null));
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'cb-arrows');
  const arrowEls = block.arrows.map((a, i) => {
    const g = document.createElementNS(NS, 'g'); g.setAttribute('class', 'cb-arrow'); g.dataset.mark = pid('arrows', i);
    g.append(document.createElementNS(NS, 'line'), document.createElementNS(NS, 'polygon'));
    if (a.label) { const tx = document.createElementNS(NS, 'text'); tx.textContent = a.label; g.append(tx); }
    svg.append(g); return g;
  });
  marksEl.append(...markEls, ...pinEls, svg);

  // marks are placed on the picture itself (object-fit: contain leaves bars at the sides)
  const layout = () => {
    const W = frame.clientWidth; const H = frame.clientHeight; const nw = img.naturalWidth; const nh = img.naturalHeight;
    if (!W || !H || !nw || !nh) return;
    const k = Math.min(W / nw, H / nh); const w = nw * k; const h = nh * k; const ox = (W - w) / 2; const oy = (H - h) / 2;
    block.marks.forEach((m, i) => {
      const s = markEls[i].style;
      s.setProperty('left', `${ox + m.x * w}px`); s.setProperty('top', `${oy + m.y * h}px`);
      s.setProperty('width', `${m.w * w}px`); s.setProperty('height', `${m.h * h}px`);
    });
    block.callouts.forEach((c, i) => { const s = pinEls[i].style; s.setProperty('left', `${ox + c.x * w}px`); s.setProperty('top', `${oy + c.y * h}px`); });
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    block.arrows.forEach((a, i) => {
      const x1 = ox + a.x1 * w; const y1 = oy + a.y1 * h; const x2 = ox + a.x2 * w; const y2 = oy + a.y2 * h;
      const [line, head, tx] = arrowEls[i].children; const ang = Math.atan2(y2 - y1, x2 - x1); const L = 13;
      for (const [n, v] of [['x1', x1], ['y1', y1], ['x2', x2], ['y2', y2]]) line.setAttribute(n, String(v));
      const p = (d) => `${(x2 - L * Math.cos(ang + d)).toFixed(1)},${(y2 - L * Math.sin(ang + d)).toFixed(1)}`;
      head.setAttribute('points', `${x2},${y2} ${p(0.4)} ${p(-0.4)}`);
      if (tx) { tx.setAttribute('x', String((x1 + x2) / 2 + 6)); tx.setAttribute('y', String((y1 + y2) / 2 - 6)); }
    });
  };
  img.addEventListener('load', layout);
  const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null;
  watch?.observe(host);
  img.addEventListener('error', () => { frame.replaceChildren(el('div', { class: 'cb-missing', text: 'This picture could not be loaded.' })); ctx.changed(); });

  const node = el('figure', { class: 'cb cb-image' }, host,
    block.caption || block.credit ? el('figcaption', {}, block.caption ? el('span', { text: block.caption }) : null, block.credit ? el('i', { class: 'credit', text: block.credit }) : null) : null);
  const everything = [
    ...block.marks.map((m, i) => ({ id: pid('marks', i), keys: [block.marks[i].id, m.label], node: markEls[i], kind: 'mark', label: m.label || `mark ${i + 1}` })),
    ...block.callouts.map((c, i) => ({ id: pid('callouts', i), keys: [block.callouts[i].id, c.label, c.text], node: pinEls[i], kind: 'mark', label: c.label })),
    ...block.arrows.map((a, i) => ({ id: pid('arrows', i), keys: [block.arrows[i].id, a.label], node: arrowEls[i], kind: 'mark', label: a.label || `arrow ${i + 1}` })),
  ];
  const syncZ = () => marksEl.style.setProperty('--z', String(zoomer.z));   // pins and notes keep their size when the camera zooms
  const lit = (id) => everything.forEach((p) => { p.node.classList.toggle('lit', !!id && p.id === id); p.node.classList.toggle('dim', !!id && p.id !== id); });
  const find = (name) => pickPart(everything, name);
  return {
    el: node, label: block.alt || block.caption || 'picture', text: () => [block.caption, block.credit].filter(Boolean).join(' - '),
    parts: () => everything.map((p) => ({ id: p.id, kind: p.kind, label: p.label })),
    pick: (name) => find(name)?.id || null,
    zoom({ part, level, region }) {
      if (part) {
        const hit = everything.find((p) => p.id === part) || find(part);
        if (!hit) throw new Error(`the picture has no ${part}`);
        zoomer.fit(zoomer.base(hit.node.tagName === 'g' ? svg : hit.node)); lit(hit.id); syncZ();
        return { label: hit.label, z: zoomer.z };
      }
      lit(null); zoomer.level(level ?? 'in', region); syncZ();
      return { label: zoomer.zoomed ? (region || 'the picture') : '', z: zoomer.z };
    },
    focus(part) { lit(part ? find(part)?.id || part : null); },
    lit(on, focus) { lit(on ? (find(focus)?.id || focus) : null); },
    destroy() { watch?.disconnect(); zoomer.destroy(); },
  };
}
