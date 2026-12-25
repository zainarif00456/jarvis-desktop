'use strict';
// Runs the real preload against a stub page and records which tones each mute-button change plays.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('mute and unmute play different cues; call start and end stay silent', () => {
  const tones = [];
  const attrs = { 'aria-pressed': 'false' };
  const btn = { disabled: true, offsetParent: {}, getAttribute: (k) => attrs[k] };
  let change = null, ready = null;
  const node = () => ({ connect: (n) => n });
  class AudioContext {
    constructor() { this.currentTime = 0; this.destination = {}; }
    resume() {}
    createOscillator() { const f = { value: 0 }; return { ...node(), frequency: f, start: () => tones.push(f.value), stop() {} }; }
    createGain() { return { ...node(), gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }; }
  }
  const ipcRenderer = { sendSync: () => '', send() {}, on() {}, invoke: () => Promise.resolve(null) };
  const electron = { ipcRenderer, contextBridge: { exposeInMainWorld() {} }, webFrame: { executeJavaScript() {} } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'preload', 'app.js'), 'utf8'), {
    require: () => electron, location: { protocol: 'http:' }, AudioContext, setInterval() {}, setTimeout() {},
    window: { addEventListener: (ev, fn) => { if (ev === 'DOMContentLoaded') ready = fn; } },
    document: { getElementById: () => btn, documentElement: { setAttribute() {}, hasAttribute: () => false } },
    MutationObserver: class { constructor(fn) { this.fn = fn; } observe(t) { if (t === btn) change = this.fn; } },
  });
  ready();
  const set = (disabled, muted) => { btn.disabled = disabled; attrs['aria-pressed'] = String(muted); tones.length = 0; change(); return [...tones]; };
  assert.deepStrictEqual(set(false, false), [], 'call starts');
  const muted = set(false, true), live = set(false, false);
  assert.ok(muted.length === 2 && muted[0] > muted[1], 'mute falls');
  assert.ok(live.length === 2 && live[0] < live[1], 'unmute rises');
  set(false, true);
  assert.deepStrictEqual(set(true, false), [], 'call ends while muted');
});
