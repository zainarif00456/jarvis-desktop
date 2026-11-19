'use strict';
const { app, BrowserWindow, Menu, Tray, globalShortcut, ipcMain, session, shell, safeStorage, Notification, nativeImage, systemPreferences, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Store, normalizeBaseUrl } = require('./store');
const { createGateway } = require('./gateway');
const { probe, pair } = require('./server-probe');

const ROOT = path.join(__dirname, '..', '..');
const UI = path.join(ROOT, 'src', 'ui');
const WEB = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(ROOT, 'vendor', 'web');
const MANIFEST = (() => { try { return JSON.parse(fs.readFileSync(app.isPackaged ? path.join(process.resourcesPath, 'manifest.json') : path.join(ROOT, 'vendor', 'manifest.json'), 'utf8')); } catch { return {}; } })();
const ICON = path.join(ROOT, 'build', 'icon.png');

if (process.env.JARVIS_DESKTOP_USERDATA) app.setPath('userData', process.env.JARVIS_DESKTOP_USERDATA);
app.setName('Jarvis Desktop');
// Wayland: ask the xdg-desktop-portal for global shortcuts (inferred to work on recent compositors; not verified here).
if (process.platform === 'linux' && (process.env.XDG_SESSION_TYPE === 'wayland' || process.env.WAYLAND_DISPLAY)) {
  app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal');
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
}
// Software GL for headless / VM runs (set JARVIS_DESKTOP_SWGL=1). Real GPUs are used by default.
if (process.env.JARVIS_DESKTOP_SWGL) { app.commandLine.appendSwitch('use-gl', 'angle'); app.commandLine.appendSwitch('use-angle', 'swiftshader'); app.commandLine.appendSwitch('enable-unsafe-swiftshader'); }

let store, gateway, win, tray, quitting = false, hotkeyState = { registered: false, accelerator: null, error: null };
let serverStatus = { state: 'unknown' }, callMuted = { muted: false, enabled: false }, healthTimer = null, logStream = null;

function log(...a) {
  const line = `${new Date().toISOString()} ${a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}`;
  console.log(line);
  try { logStream?.write(line + '\n'); } catch { /* ignore */ }
}
const onGateway = (wc) => { try { return new URL(wc.getURL()).origin === gateway.url; } catch { return false; } };

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.on('second-instance', () => { if (store && gateway) showWindow(); });

// ------------------------------------------------------------------ window
const SETTINGS_URL = () => require('url').pathToFileURL(path.join(UI, 'settings.html')).href;
// Navigation limits for EVERY web contents (main window and any popup): gateway origin or our own settings page only;
// anything else is handed to the system browser (http/https) or dropped. No <webview> ever.
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-navigate', (e, url) => {
    let u; try { u = new URL(url); } catch { e.preventDefault(); return; }
    if (u.origin === gateway?.url) return;
    if (u.protocol === 'file:' && url.split(/[?#]/)[0] === SETTINGS_URL()) return;
    e.preventDefault();
    if (/^https?:$/.test(u.protocol)) shell.openExternal(url);
  });
  wc.on('will-attach-webview', (e) => e.preventDefault());
});
// Settings IPC is only for our own file:// settings page.
const fromSettings = (e) => { try { return e.senderFrame.url.split(/[?#]/)[0] === SETTINGS_URL(); } catch { return false; } };

function createWindow(hidden) {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 720, minHeight: 520, show: false, backgroundColor: '#010509', title: 'Jarvis',
    icon: ICON, autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(ROOT, 'src', 'preload', 'app.js'), contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false,   // a call keeps its timers and audio when the window is hidden to the tray
      spellcheck: false,
    },
  });
  win.setAlwaysOnTop(!!store.get('alwaysOnTop'));
  win.once('ready-to-show', () => { if (!hidden) win.show(); });
  win.on('close', (e) => {
    if (!quitting && store.get('closeToTray') && tray) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      if (u.origin === gateway.url) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, backgroundColor: '#010509', webPreferences: { preload: path.join(ROOT, 'src', 'preload', 'app.js'), sandbox: true, contextIsolation: true } } };
      if (u.protocol === 'http:' || u.protocol === 'https:') shell.openExternal(url);
    } catch { /* ignore */ }
    return { action: 'deny' };
  });
  win.webContents.on('render-process-gone', (_e, d) => log('renderer gone', d));
  win.webContents.on('console-message', (e) => { if (process.env.JARVIS_DESKTOP_DEBUG) log('[renderer]', e.message ?? e); });
  win.webContents.on('did-fail-load', (_e, code, desc, url) => log('did-fail-load', code, desc, url));
  buildMenu();
}
function showWindow() {
  if (!win) createWindow(false);
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
function loadSettings(reason) {
  const q = new URLSearchParams(); if (reason) q.set('reason', reason);
  if (!win) createWindow(false);
  win.loadFile(path.join(UI, 'settings.html'), { search: q.toString() });
}
async function loadApp() {
  const base = store.get('baseUrl');
  const st = await probe(base, store.getToken());
  setStatus(st);
  if (st.state !== 'ok') { loadSettings(st.state); return; }
  win.loadURL(gateway.url + '/');
}
function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Jarvis', submenu: [
      { label: 'Settings…', accelerator: 'CommandOrControl+,', click: () => { showWindow(); loadSettings(); } },
      { label: 'Reload', accelerator: 'CommandOrControl+R', click: () => { if (onGateway(win.webContents)) win.webContents.reload(); else loadApp(); } },
      { label: 'Always on top', type: 'checkbox', checked: !!store.get('alwaysOnTop'), click: (mi) => applySettings({ alwaysOnTop: mi.checked }) },
      { label: 'Developer tools', accelerator: 'CommandOrControl+Shift+I', click: () => win?.webContents.toggleDevTools() },
      { type: 'separator' },
      { label: 'Quit', accelerator: 'CommandOrControl+Q', click: () => quit() },
    ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }] },
  ]));
}
function quit() { quitting = true; app.quit(); }

