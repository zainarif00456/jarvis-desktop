// Development Mode on screen: a voice-driven IDE over the stage. Everything here also happens by
// voice (the server's dev router and dev.* tools); the panes only SHOW it, and the owner may click.
//
//   tree | code / diff / explain | agents / browser / QA        (wide)
//   terminal across the bottom, a typed-command bar under it
//   one pane at a time with a strip of tabs                       (phone)
//
// Loaded on the first dev_* message, so a failure here can never break the normal page.
import { el } from '../util.js';
import { TreePane } from './tree.js';
import { CodePane } from './code.js';
import { DiffPane } from './diff.js';
import { AgentPane } from './agent.js';
import { BrowserPane } from './browser.js';
import { QaPane } from './qa.js';
import { ExplainPane } from './explain.js';

const CENTER = ['code', 'diff', 'explain'];
const RIGHT = ['agent', 'browser', 'qa'];
const TITLE = { tree: 'Files', code: 'Code', diff: 'Changes', explain: 'Explain', agent: 'Agents', browser: 'Browser', qa: 'QA', terminal: 'Terminal' };
const compact = () => window.matchMedia('(max-width: 760px)').matches;

export class DevUI {
  constructor({ send, toast, terminals }) {
    this.send = send; this.toast = toast; this.terminals = terminals;
    this.state = { active: false }; this.front = 'code'; this.centerFront = 'code'; this.rightFront = 'agent'; this.shown = new Set();
    const open = (path, line) => this.openFile(path, line, 'owner');
    this.tree = new TreePane({ onOpen: open });
    this.code = new CodePane({ onView: (path, line) => this.report(path, line) });
    this.diff = new DiffPane({ onOpen: open });
    this.agent = new AgentPane({ onOpen: open });
    this.browser = new BrowserPane({ send });
    this.qa = new QaPane();
    this.explain = new ExplainPane();
    this.panes = { tree: this.tree.el, code: this.code.el, diff: this.diff.el, explain: this.explain.el, agent: this.agent.el, browser: this.browser.el, qa: this.qa.el };
    this.termHost = el('div', { class: 'dv-termhost' }, el('p', { class: 'dv-empty', text: 'Terminal' }));
    this.panes.terminal = this.termHost;
    this.build();
  }

  build() {
    this.head = el('header', { class: 'dv-head' });
    this.tabsC = el('nav', { class: 'dv-tabs', 'aria-label': 'Code panes' });
    this.tabsR = el('nav', { class: 'dv-tabs', 'aria-label': 'Side panes' });
    this.slotL = el('aside', { class: 'dv-slot dv-left' }, this.tree.el);
    this.slotC = el('main', { class: 'dv-slot dv-center' }, this.tabsC, this.code.el, this.diff.el, this.explain.el);
    this.slotR = el('aside', { class: 'dv-slot dv-right' }, this.tabsR, this.agent.el, this.browser.el, this.qa.el);
    this.slotT = el('footer', { class: 'dv-slot dv-term' }, this.termHost);
    this.strip = el('nav', { class: 'dv-strip', 'aria-label': 'Panes' });
    const input = el('input', { class: 'dv-cmdline', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'send', placeholder: 'Type what you would say: open the auth middleware · run the tests · undo that', 'aria-label': 'Command' });
    this.cmd = el('form', { class: 'dv-cmd', onsubmit: (e) => { e.preventDefault(); const t = input.value.trim(); if (t) { this.send({ type: 'user_message', text: t }); input.value = ''; } } }, input);
    this.root = el('section', { id: 'dev-ide', class: 'dev', hidden: true, 'aria-label': 'Development Mode' }, this.head, this.strip, el('div', { class: 'dv-body' }, this.slotL, this.slotC, this.slotR), this.slotT, this.cmd);
    document.body.append(this.root);
    window.matchMedia('(max-width: 760px)').addEventListener('change', () => this.layout());
  }

  // ---- state ------------------------------------------------------------------------------------
  async apply(dev) {
    const was = this.state.active;
    this.state = dev;
    this.root.hidden = !dev.active;
    document.body.classList.toggle('dev-on', !!dev.active);
    if (!dev.active) { this.browser.setVisible(false); if (was) this.endTerminal(); return; }
    const s = dev.session;
    const checkpoints = dev.checkpoints.length;
    this.head.replaceChildren(...[
      el('span', { class: 'dv-dot', title: 'Development Mode' }), el('b', { class: 'dv-mode', text: 'DEV MODE' }),
      el('span', { class: 'dv-proj', text: s.project }), el('span', { class: 'dv-branch', text: s.branch || '' }),
      el('span', { class: 'dv-chip', text: `${checkpoints} checkpoint${checkpoints === 1 ? '' : 's'}`, title: 'Undo points: "undo that"' }),
      s.handed_over ? el('span', { class: 'dv-chip warn', text: 'you are editing' }) : null,
      dev.browser?.native ? el('span', { class: 'dv-chip', text: 'desktop browser' }) : null,
      el('span', { class: 'dv-spacer' }),
      el('button', { type: 'button', class: 'dv-btn', text: 'Leave', onclick: () => this.send({ type: 'user_message', text: 'leave development mode' }) })].filter(Boolean));
    this.diff.setCheckpoints(dev.checkpoints);
    this.agent.state(dev);
    if (dev.qa) this.qa.show(dev.qa);
    if (dev.explain && !this.explain.data) this.explain.show(dev.explain);
    this.show(s.panes, s.pane);
    if (!was) { await this.tree.load().catch(() => {}); if (s.open_file) this.openFile(s.open_file, s.open_line, 'restore'); }
  }

