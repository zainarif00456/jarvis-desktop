// Simple vector drawings and annotations: flat shapes, arrows, text, grouped "characters", drawn as
// SVG elements by this code (a spec never carries markup). Colours are theme tokens or hex, set
// through the CSS object model. Keyframe animation uses the Web Animations API on the individual
// transform properties (translate, rotate, scale) and opacity, so several animations can drive one
// shape. Triggers: load, click (anywhere on the drawing), step (when the card reaches this block's
// step), pop/play (voice or button).
import { el } from '../../util.js';
import { Zoomer } from '../zoom.js';

const NS = 'http://www.w3.org/2000/svg';
const TOKEN = { ai: 'var(--ai)', 'ai-2': 'var(--ai-2)', ink: 'var(--ai-ink)', muted: 'color-mix(in srgb, var(--ai-ink) 55%, transparent)', ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)', mark: 'var(--mark)', none: 'none' };
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const css = (c) => (c ? (TOKEN[c] || c) : null);
const svg = (tag, attrs = {}) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };

function shapeNode(s) {
  let node;
  switch (s.kind) {
    case 'rect': node = svg('rect', { x: s.x, y: s.y, width: s.w, height: s.h, rx: s.rx }); break;
    case 'circle': node = svg('circle', { cx: s.cx, cy: s.cy, r: s.r }); break;
    case 'ellipse': node = svg('ellipse', { cx: s.cx, cy: s.cy, rx: s.rx, ry: s.ry }); break;
    case 'line': node = svg('line', { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2 }); break;
    case 'arrow': {
      node = svg('g'); node.append(svg('line', { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2 }));
      const a = Math.atan2(s.y2 - s.y1, s.x2 - s.x1); const L = 10 + s.stroke_width * 2;
      const p = (d) => `${(s.x2 - L * Math.cos(a + d)).toFixed(1)},${(s.y2 - L * Math.sin(a + d)).toFixed(1)}`;
      const head = svg('polygon', { points: `${s.x2},${s.y2} ${p(0.45)} ${p(-0.45)}` }); head.classList.add('dr-head'); node.append(head); break;
    }
    case 'path': node = svg('path', { d: s.d }); break;
    case 'polygon': node = svg('polygon', { points: s.points.map((p) => p.join(',')).join(' ') }); break;
    case 'text': node = svg('text', { x: s.x, y: s.y, 'font-size': s.size, 'text-anchor': s.anchor }); node.textContent = s.text; break;
    default: node = svg('g'); for (const c of s.children) node.append(shapeNode(c));
  }
  node.classList.add('dr-shape');
  const st = node.style; const fill = css(s.fill); const stroke = css(s.stroke);
  const open = s.kind === 'line' || s.kind === 'arrow' || s.kind === 'path';
  st.setProperty('fill', fill || (s.kind === 'text' ? 'var(--ai-ink)' : open ? 'none' : 'color-mix(in srgb, var(--ai) 22%, transparent)'));
  st.setProperty('stroke', stroke || (s.kind === 'text' ? 'none' : 'var(--ai)'));
  st.setProperty('stroke-width', `${s.stroke_width}px`); st.setProperty('opacity', String(s.opacity));
  st.setProperty('translate', `${s.tx}px ${s.ty}px`); st.setProperty('rotate', `${s.rot}deg`); st.setProperty('scale', String(s.scale));
  if (s.kind === 'arrow') node.querySelector('.dr-head')?.style.setProperty('fill', stroke || 'var(--ai)');
  if (s.id) node.dataset.shape = s.id;
  return node;
}

function frames(a, base) {
  const f = (v) => {
    switch (a.property) {
      case 'translate_x': return { translate: `${v}px ${base.ty}px` };
      case 'translate_y': return { translate: `${base.tx}px ${v}px` };
      case 'scale': return { scale: String(v) };
      case 'rotate': return { rotate: `${v}deg` };
      default: return { opacity: String(v) };
    }
  };
  return a.keyframes.slice().sort((x, y) => x.at - y.at).map((k) => ({ offset: k.at, ...f(k.value) }));
}

export function renderDrawing(block, ctx) {
  const root = svg('svg', { viewBox: `0 0 ${block.width} ${block.height}`, class: 'cb-svg', role: 'img', 'aria-label': block.caption || 'drawing', preserveAspectRatio: 'xMidYMid meet' });
  if (block.background) { const bg = svg('rect', { x: 0, y: 0, width: block.width, height: block.height }); bg.style.setProperty('fill', css(block.background)); root.append(bg); }
  if (block.under) root.append(svg('image', { href: block.under, x: 0, y: 0, width: block.width, height: block.height, preserveAspectRatio: 'xMidYMid meet' }));
  const byId = new Map(); const shapes = new Map();
  const add = (list) => { for (const s of list) { if (s.id) shapes.set(s.id, s); if (s.children) add(s.children); } };
  add(block.shapes);
  for (const s of block.shapes) { const n = shapeNode(s); root.append(n); }
  for (const n of root.querySelectorAll('[data-shape]')) byId.set(n.dataset.shape, n);
  const frame = el('div', { class: 'cb-drawframe' }, root);
  const host = el('div', { class: 'cb-drawbox' }, frame);
  host.style.setProperty('aspect-ratio', `${block.width} / ${block.height}`);
  const zoomer = new Zoomer(host, frame);
  const running = [];

  const run = (trigger) => {
    if (reduced()) return 0;
    let n = 0;
    for (const a of block.animations.filter((x) => x.trigger === trigger)) {
      const node = byId.get(a.target); if (!node || !node.animate) continue;
      const base = shapes.get(a.target) || { tx: 0, ty: 0 };
      running.push(node.animate(frames(a, base), { duration: a.duration_ms, delay: a.delay_ms, iterations: a.loop ? Infinity : a.iterations, easing: a.easing, fill: a.loop ? 'none' : 'forwards' })); n += 1;
    }
    return n;
  };
  const stop = () => { for (const r of running.splice(0)) r.cancel(); };
  root.addEventListener('click', () => run('click'));
  queueMicrotask(() => run('load'));

  const labelled = [...shapes.values()].filter((s) => s.label && s.id).slice(0, 24);
  const node = el('figure', { class: 'cb cb-drawing' }, host, block.caption ? el('figcaption', { text: block.caption }) : null);
  return {
    el: node, label: block.caption || 'drawing', text: () => block.caption,
    parts: () => labelled.map((s) => ({ id: `${block.id}.${s.id}`, kind: 'mark', label: s.label })),
    zoom({ part, level, region }) {
      if (part) {
        const node = byId.get(part.slice(block.id.length + 1)); if (!node) throw new Error(`the drawing has no ${part}`);
        zoomer.fit(zoomer.base(node)); return { label: shapes.get(part.slice(block.id.length + 1))?.label || part, z: zoomer.z };
      }
      zoomer.level(level ?? 'in', region); return { label: zoomer.zoomed ? (region || 'the drawing') : '', z: zoomer.z };
    },
    focus() {},
    play({ pop }) { stop(); const n = run(pop ? 'pop' : 'play') + run('click'); return n ? `${n} animation${n > 1 ? 's' : ''} played` : 'nothing to animate'; },
    lit(on) { if (on) { stop(); run('step'); } },
    destroy() { stop(); zoomer.destroy(); },
  };
}
