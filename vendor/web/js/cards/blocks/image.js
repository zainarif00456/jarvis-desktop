// A picture with optional marks (boxes/circles with a label) and a camera for "zoom into the top
// left" or "zoom into the red box". The address was checked twice (server and spec.js): it can only
// be one of our own picture roads.
import { el } from '../../util.js';
import { Zoomer } from '../zoom.js';

export function renderImage(block, ctx) {
  const img = el('img', { class: 'cb-img', src: block.src, alt: block.alt || block.caption || 'picture', decoding: 'async', draggable: 'false' });
  const marksEl = el('div', { class: 'cb-marks' });
  const frame = el('div', { class: 'cb-frame' }, img, marksEl);
  const host = el('div', { class: 'cb-imgbox' }, frame);
  const zoomer = new Zoomer(host, frame);
  const markEls = block.marks.map((m, i) => el('i', { class: `cb-mark ${m.shape}`, dataset: { mark: `${block.id}.m${i}` }, title: m.label || '' }, m.label ? el('b', { text: m.label }) : null));
  marksEl.append(...markEls);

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
  };
  img.addEventListener('load', layout);
  const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null;
  watch?.observe(host);
  img.addEventListener('error', () => { frame.replaceChildren(el('div', { class: 'cb-missing', text: 'This picture could not be loaded.' })); ctx.changed(); });

  const node = el('figure', { class: 'cb cb-image' }, host,
    block.caption || block.credit ? el('figcaption', {}, block.caption ? el('span', { text: block.caption }) : null, block.credit ? el('i', { class: 'credit', text: block.credit }) : null) : null);
  const lit = (id) => markEls.forEach((m) => { m.classList.toggle('lit', !!id && m.dataset.mark === id); m.classList.toggle('dim', !!id && m.dataset.mark !== id); });
  return {
    el: node, label: block.alt || block.caption || 'picture', text: () => [block.caption, block.credit].filter(Boolean).join(' - '),
    parts: () => block.marks.map((m, i) => ({ id: `${block.id}.m${i}`, kind: 'mark', label: m.label || `mark ${i + 1}` })),
    zoom({ part, level, region }) {
      if (part) {
        const i = markEls.findIndex((m) => m.dataset.mark === part);
        if (i < 0) throw new Error(`the picture has no ${part}`);
        zoomer.fit(zoomer.base(markEls[i])); lit(part);
        return { label: block.marks[i].label || `mark ${i + 1}`, z: zoomer.z };
      }
      lit(null); zoomer.level(level ?? 'in', region);
      return { label: zoomer.zoomed ? (region || 'the picture') : '', z: zoomer.z };
    },
    focus(part) { lit(part); },
    lit(on, focus) { lit(on ? focus : null); },
    destroy() { watch?.disconnect(); zoomer.destroy(); },
  };
}
