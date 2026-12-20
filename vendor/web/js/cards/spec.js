// The page's own check of a card spec. The server already validated it strictly (cards/spec.py);
// this is the second line of defence: whatever arrives is copied through an allow-list, so a bug
// or a different sender can never put markup, script or a stray address on the screen. The
// renderer then only ever uses `textContent`, classes and CSSOM styles.
//
// guard(raw) -> { spec, notes }; throws a plain Error when nothing showable is left.

export const BLOCK_TYPES = ['text', 'heading', 'image', 'diagram', 'log', 'table', 'stats', 'buttons', 'drawing', 'ui', 'tree', 'compare', 'reveal'];
export const ACTIONS = ['expand', 'collapse', 'toggle', 'reveal', 'hide', 'close', 'next', 'previous', 'step', 'copy', 'ask', 'zoom_reset', 'play', 'pop'];
export const EFFECTS = ['confetti', 'hearts', 'stars', 'balloons', 'sparkle'];
const LEVELS = ['debug', 'info', 'ok', 'warn', 'error', 'critical'];
const TONES = ['normal', 'muted', 'ok', 'warn', 'bad', 'mark'];
const SIZES = ['small', 'medium', 'large', 'wide', 'tall'];
const KINDS = ['card', 'log', 'diagram', 'image', 'drawing', 'interactive', 'explainer', 'results'];
const ACCENTS = ['ai', 'ok', 'warn', 'bad', 'mark'];
export const ZONES = ['auto', 'left', 'right', 'top', 'bottom', 'center', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];
const UI_KINDS = ['window', 'panel', 'card', 'navbar', 'sidebar', 'button', 'input', 'text', 'title', 'image', 'icon', 'tab', 'toggle', 'checkbox', 'badge', 'list', 'divider', 'link', 'avatar', 'chart'];
const UI_TONES = ['normal', 'primary', 'muted', 'ok', 'warn', 'bad'];
const POINT_TONES = ['good', 'bad', 'neutral'];
const COLOUR_TOKENS = ['ai', 'ai-2', 'ink', 'muted', 'ok', 'warn', 'bad', 'mark', 'none'];
const SHAPES = ['rect', 'circle', 'ellipse', 'line', 'arrow', 'path', 'polygon', 'text', 'group'];
const PROPS = ['translate_x', 'translate_y', 'scale', 'rotate', 'opacity'];
const EASINGS = ['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out'];
const TRIGGERS = ['load', 'click', 'step', 'pop', 'play'];

export const MAX_BLOCKS = 24;
export const MAX_ENTRIES = 500;
const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;
// `IMG_ROAD`: the two roads a picture may come from (screenshots go through the first).
const IMG_ROAD = /^\/api\/(?:web\/img\/[0-9a-f]{20}|files\/[A-Za-z0-9_-]{4,64}\/preview)$/;
const PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9eE+\-., ]+$/;
// controls and direction overrides that hide or reorder text (the server strips them too)
// eslint-disable-next-line no-control-regex
const BAD = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\u2028\u2029\ufeff]/g;

export class SpecRefused extends Error {}

export const text = (v, max = 600) => (typeof v === 'string' ? v.replace(BAD, '').slice(0, max) : '');
const line = (v, max = 120) => text(v, max).replace(/\s+/g, ' ').trim();
const pick = (v, list, dflt) => (list.includes(v) ? v : dflt);
const num = (v, lo, hi, dflt) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; };
const ident = (v) => (typeof v === 'string' && ID.test(v) ? v : '');
const colour = (v) => (typeof v === 'string' && (COLOUR_TOKENS.includes(v) || HEX.test(v)) ? v : null);
export const imageRoad = (v) => (typeof v === 'string' && IMG_ROAD.test(v) ? v : '');

/** Path data: only path commands and numbers (no references, no url(), no entities). */
export const pathData = (v) => (typeof v === 'string' && v.length <= 4000 && PATH.test(v) ? v : '');

