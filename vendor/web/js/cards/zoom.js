// A camera over one piece of content (a picture, a drawing): one wrapper moved by a transform,
// transform-origin 0 0, so screen = t + z * base. Used for "zoom into the top left" and "zoom into
// the red box". Transform only; a short animation unless the quality tier is lite.

const EASE = 'cubic-bezier(.65,0,.25,1)';
export const MAX_Z = 6;
export const REGIONS = {
  center: [0.5, 0.5], top: [0.5, 0.2], bottom: [0.5, 0.8], left: [0.2, 0.5], right: [0.8, 0.5],
  'top-left': [0.2, 0.2], 'top-right': [0.8, 0.2], 'bottom-left': [0.2, 0.8], 'bottom-right': [0.8, 0.8],
};
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const lite = () => reduced() || document.documentElement.dataset.fx === 'lite';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class Zoomer {
  constructor(host, frame) {
    this.host = host; this.frame = frame; this.t = { x: 0, y: 0, z: 1 }; this.anim = null;
    frame.style.setProperty('transform-origin', '0 0');
  }

  get z() { return this.t.z; }
  get zoomed() { return this.t.z > 1.001; }
  size() { return { W: this.host.clientWidth || 1, H: this.host.clientHeight || 1 }; }

  /** An element's box in base coordinates (as laid out before the camera moved). */
  base(node) {
    const h = this.host.getBoundingClientRect(); const b = node.getBoundingClientRect();
    const sx = (h.width / (this.host.clientWidth || 1)) || 1; const sy = (h.height / (this.host.clientHeight || 1)) || 1;
    const x = (b.left - h.left) / sx; const y = (b.top - h.top) / sy;
    return { x: (x - this.t.x) / this.t.z, y: (y - this.t.y) / this.t.z, w: b.width / sx / this.t.z, h: b.height / sy / this.t.z };
  }

  move(to, animate = true) {
    const css = (t) => `translate(${t.x}px, ${t.y}px) scale(${t.z})`;
    const from = css(this.t); this.t = to; this.anim?.cancel(); this.anim = null;
    this.frame.style.setProperty('transform', css(to));
    if (animate && !lite() && this.frame.animate) this.anim = this.frame.animate([{ transform: from }, { transform: css(to) }], { duration: 650, easing: EASE });
  }

  /** Zoom to level z (or the next step in/out) around a point given as fractions of the host. */
  at(z, fx = 0.5, fy = 0.5) {
    const { W, H } = this.size(); const level = clamp(z, 1, MAX_Z);
    if (level <= 1.001) { this.move({ x: 0, y: 0, z: 1 }); return 1; }
    // the point (fx, fy) of the content under the current view moves to the middle
    const cx = ((fx * W - this.t.x) / this.t.z); const cy = ((fy * H - this.t.y) / this.t.z);
    this.move({ x: clamp(W / 2 - cx * level, W - W * level, 0), y: clamp(H / 2 - cy * level, H - H * level, 0), z: level });
    return level;
  }

  /** Bring a base-coordinate rect to the middle, as large as fits (1.15x to 4x). */
  fit(rect) {
    const { W, H } = this.size();
    const z = clamp(Math.min((W * 0.7) / Math.max(rect.w, 20), (H * 0.7) / Math.max(rect.h, 20)), 1.15, 4);
    const cx = rect.x + rect.w / 2; const cy = rect.y + rect.h / 2;
    this.move({ x: clamp(W / 2 - cx * z, W - W * z, 0), y: clamp(H / 2 - cy * z, H - H * z, 0), z });
    return z;
  }

  /** level: a number, 'in', 'out' or 'reset'; region: a name from REGIONS. Returns the new level. */
  level(level, region) {
    if (level === 'reset') return this.at(1);
    const target = typeof level === 'number' ? level : level === 'out' ? Math.max(1, this.t.z / 1.6) : Math.max(this.t.z * 1.6, 2);
    const [fx, fy] = REGIONS[region] || REGIONS.center;
    return this.at(target, fx, fy);
  }

  destroy() { this.anim?.cancel(); }
}
