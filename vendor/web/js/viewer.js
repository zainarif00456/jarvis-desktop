// The file viewer: one hologram window that moves across every shared file. Swipe, scroll, arrow
// keys or the film strip; zoom and pan pictures; play video and sound; ask an agent about a file.

import { el, persona, fmtBytes, ago, shareFile, copyText } from './util.js';
import { HoloWindow, windows } from './holowin.js';
import { kindOf } from './holo.js';

const WIN_ID = 'viewer';
const SWIPE_PX = 60;
const WHEEL_GAP_MS = 220;
const ZOOM_MAX = 6;
// Where "zoom into the top left" looks: the centre of that part of the picture (0..1 of its size).
const REGIONS = {
  center: [0.5, 0.5], centre: [0.5, 0.5], middle: [0.5, 0.5], top: [0.5, 0.25], bottom: [0.5, 0.75], left: [0.25, 0.5], right: [0.75, 0.5],
  'top-left': [0.25, 0.25], 'top-right': [0.75, 0.25], 'bottom-left': [0.25, 0.75], 'bottom-right': [0.75, 0.75],
};
const url = (f) => `/api/files/${f.id}/download`;
const ext = (name) => (String(name).includes('.') ? String(name).split('.').pop().slice(0, 4).toUpperCase() : 'FILE');

const otherNode = (f, kind) => el('div', { class: 'fv-other' }, el('div', { class: 'glyph big', text: kind === 'pdf' ? 'PDF' : ext(f.name) }), el('a', { class: 'pill', href: url(f), target: '_blank', rel: 'noopener', text: kind === 'pdf' ? 'Open in a new tab' : 'Open' }));

// A PDF as a scrolling column of pages. The server draws each page (GET /api/files/{id}/pages/{n},
// MuPDF, cached); pages load only as they come near the view. No PDF code runs in the browser.
function documentNode(f, fallback) {
  const box = el('div', { class: 'fv-doc', tabindex: '0', 'aria-label': `${f.name}: document` }, el('div', { class: 'fv-doc-status', text: 'Reading the document…' }));
  fetch(`/api/files/${f.id}/pages`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then(({ pages }) => {
    if (!pages) throw new Error('empty');
    const width = Math.min(1600, Math.round(Math.max(640, window.innerWidth * 0.62) * Math.min(window.devicePixelRatio || 1, 2)));
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { const img = e.target; img.src = img.dataset.src; io.unobserve(img); }
    }, { root: box, rootMargin: '900px 0px' });
    const nodes = [];
    for (let i = 1; i <= pages; i++) {
      const img = el('img', { class: 'fv-page', alt: `Page ${i} of ${pages}`, decoding: 'async', draggable: 'false', dataset: { src: `/api/files/${f.id}/pages/${i}?width=${width}` } });
      img.addEventListener('load', () => img.classList.add('in'), { once: true });
      io.observe(img);
      nodes.push(el('figure', { class: 'fv-pg' }, img, el('figcaption', { text: `${i} / ${pages}` })));
    }
    box.replaceChildren(...nodes);
  }).catch(() => box.replaceWith(fallback()));
  return box;
}

export class FileViewer {
  /** `files()` returns the live list (newest first); `actions` = {toast, remove(f), ask(f, agent, q)} */
  constructor({ files, actions }) {
    this.files = files; this.actions = actions; this.win = null; this.index = 0; this.zoom = 1; this.pan = { x: 0, y: 0 };
    this.lastWheel = 0; this.current = null;
  }

  get list() { return this.files(); }

  open(file) {
    const list = this.list;
    if (!list.length) { this.actions.toast('No files yet.'); return; }
    const at = file ? list.findIndex((f) => f.id === file.id) : 0;
    this.index = at >= 0 ? at : 0;
    if (!this.win || this.win.closed) this.create();
    else { this.win.restore(); this.win.focus(); }
    this.show(0, true);
  }