// ------------------------------------------------------------------ tray + hotkey
function buildTray() {
  try {
    const img = nativeImage.createFromPath(path.join(ROOT, 'build', 'tray.png'));
    tray = new Tray(img.isEmpty() ? nativeImage.createFromPath(ICON).resize({ width: 22, height: 22 }) : img);
  } catch (e) { log('tray unavailable', e.message); tray = null; return; }
  tray.setToolTip('Jarvis Desktop');
  tray.on('click', () => { if (win?.isVisible() && win.isFocused()) win.hide(); else showWindow(); });
  refreshTray();
}
function refreshTray() {
  if (!tray) return;
  const connected = serverStatus.state === 'ok';
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: win?.isVisible() ? 'Hide Jarvis' : 'Show Jarvis', click: () => { if (win?.isVisible()) win.hide(); else showWindow(); } },
    { label: callMuted.muted ? 'Unmute microphone' : 'Mute microphone', enabled: callMuted.enabled, click: () => toggleMute('tray') },
    { label: 'Always on top', type: 'checkbox', checked: !!store.get('alwaysOnTop'), click: (mi) => applySettings({ alwaysOnTop: mi.checked }) },
    { type: 'separator' },
    { label: connected ? `Server: connected${serverStatus.version ? ' (v' + serverStatus.version + ')' : ''}` : `Server: ${serverStatus.state}`, enabled: false },
    { label: 'Settings…', click: () => { showWindow(); loadSettings(); } },
    { type: 'separator' },
    { label: 'Quit', click: () => quit() },
  ]));
  tray.setToolTip(`Jarvis Desktop${callMuted.enabled ? (callMuted.muted ? ' (muted)' : ' (listening)') : ''}`);
}
function toggleMute(source) {
  const wc = win?.webContents;
  if (!wc || wc.isDestroyed() || !onGateway(wc)) { log('mute ignored: Jarvis is not open', source); return; }
  log('mute toggle requested', source);
  wc.send('desktop:toggle-mute');
}
function registerHotkey() {
  globalShortcut.unregisterAll();
  const accel = store.get('hotkey');
  hotkeyState = { registered: false, accelerator: accel, error: null };
  if (!accel) return;
  try {
    hotkeyState.registered = globalShortcut.register(accel, () => { log('hotkey fired', accel); toggleMute('hotkey'); });
    if (!hotkeyState.registered) hotkeyState.error = 'Could not register (in use by another app, or this desktop does not allow global shortcuts, e.g. Wayland without portal support). The tray menu still works.';
  } catch (e) { hotkeyState.error = `Invalid shortcut: ${e.message}`; }
  log('hotkey', hotkeyState);
}

