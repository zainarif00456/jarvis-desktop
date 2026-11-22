// The browser pane. On the desktop app it is the real native browser view (the shell draws it over
// this pane and drives it over the Chrome DevTools Protocol, see window.jarvisBrowser); anywhere else
// the server's headless Chromium is driven and this pane streams its screenshots, with a box on the
// element being acted on. Either way the server records the evidence; the page text is untrusted data.
import { el } from '../util.js';
import { evidenceUrl } from './api.js';

export const native = () => !!(window.jarvisBrowser && typeof window.jarvisBrowser.call === 'function');

export class BrowserPane {
  constructor({ send }) {
    this.send = send;
    this.url = el('span', { class: 'dv-url', text: 'about:blank' });
    this.tag = el('span', { class: 'dv-meta' });
    this.badges = el('span', { class: 'dv-badges' });
    this.caption = el('div', { class: 'dv-bcap', text: 'The browser opens here when I test a page.' });
    this.img = el('img', { class: 'dv-bshot', alt: 'What the browser shows', hidden: true });
    this.box = el('div', { class: 'dv-bbox', hidden: true });
    this.stage = el('div', { class: 'dv-bstage' }, this.img, this.box);
    this.el = el('div', { class: 'dv-browserpane' }, el('div', { class: 'dv-bar' }, this.url, this.tag, this.badges), this.stage, this.caption);
    this.visible = false;
    if (native()) {
      this.stage.classList.add('native');
      this.tag.textContent = 'desktop browser';
      new ResizeObserver(() => this.report()).observe(this.stage);
      window.addEventListener('resize', () => this.report());
      window.jarvisBrowser.onEvent?.((e) => { if (e.url) this.url.textContent = e.url; });
    }
  }

  /** The pane became visible or hidden: the native view follows it. */
  setVisible(on) {
    this.visible = on;
    this.report();
  }

  report() {
    if (!native()) return;
    const r = this.stage.getBoundingClientRect();
    const show = this.visible && r.width > 40 && r.height > 40;
    window.jarvisBrowser.setBounds(show ? { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } : null);
  }

  frame(m) {
    this.url.textContent = m.url || 'about:blank';
    this.tag.textContent = m.backend === 'desktop' ? 'desktop browser' : 'server browser';
    this.caption.textContent = m.action;
    this.badges.replaceChildren(...[
      m.console_errors ? el('i', { class: 'bad', text: `${m.console_errors} console error${m.console_errors > 1 ? 's' : ''}` }) : null,
      m.failed_requests ? el('i', { class: 'bad', text: `${m.failed_requests} failed request${m.failed_requests > 1 ? 's' : ''}` }) : null].filter(Boolean));
    if (native() || !m.shot) return;
    this.img.src = evidenceUrl(m.run, m.shot);
    this.img.hidden = false;
    this.img.onload = () => this.place(m.box);
  }

  place(box) {
    if (!box || !this.img.naturalWidth) { this.box.hidden = true; return; }
    const k = this.img.clientWidth / this.img.naturalWidth;
    const set = (p, v) => this.box.style.setProperty(p, `${v}px`);
    set('left', this.img.offsetLeft + box[0] * k); set('top', this.img.offsetTop + box[1] * k); set('width', box[2] * k); set('height', box[3] * k);
    this.box.hidden = false;
    setTimeout(() => { this.box.hidden = true; }, 1600);
  }

  /** The server asks this page to drive the native browser; answer over the socket. */
  async command(m) {
    if (!native()) { this.send({ type: 'browser_result', id: m.id, ok: false, error: 'this page has no native browser' }); return; }
    try {
      const data = await window.jarvisBrowser.call(m.op, m.args || {});
      this.send({ type: 'browser_result', id: m.id, ok: true, data: data ?? null });
    } catch (err) {
      this.send({ type: 'browser_result', id: m.id, ok: false, error: String(err?.message || err).slice(0, 500) });
    }
  }
}