  create() {
    const win = new HoloWindow({ id: WIN_ID, kind: 'file', title: 'FILES', width: 900, height: 620, minW: 360, minH: 300, onClose: () => { this.teardown(); this.win = null; } });
    this.win = win; win.extra = () => this.state();
    this.stage = el('div', { class: 'fv-stage', tabindex: '0' });
    this.prev = el('button', { type: 'button', class: 'fv-nav prev', 'aria-label': 'Previous file', onclick: () => this.go(-1) }, '‹');
    this.next = el('button', { type: 'button', class: 'fv-nav next', 'aria-label': 'Next file', onclick: () => this.go(1) }, '›');
    this.counter = el('span', { class: 'fv-count' });
    this.meta = el('div', { class: 'fv-meta' });
    this.actionsRow = el('div', { class: 'fv-actions' });
    this.askRow = el('div', { class: 'fv-ask', hidden: true });
    this.strip = el('div', { class: 'fv-strip', role: 'listbox', 'aria-label': 'All files' });
    this.zoomHud = el('div', { class: 'fv-zoom', hidden: true });
    win.body.replaceChildren(el('div', { class: 'fv' }, el('div', { class: 'fv-main' }, this.stage, this.prev, this.next, this.zoomHud, this.counter), el('div', { class: 'fv-info' }, this.meta, this.actionsRow), this.askRow, this.strip));
    this.bindStage();
    // full screen or a resize changes the picture's size: keep looking at the same part of it
    win.el.addEventListener('hw-resize', () => requestAnimationFrame(() => {
      this.stage.querySelector('.fv-focus')?.classList.remove('on');  // it framed the old layout
      if (this.zoom <= 1 || !this.focusPoint) return;
      const img = this.stage.querySelector('.fv-item:not(.out) .fv-img'); if (!img) return;
      this.pan = { x: -(this.focusPoint[0] - 0.5) * img.offsetWidth * this.zoom, y: -(this.focusPoint[1] - 0.5) * img.offsetHeight * this.zoom };
      this.applyZoom();
    }));
    this.keys = (e) => this.onKey(e);
    document.addEventListener('keydown', this.keys);
  }

  teardown() {
    document.removeEventListener('keydown', this.keys);
    this.stage?.querySelectorAll('video,audio').forEach((m) => m.pause());
  }

  /** The list changed (a file arrived or was cleared): keep looking at the same file if we can. */
  sync() {
    if (!this.win || this.win.closed) return;
    const list = this.list;
    if (!list.length) { this.win.close(); return; }
    const at = this.current ? list.findIndex((f) => f.id === this.current.id) : -1;
    if (at >= 0) { this.index = at; this.renderStrip(); this.updateChrome(); return; }
    this.index = Math.min(this.index, list.length - 1); this.show(0, true);
  }

  go(step) {
    const n = this.list.length; if (n < 2) return;
    const next = Math.max(0, Math.min(n - 1, this.index + step));
    if (next === this.index) { this.stage.classList.remove('bump'); void this.stage.offsetWidth; this.stage.classList.add('bump'); return; }
    this.index = next; this.show(step);
  }
  jump(i) { const step = Math.sign(i - this.index); this.index = i; this.show(step || 0); }