// ------------------------------------------------------------------ settings
function applySettings(patch) {
  const prev = store.all();
  store.set(patch);
  if ('alwaysOnTop' in patch) { win?.setAlwaysOnTop(!!patch.alwaysOnTop); buildMenu(); }
  if ('hotkey' in patch) registerHotkey();
  if ('startOnLogin' in patch) {
    try { setAutostart(!!patch.startOnLogin); } catch (e) { log('login item failed', e.message); }
  }
  refreshTray();
  return prev;
}
// Electron's login-item API does nothing on Linux, so write an XDG autostart entry there.
function setAutostart(on) {
  if (process.platform !== 'linux') return app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
  const f = path.join(os.homedir(), '.config', 'autostart', 'jarvis-desktop.desktop');
  if (!on) { fs.rmSync(f, { force: true }); return; }
  const exe = process.env.APPIMAGE || process.execPath;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `[Desktop Entry]\nType=Application\nName=Jarvis Desktop\nExec="${exe}" --hidden\nX-GNOME-Autostart-enabled=true\nTerminal=false\n`);
}
function publicSettings() {
  const base = store.get('baseUrl');
  return { ...store.all(), hasToken: store.hasToken(base), tokenBackend: store.backend(), hotkeyState, status: serverStatus,
    platform: process.platform, sessionType: process.env.XDG_SESSION_TYPE || null, appVersion: app.getVersion(),
    uiManifest: { serverVersion: MANIFEST.serverVersion || null, sourceCommit: MANIFEST.sourceCommit || null, syncedAt: MANIFEST.syncedAt || null } };
}
function setStatus(st) {
  const prevState = serverStatus.state;
  serverStatus = st;
  const mismatch = st.state === 'ok' && st.version && MANIFEST.serverVersion && st.version !== MANIFEST.serverVersion;
  serverStatus.versionMismatch = !!mismatch;
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('desktop:status', serverStatus);
  if (prevState !== st.state) { log('server status', st.state, st.detail || ''); refreshTray(); }
}
function startHealthLoop() {
  const tick = async () => {
    if (!store.get('configured')) return;
    setStatus(await probe(store.get('baseUrl'), store.getToken()));
  };
  healthTimer = setInterval(tick, 5000);
}

ipcMain.handle('settings:get', (e) => (fromSettings(e) ? publicSettings() : null));
ipcMain.handle('settings:test', async (e, url) => {
  if (!fromSettings(e)) return { state: 'invalid', detail: 'forbidden' };
  try { const base = normalizeBaseUrl(url); return { base, ...(await probe(base, store.getToken(base))) }; }
  catch (e) { return { state: 'invalid', detail: e.message }; }
});
ipcMain.handle('settings:save', (e, patch) => {
  if (!fromSettings(e)) return { ok: false, error: 'forbidden' };
  const clean = {};
  try {
    if ('baseUrl' in patch) clean.baseUrl = normalizeBaseUrl(patch.baseUrl);
    for (const k of ['alwaysOnTop', 'startOnLogin', 'closeToTray', 'notifications']) if (k in patch) clean[k] = !!patch[k];
    if ('hotkey' in patch) clean.hotkey = String(patch.hotkey || '').trim();
    clean.configured = true;
  } catch (e) { return { ok: false, error: e.message }; }
  applySettings(clean);
  return { ok: true, settings: publicSettings() };
});
ipcMain.handle('settings:pair', async (e, { baseUrl, code, name }) => {
  if (!fromSettings(e)) return { ok: false, error: 'forbidden' };
  let base; try { base = normalizeBaseUrl(baseUrl); } catch (e) { return { ok: false, error: e.message }; }
  const r = await pair(base, code, name || `Jarvis Desktop (${os.hostname()})`);
  if (r.ok) { store.setToken(r.token, base); log('paired with', base); return { ok: true }; }
  return r;
});
ipcMain.handle('settings:forget', (e, baseUrl) => { if (!fromSettings(e)) return null; try { store.clearToken(normalizeBaseUrl(baseUrl || store.get('baseUrl'))); } catch { store.clearToken(); } log('device token forgotten'); return publicSettings(); });
ipcMain.handle('settings:open-app', async (e) => { if (!fromSettings(e)) return { state: 'forbidden' }; await loadApp(); return { state: serverStatus.state }; });
ipcMain.on('desktop:mute-state', (e, s) => {
  if (!onGateway(e.sender)) return;
  callMuted = { muted: !!s.muted, enabled: !!s.enabled }; refreshTray();
});
ipcMain.on('desktop:mute-result', (_e, r) => {
  log('mute result', r);
  if (r.done && store.get('notifications') && Notification.isSupported() && !win?.isFocused()) new Notification({ title: 'Jarvis', body: r.muted ? 'Microphone muted' : 'Microphone live', silent: true }).show();
});
ipcMain.on('desktop:open-settings', (e) => { if (onGateway(e.sender)) loadSettings(); });
ipcMain.handle('desktop:status', () => serverStatus);