/** Give every part a unique short id (the server does the same: ids are never left to chance). */
function named(items, prefix) {
  const used = new Set(items.map((i) => i.id).filter(Boolean)); const seen = new Set();
  items.forEach((item, n) => {
    if (!item.id || seen.has(item.id)) { let name = `${prefix}${n + 1}`; while (used.has(name)) name += 'x'; item.id = name; used.add(name); }
    seen.add(item.id);
  });
}

function shape(raw, notes) {
  if (!raw || !SHAPES.includes(raw.kind)) return null;
  const base = {
    kind: raw.kind, id: ident(raw.id), label: line(raw.label, 60), fill: colour(raw.fill), stroke: colour(raw.stroke),
    stroke_width: num(raw.stroke_width, 0, 20, 2), opacity: num(raw.opacity, 0, 1, 1),
    tx: num(raw.tx, -2000, 2000, 0), ty: num(raw.ty, -2000, 2000, 0), rot: num(raw.rot, -360, 360, 0), scale: num(raw.scale, 0.05, 20, 1),
  };
  const n = (k, lo = -2000, hi = 2000) => num(raw[k], lo, hi, 0);
  switch (raw.kind) {
    case 'rect': return { ...base, x: n('x'), y: n('y'), w: n('w', 0, 2000), h: n('h', 0, 2000), rx: n('rx', 0, 500) };
    case 'circle': return { ...base, cx: n('cx'), cy: n('cy'), r: n('r', 0, 1000) };
    case 'ellipse': return { ...base, cx: n('cx'), cy: n('cy'), rx: n('rx', 0, 1000), ry: n('ry', 0, 1000) };
    case 'line': case 'arrow': return { ...base, x1: n('x1'), y1: n('y1'), x2: n('x2'), y2: n('y2') };
    case 'path': { const d = pathData(raw.d); if (!d) { notes.push('a drawing path was refused'); return null; } return { ...base, d }; }
    case 'polygon': {
      const points = (Array.isArray(raw.points) ? raw.points : []).slice(0, 64).map((p) => [num(p?.[0], -2000, 2000, 0), num(p?.[1], -2000, 2000, 0)]);
      return points.length >= 3 ? { ...base, points } : null;
    }
    case 'text': return { ...base, x: n('x'), y: n('y'), text: line(raw.text, 120), size: num(raw.size, 6, 96, 16), anchor: pick(raw.anchor, ['start', 'middle', 'end'], 'start') };
    default: {
      const children = (Array.isArray(raw.children) ? raw.children : []).slice(0, 40).map((c) => (c?.kind === 'group' ? null : shape(c, notes))).filter(Boolean);
      return children.length ? { ...base, children } : null;
    }
  }
}

