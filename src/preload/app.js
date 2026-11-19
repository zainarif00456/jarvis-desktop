'use strict';
// Runs in every window. On the Jarvis page (gateway origin): reads the mute button, performs hotkey/tray mute by
// clicking the real #s-mute button, and shows a thin "server unreachable" banner. It never touches page code.
const { ipcRenderer, contextBridge } = require('electron');

if (location.protocol === 'file:') {
  // Settings / first-run page: a small explicit API (the page itself is ours, not the server's).
  const inv = (c, ...a) => ipcRenderer.invoke(c, ...a);
  contextBridge.exposeInMainWorld('jd', {
    get: () => inv('settings:get'), test: (u) => inv('settings:test', u), save: (p) => inv('settings:save', p),
    pair: (o) => inv('settings:pair', o), forget: (u) => inv('settings:forget', u), openApp: () => inv('settings:open-app'),
    onStatus: (fn) => ipcRenderer.on('desktop:status', (_e, s) => fn(s)),
  });
} else {
  let btn = null, last = '';
  const report = () => {
    btn = document.getElementById('s-mute'); if (!btn) return;
    const s = { muted: btn.getAttribute('aria-pressed') === 'true', enabled: !btn.disabled && btn.offsetParent !== null };
    const k = JSON.stringify(s); if (k !== last) { last = k; ipcRenderer.send('desktop:mute-state', s); }
  };
  ipcRenderer.on('desktop:toggle-mute', () => {
    const b = document.getElementById('s-mute');
    if (!b) return ipcRenderer.send('desktop:mute-result', { done: false, reason: 'no mute button' });
    if (b.disabled || b.offsetParent === null) return ipcRenderer.send('desktop:mute-result', { done: false, reason: 'not in a call' });
    b.click();
    setTimeout(() => { report(); ipcRenderer.send('desktop:mute-result', { done: true, muted: b.getAttribute('aria-pressed') === 'true' }); }, 60);
  });

  let bar = null;
  const showBar = (st) => {
    const bad = st && st.state !== 'ok' && st.state !== 'unknown';
    const warn = st && st.state === 'ok' && st.versionMismatch;
    if (!bad && !warn) { if (bar) bar.style.display = 'none'; return; }
    if (!bar) {
      bar = document.createElement('div');
      Object.assign(bar.style, { position: 'fixed', left: '0', right: '0', top: '0', zIndex: '2147483647', padding: '6px 12px', font: '12px system-ui,sans-serif', textAlign: 'center', color: '#fff', cursor: 'pointer' });
      bar.title = 'Click to open Settings';
      bar.addEventListener('click', () => ipcRenderer.send('desktop:open-settings'));
      document.documentElement.appendChild(bar);
    }
    bar.style.display = 'block';
    bar.style.background = bad ? '#b42318' : '#9a6700';
    bar.textContent = bad ? 'Jarvis server unreachable. Reconnecting automatically. Click to edit the address.'
      : 'Server and desktop UI versions differ. Re-vendor the UI (see README) if something looks off.';
  };
  ipcRenderer.on('desktop:status', (_e, st) => showBar(st));
  window.addEventListener('DOMContentLoaded', () => {
    report();
    const t = document.getElementById('s-mute');
    if (t) new MutationObserver(report).observe(t, { attributes: true, attributeFilter: ['aria-pressed', 'disabled'] });
    ipcRenderer.invoke('desktop:status').then(showBar).catch(() => {});
  });
}