// ------------------------------------------------------------------ boot
app.whenReady().then(async () => {
  try { fs.mkdirSync(path.join(app.getPath('userData'), 'logs'), { recursive: true }); logStream = fs.createWriteStream(path.join(app.getPath('userData'), 'logs', 'main.log'), { flags: 'a' }); } catch { /* console only */ }
  store = new Store(app.getPath('userData'), safeStorage);
  log(`Jarvis Desktop ${app.getVersion()} electron ${process.versions.electron} ${process.platform} session=${process.env.XDG_SESSION_TYPE || '-'} token-store=${store.backend()}`);

  gateway = createGateway({
    webRoot: WEB, version: app.getVersion(), deviceName: `Jarvis Desktop (${os.hostname()})`, log,
    getTarget: () => store.get('baseUrl'), getToken: () => store.getToken(),
    setToken: (t) => store.setToken(t), clearToken: () => store.clearToken(),
  });
  await gateway.listen(store.get('gatewayPort') || 0);
  if (store.get('gatewayPort') !== gateway.port) store.set({ gatewayPort: gateway.port });
  log('gateway on', gateway.url, 'serving', WEB);

  // Only the gateway origin is trusted with the microphone / notifications / fullscreen. The shared secret header
  // is added here so only this app's own windows can use the gateway (other local programs get 403).
  const ses = session.defaultSession;
  ses.webRequest.onBeforeSendHeaders({ urls: [`${gateway.url}/*`, `ws://127.0.0.1:${gateway.port}/*`] }, (d, cb) => {
    d.requestHeaders[gateway.SECRET_HEADER] = gateway.secret; cb({ requestHeaders: d.requestHeaders });
  });
  const allowed = new Set(['media', 'audioCapture', 'videoCapture', 'notifications', 'fullscreen', 'clipboard-sanitized-write', 'clipboard-read', 'mediaKeySystem']);
  const trusted = (wc, origin) => { try { return new URL(origin || wc.getURL()).origin === gateway.url; } catch { return false; } };
  ses.setPermissionRequestHandler((wc, perm, cb, details) => cb(allowed.has(perm) && trusted(wc, details?.requestingUrl)));
  ses.setPermissionCheckHandler((wc, perm, origin) => allowed.has(perm) && trusted(wc, origin));

  if (process.platform === 'darwin') {
    try { log('mic access (mac):', await systemPreferences.askForMediaAccess('microphone')); } catch (e) { log('mic prompt failed', e.message); }
  }
  const hidden = process.argv.includes('--hidden');
  createWindow(hidden);
  buildTray();
  registerHotkey();
  startHealthLoop();
  if (store.get('configured')) await loadApp(); else loadSettings('first-run');
  if (process.env.JARVIS_DESKTOP_AUTOQUIT_MS) setTimeout(quit, Number(process.env.JARVIS_DESKTOP_AUTOQUIT_MS));
});
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => { globalShortcut.unregisterAll(); clearInterval(healthTimer); gateway?.close(); });
app.on('window-all-closed', () => { if (quitting || !tray) app.quit(); });
app.on('activate', () => showWindow());