function leaf(raw, notes, depth) {
  if (!raw || typeof raw !== 'object' || !BLOCK_TYPES.includes(raw.type)) { notes.push('an unknown block was left out'); return null; }
  const id = ident(raw.id);
  switch (raw.type) {
    case 'text': return { type: 'text', id, text: text(raw.text, 2000), tone: pick(raw.tone, TONES, 'normal'), mono: !!raw.mono };
    case 'heading': return { type: 'heading', id, text: line(raw.text, 120), level: num(raw.level, 1, 3, 2) };
    case 'image': {
      const src = imageRoad(raw.src);
      if (!src) { notes.push('a picture with an unknown address was left out'); return null; }
      const list = (v, max) => (Array.isArray(v) ? v : []).slice(0, max);
      const marks = list(raw.marks, 12).map((m) => ({
        id: ident(m?.id), x: num(m?.x, 0, 1, 0), y: num(m?.y, 0, 1, 0), w: num(m?.w, 0, 1, 0.1), h: num(m?.h, 0, 1, 0.1), label: line(m?.label, 60), shape: pick(m?.shape, ['rect', 'circle'], 'rect'),
      }));
      const callouts = list(raw.callouts, 12).map((c) => ({ id: ident(c?.id), x: num(c?.x, 0, 1, 0), y: num(c?.y, 0, 1, 0), label: line(c?.label, 60), text: line(c?.text, 120) })).filter((c) => c.label);
      const arrows = list(raw.arrows, 12).map((a) => ({ id: ident(a?.id), x1: num(a?.x1, 0, 1, 0), y1: num(a?.y1, 0, 1, 0), x2: num(a?.x2, 0, 1, 0), y2: num(a?.y2, 0, 1, 0), label: line(a?.label, 60) }));
      named(marks, 'm'); named(callouts, 'c'); named(arrows, 'a');
      return { type: 'image', id, src, alt: line(raw.alt, 200), caption: line(raw.caption, 200), credit: line(raw.credit, 120), marks, callouts, arrows };
    }
    case 'diagram': return {
      type: 'diagram', id, source: text(raw.source, 6000), title: line(raw.title, 120), svg: typeof raw.svg === 'string' ? raw.svg.slice(0, 400000) : '',
      nodes: (Array.isArray(raw.nodes) ? raw.nodes : []).slice(0, 80).map((x) => ({ id: line(x?.id, 60), label: line(x?.label, 120) })).filter((x) => x.id),
      edges: (Array.isArray(raw.edges) ? raw.edges : []).slice(0, 120).map((e) => line(e, 120)), error: line(raw.error, 200),
    };
    case 'log': return {
      type: 'log', id, source: line(raw.source, 80), omitted: num(raw.omitted, 0, 1e7, 0),
      entries: (Array.isArray(raw.entries) ? raw.entries : []).slice(-MAX_ENTRIES).map((e) => ({ ts: line(e?.ts, 40), level: pick(e?.level, LEVELS, 'info'), text: text(e?.text, 600), detail: text(e?.detail, 4000), source: line(e?.source, 60) })),
    };
    case 'table': {
      const columns = (Array.isArray(raw.columns) ? raw.columns : []).slice(0, 8).map((c) => line(c, 60));
      const rows = (Array.isArray(raw.rows) ? raw.rows : []).slice(0, 60).map((r) => columns.map((_, i) => line(Array.isArray(r) ? r[i] : '', 200)));
      return { type: 'table', id, columns, rows };
    }
    case 'stats': {
      const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, 8).map((s) => ({ label: line(s?.label, 40), value: line(s?.value, 40), note: line(s?.note, 80) })).filter((s) => s.label || s.value);
      return items.length ? { type: 'stats', id, items } : null;
    }
    case 'buttons': {
      const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, 8)
        .filter((b) => b && ACTIONS.includes(b.action) && line(b.label, 40))
        .map((b) => ({ id: ident(b.id), label: line(b.label, 40), action: b.action, target: ident(b.target) || (b.target === 'first' || b.target === 'last' ? b.target : '') }));
      return items.length ? { type: 'buttons', id, items } : null;
    }
    case 'drawing': {
      const shapes = (Array.isArray(raw.shapes) ? raw.shapes : []).slice(0, 200).map((s) => shape(s, notes)).filter(Boolean);
      const animations = (Array.isArray(raw.animations) ? raw.animations : []).slice(0, 40).map((a) => ({
        target: ident(a?.target), property: pick(a?.property, PROPS, 'opacity'), duration_ms: num(a?.duration_ms, 100, 20000, 1200), delay_ms: num(a?.delay_ms, 0, 10000, 0),
        iterations: num(a?.iterations, 1, 50, 1), loop: !!a?.loop, easing: pick(a?.easing, EASINGS, 'ease-in-out'), trigger: pick(a?.trigger, TRIGGERS, 'load'),
        keyframes: (Array.isArray(a?.keyframes) ? a.keyframes : []).slice(0, 12).map((k) => ({ at: num(k?.at, 0, 1, 0), value: num(k?.value, -5000, 5000, 0) })),
      })).filter((a) => a.target && a.keyframes.length >= 2);
      const under = imageRoad(raw.under);
      return { type: 'drawing', id, width: num(raw.width, 100, 1000, 400), height: num(raw.height, 100, 1000, 300), background: colour(raw.background), under, shapes, animations, caption: line(raw.caption, 200) };
    }
    case 'ui': {
      const elements = (Array.isArray(raw.elements) ? raw.elements : []).slice(0, 80).filter((e) => e && UI_KINDS.includes(e.kind)).map((e) => ({
        id: ident(e.id), kind: e.kind, x: num(e.x, 0, 1000, 0), y: num(e.y, 0, 1000, 0), w: num(e.w, 4, 1000, 40), h: num(e.h, 4, 1000, 20),
        label: line(e.label, 60), text: line(e.text, 120), note: line(e.note, 120), tone: pick(e.tone, UI_TONES, 'normal'),
      }));
      if (!elements.length) return null;
      named(elements, 'e');
      return { type: 'ui', id, width: num(raw.width, 200, 1000, 480), height: num(raw.height, 160, 900, 360), title: line(raw.title, 80), elements, caption: line(raw.caption, 200) };
    }
    case 'tree': {
      const entries = (Array.isArray(raw.entries) ? raw.entries : []).slice(0, 120).map((e) => ({ id: ident(e?.id), path: line(e?.path, 200), note: line(e?.note, 120), tone: pick(e?.tone, TONES, 'normal') })).filter((e) => e.path);
      if (!entries.length) return null;
      named(entries, 't');
      return { type: 'tree', id, root: line(raw.root, 60), entries, caption: line(raw.caption, 200) };
    }
    case 'compare': {
      if (depth > 0) { notes.push('a comparison inside another block was left out'); return null; }
      const sides = (Array.isArray(raw.sides) ? raw.sides : []).slice(0, 3).map((s) => ({
        id: ident(s?.id), title: line(s?.title, 60), tag: line(s?.tag, 40), summary: line(s?.summary, 120), verdict: line(s?.verdict, 80),
        points: (Array.isArray(s?.points) ? s.points : []).slice(0, 8).map((p) => ({ text: line(p?.text, 120), tone: pick(p?.tone, POINT_TONES, 'neutral') })).filter((p) => p.text),
        body: (Array.isArray(s?.body) ? s.body : []).slice(0, 3).map((b) => (b?.type === 'reveal' || b?.type === 'compare' ? null : leaf(b, notes, depth + 1))).filter(Boolean),
      })).filter((s) => s.title);
      if (sides.length < 2) return null;
      named(sides, 's');
      return { type: 'compare', id, sides, caption: line(raw.caption, 200) };
    }
    default: {
      if (depth > 0) { notes.push('a cover inside a cover was left out'); return null; }
      const kids = (list, max) => (Array.isArray(list) ? list : []).slice(0, max).map((b) => (b?.type === 'reveal' ? null : leaf(b, notes, depth + 1))).filter(Boolean);
      const inside = kids(raw.inside, 12);
      if (!inside.length) return null;
      return { type: 'reveal', id, label: line(raw.label, 40) || 'Open', cover: kids(raw.cover, 6), inside, open: !!raw.open, pop: pick(raw.pop, EFFECTS, null) };
    }
  }
}