  // ---- showing one file
  show(dir, instant = false) {
    const f = this.list[this.index]; if (!f) return;
    this.current = f; this.zoom = 1; this.pan = { x: 0, y: 0 }; this.focusPoint = null;
    const item = this.renderItem(f);
    const olds = [...this.stage.querySelectorAll('.fv-item:not(.out)')]; // several, if swiped quickly
    const animate = !instant && dir && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const old of olds) {
      old.querySelectorAll('video,audio').forEach((m) => m.pause());
      if (animate) {
        old.classList.add('out', dir > 0 ? 'to-left' : 'to-right');
        old.addEventListener('animationend', () => old.remove(), { once: true }); setTimeout(() => old.remove(), 600);
      } else old.remove();
    }
    item.classList.add('in', !olds.length || !animate ? 'from-fade' : dir > 0 ? 'from-right' : 'from-left');
    this.stage.append(item);
    this.renderStrip(); this.updateChrome();
    this.askRow.hidden = true;
    this.win.setItem({ type: 'file', id: f.id, name: f.name, kind: kindOf(f) });
  }

  /** What Jarvis needs to know about this portal (js/screen.js). */
  state() {
    const f = this.current;
    return { item: f ? { type: 'file', id: f.id, name: f.name, kind: kindOf(f) } : null, zoom: Math.round(this.zoom * 100) / 100, index: this.index + 1, count: this.list.length };
  }

  /** Zoom for Jarvis: level 'in' | 'out' | 'reset' | a factor; region 'top-left'... or {x, y} (0..1). */
  zoomTo(level, region) {
    const img = this.stage?.querySelector('.fv-item:not(.out) .fv-img');
    if (!img) throw new Error('the file on screen is not a picture');
    let z = level === 'in' ? Math.max(this.zoom * 1.6, region ? 2.2 : 1.6) : level === 'out' ? this.zoom / 1.6 : level === 'reset' ? 1 : Number(level);
    if (!Number.isFinite(z)) throw new Error(`cannot zoom to ${level}`);
    z = Math.max(1, Math.min(ZOOM_MAX, z));
    let point = null;
    if (region) {
      point = typeof region === 'string' ? REGIONS[region.toLowerCase().replace(/[\s_]+/g, '-')] : [Number(region.x), Number(region.y)];
      if (!point || !point.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) throw new Error(`unknown part of the picture: ${JSON.stringify(region)}`);
    }
    const w = img.offsetWidth; const h = img.offsetHeight;
    if (point && z > 1) {
      this.focusPoint = point;
      const dx = (point[0] - 0.5) * w; const dy = (point[1] - 0.5) * h;
      this.pan = { x: -dx * z, y: -dy * z };
      this.markRegion(img, point, z);
    } else if (z === 1) { this.pan = { x: 0, y: 0 }; this.focusPoint = null; }
    else this.pan = { x: this.pan.x * (z / this.zoom), y: this.pan.y * (z / this.zoom) };
    img.classList.add('glide'); clearTimeout(this.glideTimer);
    this.glideTimer = setTimeout(() => img.classList.remove('glide'), 650);
    this.zoom = z; this.applyZoom();
    return `${Math.round(z * 100)}%`;
  }

  // brackets that briefly frame the part being zoomed into, so the owner sees where Jarvis went
  markRegion(img, point, z) {
    const box = this.stage.querySelector('.fv-focus') || this.stage.appendChild(el('i', { class: 'fv-focus', 'aria-hidden': 'true' }));
    const ir = img.getBoundingClientRect(); const sr = this.stage.getBoundingClientRect();
    const scale = ir.width / img.offsetWidth;   // the picture may already be zoomed
    const bw = (img.offsetWidth / z) * scale; const bh = (img.offsetHeight / z) * scale;
    const cx = ir.left - sr.left + point[0] * ir.width; const cy = ir.top - sr.top + point[1] * ir.height;
    box.style.setProperty('left', `${cx - bw / 2}px`); box.style.setProperty('top', `${cy - bh / 2}px`);
    box.style.setProperty('width', `${bw}px`); box.style.setProperty('height', `${bh}px`);
    box.classList.remove('on'); void box.offsetWidth; box.classList.add('on');
  }

  renderItem(f) {
    const kind = kindOf(f); let node;
    if (kind === 'image') node = el('img', { class: 'fv-img', src: url(f), alt: f.name, draggable: 'false' });
    else if (kind === 'video') node = el('video', { class: 'fv-video', src: url(f), controls: true, autoplay: true, loop: true, playsinline: true });
    else if (kind === 'audio') node = el('div', { class: 'fv-audio' }, el('div', { class: 'glyph big', text: '♪' }), el('audio', { src: url(f), controls: true, autoplay: true }));
    else if (kind === 'text') { node = el('pre', { class: 'fv-text', text: 'Loading…' }); fetch(`/api/files/${f.id}/preview`).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => { node.textContent = d.text; }).catch(() => { node.textContent = 'No preview for this file.'; }); }
    else if (kind === 'pdf') node = documentNode(f, () => otherNode(f, kind));
    else node = otherNode(f, kind);
    if (node.tagName === 'IMG') node.addEventListener('error', () => node.replaceWith(el('div', { class: 'fv-other' }, el('div', { class: 'glyph big', text: ext(f.name) }), el('p', { text: 'Could not load this image.' }))));
    return el('div', { class: 'fv-item', dataset: { kind } }, node);
  }

  updateChrome() {
    const f = this.current; if (!f) return; const n = this.list.length; const who = persona(f.owner);
    this.win.setTitle(f.name);
    this.win.setTags(el('span', { class: 'hw-tag', text: kindOf(f).toUpperCase() }));
    this.counter.textContent = `${this.index + 1} / ${n}`;
    this.prev.disabled = this.index === 0; this.next.disabled = this.index >= n - 1;
    this.meta.replaceChildren(el('b', { text: f.name }), el('span', { text: `${f.description && f.owner !== 'friday' && f.owner !== 'edith' && f.owner !== 'veronica' ? f.description : who.name} · ${fmtBytes(f.size)} · ${ago(f.created_at)}` }));
    const kind = kindOf(f); const buttons = [
      el('a', { class: 'fv-b', href: url(f), download: f.name }, 'Download'),
      kind === 'text' ? el('button', { type: 'button', class: 'fv-b', text: 'Copy', onclick: async () => { const r = await fetch(`/api/files/${f.id}/preview`); const ok = r.ok && (await copyText((await r.json()).text)); this.actions.toast(ok ? `Copied ${f.name}` : 'Could not copy'); } }) : null,
      navigator.share ? el('button', { type: 'button', class: 'fv-b', text: 'Share', onclick: async () => { if (!(await shareFile(url(f), f.name, f.mime))) this.actions.toast('Sharing is not available here'); } }) : null,
      ['image', 'video', 'audio', 'text', 'pdf'].includes(kind) ? el('button', { type: 'button', class: 'fv-b hot', text: 'Ask an agent…', onclick: () => this.toggleAsk() }) : null,
      el('button', { type: 'button', class: 'fv-b', text: 'Remove', title: 'Hide from the deck (kept on disk)', onclick: () => this.actions.remove(f) }),
    ].filter(Boolean);
    this.actionsRow.replaceChildren(...buttons);
  }

  toggleAsk() {
    if (!this.askRow.hidden) { this.askRow.hidden = true; return; }
    const agent = el('select', { 'aria-label': 'Agent' }, el('option', { value: 'Friday', text: 'Friday' }), el('option', { value: 'Veronica', text: 'Veronica' }), el('option', { value: 'EDITH', text: 'EDITH' }));
    const q = el('input', { type: 'text', maxlength: '300', placeholder: kindOf(this.current) === 'image' ? 'What is in this picture?' : 'What do you want to know?', 'aria-label': 'Question' });
    const send = () => { const text = q.value.trim() || 'Describe what this is.'; this.actions.ask(this.current, agent.value, text); this.askRow.hidden = true; };
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
    this.askRow.replaceChildren(agent, q, el('button', { type: 'button', class: 'fv-b hot', text: 'Send', onclick: send }));
    this.askRow.hidden = false; q.focus();
  }

  renderStrip() {
    const list = this.list;
    this.strip.replaceChildren(...list.map((f, i) => {
      const kind = kindOf(f); const who = persona(f.owner);
      const thumb = kind === 'image' ? el('img', { src: url(f), alt: '', loading: 'lazy', draggable: 'false' }) : el('span', { class: 'fv-glyph', text: kind === 'video' ? '▶' : kind === 'audio' ? '♪' : ext(f.name) });
      return el('button', { type: 'button', role: 'option', class: `fv-th${i === this.index ? ' on' : ''}`, 'aria-selected': String(i === this.index), 'aria-label': f.name, title: f.name, style: `--c:${who.color}`, onclick: () => this.jump(i) }, thumb);
    }));
    this.strip.children[this.index]?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }

  // ---- gestures
  bindStage() {
    const stage = this.stage; let drag = null;
    stage.addEventListener('pointerdown', (e) => {
      if (e.target.closest('video,audio,a,button,input,pre,.fv-doc')) return;   // these scroll or play: no swipe
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, px: this.pan.x, py: this.pan.y, moved: false }; stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x; const dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
      if (this.zoom > 1) { this.pan = { x: drag.px + dx, y: drag.py + dy }; this.focusPoint = null; this.applyZoom(); } else if (drag.moved) { const item = stage.querySelector('.fv-item:not(.out)'); item?.style.setProperty('transform', `translateX(${dx}px)`); item?.style.setProperty('opacity', String(1 - Math.min(Math.abs(dx) / 500, 0.6))); }
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return; const d = drag; drag = null;
      const item = stage.querySelector('.fv-item:not(.out)'); item?.style.removeProperty('transform'); item?.style.removeProperty('opacity');
      if (this.zoom === 1 && d.moved) { const dx = e.clientX - d.x; if (Math.abs(dx) > SWIPE_PX) this.go(dx < 0 ? 1 : -1); }
    };
    stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
    stage.addEventListener('wheel', (e) => {
      const img = stage.querySelector('.fv-img'); if (e.target.closest('pre,.fv-doc')) return;
      e.preventDefault();
      if (img && (e.ctrlKey || this.zoom > 1)) { this.setZoom(this.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); return; }
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; const now = performance.now();
      if (Math.abs(d) < 4 || now - this.lastWheel < WHEEL_GAP_MS) return;
      this.lastWheel = now; this.go(d > 0 ? 1 : -1);
    }, { passive: false });
    stage.addEventListener('dblclick', (e) => { if (e.target.closest('.fv-img')) this.setZoom(this.zoom > 1 ? 1 : 2.5); });
    // two-finger pinch on touch screens
    const pts = new Map(); let base = 0; let startZoom = 1;
    stage.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, e); if (pts.size === 2) { const [a, b] = [...pts.values()]; base = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); startZoom = this.zoom; } });
    stage.addEventListener('pointermove', (e) => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e); if (pts.size === 2 && base) { const [a, b] = [...pts.values()]; this.setZoom(startZoom * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / base); } });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) base = 0; };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  }
  setZoom(z) {
    this.zoom = Math.max(1, Math.min(ZOOM_MAX, z)); if (this.zoom === 1) this.pan = { x: 0, y: 0 };
    this.applyZoom();
  }
  applyZoom() {
    const img = this.stage.querySelector('.fv-item:not(.out) .fv-img'); if (!img) return;
    img.style.setProperty('transform', `translate(${this.pan.x}px, ${this.pan.y}px) scale(${this.zoom})`);
    img.classList.toggle('zoomed', this.zoom > 1);
    this.zoomHud.hidden = this.zoom === 1; this.zoomHud.textContent = `${Math.round(this.zoom * 100)}%`;
    windows.changed(this.win, 'zoom');
  }

  onKey(e) {
    if (windows.top() !== this.win || e.ctrlKey || e.metaKey || e.altKey) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); this.go(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); this.go(-1); }
    else if (e.key === 'Home') this.jump(0);
    else if (e.key === 'End') this.jump(this.list.length - 1);
    else if (e.key === '+' || e.key === '=') this.setZoom(this.zoom * 1.3);
    else if (e.key === '-') this.setZoom(this.zoom / 1.3);
    else if (e.key === '0') this.setZoom(1);
  }
}
