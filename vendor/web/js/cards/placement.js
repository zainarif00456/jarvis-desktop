// Where a new card goes: pure functions, no DOM, so they are easy to test.
//
// Cards come in at a size from a fixed list, open one next to another, and never cover another
// portal or the docked core. `findSpot` tries the free corners that the other rectangles leave
// (top-left first, row by row); when nothing fits it shrinks the card a few times, and only then
// accepts an overlap (reported, so the caller can cascade). Portals the owner placed by hand
// ("pinned") are simply rectangles in `taken`: nobody moves them, everybody avoids them.

export const SIZES = {
  small: { w: 320, h: 240 },
  medium: { w: 440, h: 340 },
  large: { w: 640, h: 480 },
  wide: { w: 760, h: 300 },
  tall: { w: 380, h: 560 },
};
export const GAP = 14;
export const MIN_SCALE = 0.4;
export const MAX_SCALE = 3;
// where on the area a panel likes to sit: the middle of the preferred spot, as fractions of the area
export const ZONE_AT = {
  left: [0, 0.5], right: [1, 0.5], top: [0.5, 0], bottom: [0.5, 1], center: [0.5, 0.5],
  'top-left': [0, 0], 'top-right': [1, 0], 'bottom-left': [0, 1], 'bottom-right': [1, 1],
};
const SHRINK = [1, 0.88, 0.76, 0.66, 0.56];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** The pixel size for a size name (unknown names get medium) at a scale factor. */
export function sizeFor(name, scale = 1) {
  const base = SIZES[name] || SIZES.medium;
  const k = clamp(Number(scale) || 1, MIN_SCALE, MAX_SCALE);
  return { w: Math.round(base.w * k), h: Math.round(base.h * k) };
}

/** The size name nearest to a pixel size (used when the owner drags a card to another shape). */
export function nearestSize(w, h) {
  let best = 'medium'; let score = Infinity;
  for (const [name, s] of Object.entries(SIZES)) {
    const d = Math.abs(Math.log(w / s.w)) + Math.abs(Math.log(h / s.h));
    if (d < score) { score = d; best = name; }
  }
  return best;
}

export const overlaps = (a, b, gap = 0) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** Does the circle {x, y, r} touch the rectangle? */
export function touchesCircle(rect, c) {
  if (!c) return false;
  const nx = clamp(c.x, rect.x, rect.x + rect.w); const ny = clamp(c.y, rect.y, rect.y + rect.h);
  return (nx - c.x) ** 2 + (ny - c.y) ** 2 < c.r ** 2;
}

const inside = (r, area) => r.x >= area.x - 0.5 && r.y >= area.y - 0.5 && r.x + r.w <= area.x + area.w + 0.5 && r.y + r.h <= area.y + area.h + 0.5;
const free = (r, taken, core) => !taken.some((t) => overlaps(r, t, GAP - 1)) && !touchesCircle(r, core);

/**
 * A rectangle for a card of `size` ({w, h}) inside `area`, clear of `taken` (rects) and the `core`
 * circle. Returns {x, y, w, h, overlap} (overlap = true only when nothing free was found).
 */
export function findSpot(size, area, taken = [], core = null, zone = 'auto') {
  const want = ZONE_AT[zone] || null;
  for (const k of SHRINK) {
    const w = Math.min(Math.round(size.w * k), Math.round(area.w)); const h = Math.min(Math.round(size.h * k), Math.round(area.h));
    const xs = new Set([area.x]); const ys = new Set([area.y]);
    for (const t of taken) { xs.add(t.x + t.w + GAP); ys.add(t.y + t.h + GAP); xs.add(t.x); ys.add(t.y); }
    if (core) { xs.add(core.x + core.r + GAP); ys.add(core.y + core.r + GAP); xs.add(core.x - core.r - GAP - w); }
    const cand = [];
    for (const y of ys) for (const x of xs) cand.push({ x: Math.round(x), y: Math.round(y), w, h });
    if (want) {   // a preferred zone: also try the far edges and the middle, nearest to the wish first
      for (const x of [area.x + area.w - w, area.x + (area.w - w) / 2]) for (const y of [area.y + area.h - h, area.y + (area.h - h) / 2]) cand.push({ x: Math.round(x), y: Math.round(y), w, h });
      for (const x of [area.x + area.w - w, area.x + (area.w - w) / 2]) for (const y of ys) cand.push({ x: Math.round(x), y: Math.round(y), w, h });
      for (const y of [area.y + area.h - h, area.y + (area.h - h) / 2]) for (const x of xs) cand.push({ x: Math.round(x), y: Math.round(y), w, h });
      const tx = area.x + want[0] * (area.w - w); const ty = area.y + want[1] * (area.h - h);
      cand.sort((a, b) => Math.hypot(a.x - tx, a.y - ty) - Math.hypot(b.x - tx, b.y - ty));
    } else cand.sort((a, b) => a.y - b.y || a.x - b.x);
    const hit = cand.find((r) => inside(r, area) && free(r, taken, core));
    if (hit) return { ...hit, overlap: false };
  }
  // nothing is free: stack it just below-right of the newest, still inside the area
  const w = Math.min(size.w, area.w); const h = Math.min(size.h, area.h);
  const n = taken.length;
  return { x: Math.round(clamp(area.x + 36 * (n % 6), area.x, area.x + area.w - w)), y: Math.round(clamp(area.y + 30 * (n % 6), area.y, area.y + area.h - h)), w, h, overlap: true };
}

/** Resize a rect around its middle to a new size, kept inside the area. */
export function resizeAround(rect, size, area) {
  const w = Math.min(size.w, area.w); const h = Math.min(size.h, area.h);
  const x = clamp(rect.x + (rect.w - w) / 2, area.x, area.x + area.w - w);
  const y = clamp(rect.y + (rect.h - h) / 2, area.y, area.y + area.h - h);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}