export function guard(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.blocks)) throw new SpecRefused('that is not a card');
  const notes = [];
  const blocks = raw.blocks.slice(0, MAX_BLOCKS).map((b) => leaf(b, notes, 0)).filter(Boolean);
  if (!blocks.length) throw new SpecRefused('the card has nothing to show');
  const steps = (Array.isArray(raw.steps) ? raw.steps : []).slice(0, 12).map((s) => ({
    label: line(s?.label, 80), cue: Number.isInteger(s?.cue) ? s.cue : null, block: ident(s?.block), reveal: ident(s?.reveal), focus: line(s?.focus, 60),
  }));
  const spec = {
    title: line(raw.title, 80) || 'Card', subtitle: line(raw.subtitle, 120), kind: pick(raw.kind, KINDS, 'card'), size: pick(raw.size, SIZES, 'medium'),
    accent: pick(raw.accent, ACCENTS, 'ai'), zone: pick(raw.zone, ZONES, 'auto'), blocks, steps,
  };
  return { spec, notes };
}

/** Every block, depth first, including those inside a cover. */
export function* walk(blocks) {
  for (const b of blocks) {
    yield b;
    if (b.type === 'reveal') { yield* walk(b.cover); yield* walk(b.inside); }
    else if (b.type === 'compare') for (const s of b.sides) yield* walk(s.body);
  }
}