  /** Which panes are on screen and which is in front. */
  show(panes, front) {
    this.shown = new Set(panes);
    if (front) {
      this.front = front;
      if (CENTER.includes(front)) this.centerFront = front;
      if (RIGHT.includes(front)) this.rightFront = front;
    }
    this.layout();
  }

  layout() {
    const isCompact = compact();
    const visible = (name) => {
      if (isCompact) return name === this.front;
      if (CENTER.includes(name)) return name === this.centerFront;
      if (RIGHT.includes(name)) return name === this.rightFront;
      return this.shown.has(name);   // tree, terminal
    };
    for (const [name, node] of Object.entries(this.panes)) node.hidden = !visible(name);
    this.slotL.hidden = !visible('tree');
    this.slotT.hidden = !visible('terminal');
    this.slotC.hidden = isCompact && !CENTER.includes(this.front);
    this.slotR.hidden = isCompact && !RIGHT.includes(this.front);
    this.root.dataset.compact = isCompact ? '1' : '';
    this.tabs(this.tabsC, CENTER, this.centerFront); this.tabs(this.tabsR, RIGHT, this.rightFront);
    this.strip.replaceChildren(...['tree', ...CENTER, ...RIGHT, 'terminal'].map((n) => el('button', { type: 'button', class: `dv-tab${n === this.front ? ' on' : ''}`, text: TITLE[n], onclick: () => this.pick(n) })));
    this.browser.setVisible(!this.root.hidden && !this.panes.browser.hidden && !this.slotR.hidden);
    if (visible('terminal')) this.ensureTerminal();
  }

  tabs(host, group, current) {
    host.replaceChildren(...group.map((n) => el('button', { type: 'button', class: `dv-tab${n === current ? ' on' : ''}`, text: TITLE[n], onclick: () => this.pick(n) })));
  }

  /** The owner clicked a tab: the same as saying "show the X". */
  pick(name) { this.show([...this.shown, name], name); this.send({ type: 'dev_ui', pane: name }); }

  // ---- messages ---------------------------------------------------------------------------------
  handle(m) {
    switch (m.type) {
      case 'dev_state': return this.apply(m.dev);
      case 'dev_pane': return this.show(m.panes, m.pane);
      case 'dev_focus': return this.focus(m);
      case 'dev_refresh': return this.refresh(m);
      case 'dev_event': return this.agent.event(m);
      case 'dev_diff': this.show([...this.shown, 'diff'], 'diff'); return this.diff.load(m.path);
      case 'dev_explain': this.explain.show(m.explain); return this.show([...this.shown, 'explain'], 'explain');
      case 'dev_explain_step': return this.explain.go(m.current);
      case 'qa_update': this.qa.show(m.qa); return undefined;
      case 'browser_frame': this.browser.frame(m); if (this.rightFront !== 'browser' && !this.browserSeen) { this.browserSeen = true; this.show([...this.shown, 'browser'], 'browser'); } return undefined;
      case 'browser_cmd': return this.browser.command(m);
      default: return undefined;
    }
  }

  async openFile(path, line = 0, by = 'jarvis') {
    const ok = await this.code.open(path, line);
    if (!ok) return;
    this.tree.reveal(path);
    if (by !== 'restore') this.show([...this.shown, 'code'], 'code');
  }

  focus(m) { return this.openFile(m.path, m.line || 0, m.by); }

  async refresh(m) {
    this.tree.refresh();
    if (this.front === 'diff' || !this.diff.files.length) this.diff.load();
    const paths = m.paths || [];
    if (this.code.path && (paths.includes(this.code.path) || !paths.length)) {
      if (this.code.follow && m.line && paths.includes(this.code.path)) await this.code.reload(m.line);
      else await this.code.reload();
    }
    if (this.code.follow && m.line && paths[0] && paths[0] !== this.code.path) await this.openFile(paths[0], m.line, 'friday');
  }

  report(path, line) {
    clearTimeout(this.reportTimer);
    this.reportTimer = setTimeout(() => this.send({ type: 'dev_ui', open_file: path, line, pane: this.front }), 400);
  }

  /** The terminal pane holds a terminal in the project folder, started the first time it is shown. */
  ensureTerminal() {
    if (this.termStarted || !this.terminals) return;
    this.termStarted = true;
    this.terminals.dockNext(this.termHost, (view) => { this.termView = view; });
    this.terminals.launch(this.state.session?.path || null);
  }

  /** Development Mode ended: its terminal goes with it. */
  endTerminal() {
    this.termView?.close();
    this.termView = null; this.termStarted = false;
    this.termHost.replaceChildren(el('p', { class: 'dv-empty', text: 'Terminal' }));
  }
}
