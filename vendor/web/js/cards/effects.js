// The little burst that comes out when a card opens (confetti, hearts, stars, balloons, sparkle).
// A handful of small elements animated with the Web Animations API (transform and opacity only),
// removed when done. Quality tier lite or reduced motion: nothing moves, nothing is added.

import { el } from '../util.js';

const GLYPH = { hearts: '♥', stars: '★', sparkle: '✦', balloons: '●' };
const COUNT = { confetti: 30, hearts: 14, stars: 16, balloons: 9, sparkle: 18 };
const TONES = ['ai', 'mark', 'ok', 'warn'];
const quiet = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.fx === 'lite';

/** Burst from the middle of `host` (a positioned element). Resolves when the last piece is gone. */
export function pop(host, effect) {
  if (!host || !COUNT[effect] || quiet() || !host.animate) return Promise.resolve();
  const layer = el('div', { class: 'fx-layer', 'aria-hidden': 'true' });
  host.append(layer);
  const w = host.clientWidth || 300; const h = host.clientHeight || 200;
  const runs = [];
  for (let i = 0; i < COUNT[effect]; i++) {
    const piece = el('i', { class: `fx-p fx-${effect} t${TONES[i % TONES.length]}`, text: GLYPH[effect] || '' });
    const rise = effect === 'balloons' || effect === 'hearts';
    const dx = (Math.random() - 0.5) * w * 0.9;
    const dy = rise ? -(h * (0.4 + Math.random() * 0.5)) : (Math.random() - 0.7) * h * 0.9;
    const spin = (Math.random() - 0.5) * 540;
    const frames = [
      { transform: 'translate(-50%, 0) scale(.2)', opacity: 0 },
      { transform: `translate(calc(-50% + ${dx * 0.6}px), ${dy}px) rotate(${spin / 2}deg) scale(1)`, opacity: 1, offset: 0.35 },
      { transform: `translate(calc(-50% + ${dx}px), ${dy + (rise ? -30 : h * 0.5)}px) rotate(${spin}deg) scale(.8)`, opacity: 0 },
    ];
    layer.append(piece);
    runs.push(piece.animate(frames, { duration: 1100 + Math.random() * 900, delay: Math.random() * 160, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'both' }).finished.catch(() => {}));
  }
  return Promise.all(runs).then(() => layer.remove(), () => layer.remove());
}
