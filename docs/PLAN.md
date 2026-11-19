# Jarvis Desktop: exploration and full build plan (for approval)

As of 19 Nov 2026. Everything below was read from source, read-only. "Verified" = I read the code or docs for it. "Inferred" = reasoned from what I read or from general platform knowledge, not tested here. Nothing in any Jarvis folder was changed, built or run.

## 0. Which folder is the real one
- `~/Documents/Projects/project-jarvis` is the real server and web UI. The running `jarvis serve` process comes from the conda env `jarvis`, whose editable install points to `file:///home/hunter/Documents/Projects/project-jarvis` (verified: `direct_url.json`, `ps`). It has `server/jarvis` (about 45,000 Python lines), `clients/web` (the UI, served by FastAPI), `docs/protocol.md`, 82 test files.
- `~/Documents/Projects/Jarvis/talk` is empty except a bridge config file (not opened). `~/Documents/Projects/jarvis` holds only an empty `.git`.
- All code references in this briefing are to project-jarvis (paths relative to its root). The briefing tool was told to cut excerpts from `talk`, which is empty, so excerpts only resolve against project-jarvis.

## 1. Front-end inventory (verified)
- Plain ES modules, no build step, no framework, no bundler, no npm. `clients/web/index.html` (221 lines) + 50 JS files (9,470 lines) + 12 CSS files (2,370 lines) + 2 SVG + vendored xterm.js 5.5.0 (with fit, webgl and canvas addons). Total 12,072 lines in 62 files (+ vendor).
- Imports are relative; every network call is a relative URL (`fetch('/api/...')`) or built from `location.host` (`net.js:33-36`, `terminal.js:84-85`, `player.js:55-56`). No external hosts, no web fonts (system and mono stacks), no CDN. That is why the UI works unchanged behind any origin that can answer those relative paths.
- Two top-level views in one page: **Stage** (the voice screen: the neural core, HUD rings, agent dock, rail of quick actions, right status widgets, holo file deck, dock with Mute / Quiet / End / Voice) and **Console** (admin panel: chat timeline, composer, side tabs Activity, Files, Team, Schedule, Sessions, Briefings). Plus the pairing card, modal, toast, drop zone, briefing and approval pop-ups.
- State: no store library. A plain `state` object in `main.js` plus small classes (`Timeline`, `AgentDock`, `Workspace`, `ExecLayer`, `Terminals`, `RecordingChips`, `HoloDeck`, `ScreenController`, `PerfGovernor`, `presence`). `localStorage` keys: `jarvis.win.<id>` (portal geometry), `jarvis.fx`, `jarvis.fx.settled`, `jarvis.exec.level`, `jarvis.volume`.
- Rendering: the **orb** is a WebGL particle sphere (`neural/core.js`, `renderer.js`, `shaders.js`, `geometry.js`), falling back to the classic orb (`orb.js`) then `orb-gl.js` and 2D canvas. Four shapes (Jarvis sphere, Friday knot, EDITH lattice, Veronica spiral) and four colours from `core/personas.js`. HUD rings are SVG layers rotated by CSS on the GPU. Holographic portals are DOM windows (`holowin.js`, `holo.js`, css `holo.css`) with fullscreen API. Reports and briefings (`report.js` 1,155 lines, `report-parts.js`, `blocks/data.js`) draw server-cleaned SVG diagrams, code, tables, media and beats-driven camera moves. Debrief cards (`debrief/`), live work cards (`exec/`), terminals (xterm over `/ws/terminal`), cameras (fMP4 over WebSocket into MediaSource, `player.js`, `cameras.js`), recordings chips, schedules, files viewer (PDF pages as PNG from the server). 50+ CSS keyframes, `requestAnimationFrame` in 28 places, quality governor `perf.js` (cinematic / standard / lite).
- Audio: `mic-worklet.js` (AudioWorklet: box-filter downsample to 16 kHz mono, 640-sample = 40 ms Int16 frames + RMS) and `play-worklet.js` (90 s ring buffer, 24 kHz Int16 in, linear resample, 200 ms prebuffer, adaptive jitter cushion, 2 ms fades, idle/underrun/overflow reports). `voice.js` does getUserMedia with echo cancellation, local duck on barge-in, volume, stats.
- Browser-only APIs used: getUserMedia (audio and video), AudioWorklet, MediaRecorder, MediaSource / ManagedMediaSource, WebGL, Fullscreen, `navigator.locks` (held during a call), Notification, clipboard, `document` freeze/resume events, localStorage.
- Tests that already exist (reusable as acceptance): 19 Playwright files in `tests/e2e` (stage, deck, connection, screen, voice, briefings, debrief, agent dock...).

## 2. Server contract (verified from `gateway/app.py`, `gateway/auth.py`, `docs/protocol.md`)
**Auth.** `POST /api/pair {code, name}` with a one-time 8-char code from `jarvis pair` (10 min, once; 6 tries a minute per address) returns `{ok:true}` and `Set-Cookie: jarvis_device=<token>` (HttpOnly, SameSite=Strict, Secure on https, 1 year, path `/`). The token is 256-bit random; the server stores only an HMAC. There is no bearer-header path: every REST route and every WebSocket reads `request.cookies[jarvis_device]` (`app.py:283`, `:992`). `GET /health` and `GET /api/session` need no auth.

**Origin rule.** `_same_origin()` (`app.py:240`): no `Origin` header passes (comment: non-browser clients); otherwise `urlparse(origin).netloc` must equal the `Host` header. Applied to every non-safe HTTP method (middleware, 403) and to all three WebSockets (close 4403). Safe methods (GET) are not origin-checked. A browser page loaded from `file://`, `app://` or any other host sends a different Origin and is refused.

**CORS.** None configured. No `Access-Control-*` headers, so a page on another origin cannot read responses at all.

**CSP** (`app.py:96`): `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' ws: wss:`. Applies to pages served by the server; the desktop's own static server must send an equivalent policy (or a looser one).

**Channels.** `WS /ws/session` (JSON text + binary audio, query `r,v,c,h,o,d,f`, first client frame `hello {client}`, ping every 15 s, 20 s pong watchdog, close 4401 unpaired, 4403 origin, 4000 stale-by-client); `WS /ws/terminal/{id}`; `WS /ws/camera/{id}`. REST: about 70 routes (full table in `docs/protocol.md`). Audio: client to server binary frames = Int16 LE mono 16 kHz, 40 ms; server to client binary = Int16 LE mono 24 kHz, faster than real time (`call_started` carries `stt_rate`, `tts_rate`). Barge-in: server sends `voice_stop`; client also ducks locally. Calls survive a dropped socket for 45 s on the server (client holds mic and speakers up to 3 minutes). There is no SSE.

**Messages the UI handles** (`main.js:147-189`): welcome, screen_cmd, status, turn_*, text_delta, tool_*, task_update, agent_message, approval_*, call_started/ended, voice_state/partial/final/stop/error, tts_start/end, recording_update, agents, brain, exec_start/end/action_result, terminal_*, file_*, briefing_*, schedules, session_reset, user_message, command_result, notice/error. Reports and debriefs arrive as `screen_cmd` actions (report_open, report_diagram, report_code...) and are acknowledged with `screen_ack` within 5 s.

**What a desktop client must do to be accepted**
1. Hold a token obtained from `/api/pair`, and send it as `Cookie: jarvis_device=...` on every request and WebSocket handshake.
2. Either send no `Origin`, or `Origin` equal to `<scheme>://<Host>` of the Base URL (the iOS app does the latter).
3. Behind ngrok free tier add `ngrok-skip-browser-warning: 1`.
4. Speak `hello`, answer pings, treat 4401/4403 as "pair again", reconnect with the same backoff, and send `presence`, `screen_state`, `screen_ack`, `voice_playback` as the web client does.
5. Use localhost or https for the microphone (secure context).

**Gaps that would REQUIRE a server change: none found.** A proxy inside the app removes every blocker (section 4). Optional changes, only if Zain later wants them: (a) a bearer-token header path instead of cookies; (b) an `Origin` allow-list for `app://` pages; (c) `exec_action` open/reveal run on the server machine (`protocol.md:193`), wrong when the server is a different laptop. I do not recommend (a) or (b): the proxy makes them unnecessary.

Gaps ranked by impact (fix, steps):
1. **Cookie-only auth and Origin==Host check block a page loaded from the app's own origin.** Fix: loopback gateway in the app's main process; it serves the UI, forwards `/api` and `/ws`, injects the cookie, drops/rewrites Origin. Steps: Node `http` server on `127.0.0.1:<random>`, `http-proxy`-style upgrade for WS, header rewrite, token read from the OS keychain per request.
2. **Pairing token arrives in an HttpOnly Set-Cookie JS cannot read.** Fix: the proxy parses `Set-Cookie` on `/api/pair`, stores the token in the keychain, strips the header so the renderer never holds it. The web pairing card then works unmodified (same trick as the iOS `SetCookie.value`).
3. **Server binds 127.0.0.1 by default** (`config.py:111`). A second laptop on the LAN cannot reach it. Fix: configuration, not code (`JARVIS_HOST`, Tailscale, or run the server locally as Zain plans).
4. **ngrok interstitial returns HTML where JSON is expected.** Fix: proxy adds the skip header and detects an HTML reply to show "wrong URL or ngrok page".
5. **Secure-context rules for mic.** `http://127.0.0.1` counts as secure in Chromium, so the loopback gateway is fine. Remote http hosts would not be; enforce https for non-local like iOS does.
6. **Server version drift.** The UI is vendored; the server may move on. Fix: compare `/health` version and WS `v:1` with the vendored manifest, warn on mismatch, offer a mirror refresh (the server serves its own UI files, so they can be fetched).
7. **Server-side open/reveal on a different machine** (`exec_action`). Cosmetic for the localhost case; flag for the multi-laptop case.

## 3. How the iOS app connects (verified: README, STATUS, `JarvisNet/Http.swift`, `SessionConnection.swift`)
Native SwiftUI app, about 18,000 lines Swift incl. tests (117 unit tests, harness against a real gateway). It speaks the unchanged gateway protocol. The user enters an address (`Endpoint.parse` normalises: host, host:port, full URL; plain http only for local/Tailscale), then pairs with a code and device name. It reads the token out of `Set-Cookie` (`SetCookie.value`), keeps one token per saved address in the Keychain, and attaches `Cookie` plus `Origin = <scheme>://<Host>` plus a non-browser User-Agent plus `ngrok-skip-browser-warning` to every request and socket (`httpShouldSetCookies=false`, no cookie jar). It sends `hello {client:'ios'}`, same ping/backoff (0.25 s, then 1 s doubling to 15 s), same `call_start`, 40 ms PCM frames, 24 kHz playback ring buffer. Settings holds saved addresses with Test connection (`GET /api/session`: paired / not paired / unreachable). Mute is purely client-side (it stops sending mic frames; the server keeps listening on silence). It replicates the orb (ported to SwiftUI), chat, terminals, cameras, files, schedules, holo deck and reports; the iOS port needed 18k lines because it re-implements everything natively. The desktop plan reuses the web code instead.

## 4. Stack decision: Electron (recommended)
| | Electron | Tauri 2 | Flutter | Native per OS | Browser / PWA only |
|---|---|---|---|---|---|
| Reuse of the 12k web lines | 100%, unmodified | about 100% but on 3 different engines | 0% (rewrite) | 0% (3 rewrites) | 100% |
| WebGL, CSS, AudioWorklet fidelity | Chromium everywhere = what the code was written and tested on | WKWebView / WebView2 / WebKitGTK differ; WebKitGTK is the weak one on Kali (inferred, needs spike) | Rewrite orb shaders | Rewrite x3 | Chrome-identical |
| Mic permission, MSE camera, `navigator.locks` | same as Chrome; mac needs Info.plist strings | engine-dependent, MSE and AudioWorklet risk on WebKitGTK | plugin dependent | native | n/a |
| Global hotkey, tray, always-on-top, login item, deep link | built in (`globalShortcut`, `Tray`, `setAlwaysOnTop`, `setLoginItemSettings`, protocol handler); Wayland caveat on Linux | plugins, comparable | plugins | native | none |
| Auto-update | electron-updater (needs signed mac builds) or notify-only | built-in updater (needs signing key) | none built in | per OS | n/a |
| Installers | dmg universal (x64+arm64), NSIS exe / msi, deb + AppImage via electron-builder | dmg, msi/exe, deb/AppImage | per OS | per OS | none |
| Size | about 90 to 110 MB | about 5 to 12 MB | about 20 to 40 MB | small | 0 |
| Future sidecar with server | child process, trivial | sidecar supported | possible | possible | n/a |
Recommendation: **Electron**. It is the only option where "line by line, pixel exact" is literally true, because the same Chromium renders the same code. Its cost is size, which Zain did not list as a constraint. The platform comparison claims come from general knowledge, not from tests in this session; Phase 0 proves them on all three OSes before anything else is built.

## 5. Desktop app architecture
- **Shell**: Electron main process; a Base URL screen (own small page, in the app, styled to match), Test connection (`GET /health`, `GET /api/session`), saved server profiles, "Forget this device".
- **Loopback gateway** (in main): binds `127.0.0.1` on a random port; serves the vendored `web/` folder with the same CSP and security headers as the server; for `/api/*`, `/health`, `/ws/*` forwards to the Base URL with `Cookie` injected from the keychain, `Origin` removed or rewritten, ngrok header added. It captures the token from `/api/pair`. Renderer window loads `http://127.0.0.1:<port>/`, so every relative URL in the 12k lines keeps working with zero edits.
- **Token storage**: Electron `safeStorage` (Keychain on macOS, DPAPI on Windows, libsecret on Linux) with a per-profile entry; fallback to an encrypted file if libsecret is missing (Kali headless).
- **Reconnect and offline**: the web client already reconnects and shows "connecting / closed" states (`net.js`); the shell adds an unreachable screen with Edit address / Retry, driven by health polling, so the user is never left on a blank page.
- **Vendoring without touching Jarvis**: `scripts/sync-web.sh` copies `project-jarvis/clients/web` (read-only source) into `vendor/web/` and writes `manifest.json` {source commit, file hashes}. A CI job diffs the manifest against the source and flags drift. At runtime the app compares the server's `/health` version with the manifest and offers "Refresh UI from server" (mirrors `index.html` and the files it imports into a cache folder). The vendored files are never edited; desktop behaviour is added only through a preload script and the proxy.
- **Desktop-only features** (all without editing web code): global mute hotkey (default Ctrl/Cmd+Shift+M) and tray item that click the real `#s-mute` button through the preload (disabled outside a call, state read from `aria-pressed`); tray icon with Mute, Show, Quit; always-on-top toggle; native notifications for approval requests and briefings (the web code already asks for Notification permission); start on login; deep link `jarvisdesk://pair?url=...&code=...`; single instance lock; keep call alive when the window is hidden (tray).
- **Permissions**: allow `media` and `notifications` only for the loopback origin; macOS entitlements for microphone and camera.

## 6. Phased build plan
| Phase | Deliverable | Acceptance test |
|---|---|---|
| P0 Spike (2 to 3 days) | Electron + loopback gateway + vendored UI, hard-coded Base URL | On mac ARM, mac Intel, Windows, Kali: pair, orb renders at 60 fps tier, a spoken call works both ways, barge-in cuts audio, camera MSE plays, xterm opens |
| P1 Connection shell | Base URL screen, profiles, keychain, health check, unreachable screen | Wrong URL, server down, ngrok page, revoked device (4401), server restart mid-call all recover with correct message |
| P2 Fidelity | Run the 19 existing Playwright e2e files against the app's origin; screenshot diffs vs Chrome for stage, deck, report, debrief | e2e green; visual diff under agreed threshold; perf tier matches Chrome on same machine |
| P3 Desktop features | Tray, global mute, always-on-top, notifications, login item, deep links, single instance | Hotkey mutes mic frames in background (stats `framesSent` stops), tray state matches, survives sleep/wake |
| P4 Packaging and CI | GitHub Actions matrix, installers, update check | Clean-machine install of dmg (universal), exe, deb and AppImage; first run pairs and calls |
| P5 Sync tooling | sync-web script, drift CI, version banner | Change a file in Jarvis, run sync, app shows new UI; mismatch banner on version skew |
| P6 Later: single build | Sidecar spawning `jarvis serve` | Server needs Python 3.13 env, Redis (imported in `cli.py`) and optional SearXNG container, so this is a separate project |

CI matrix: macos-14 (arm64) and macos-13 (x64) building a universal dmg (or one universal job), windows-latest (NSIS + msi), ubuntu-latest (deb + AppImage). Signing: no paid Apple account, so macOS builds are ad-hoc signed; first launch needs right-click Open (or `xattr -d com.apple.quarantine`), mic permission prompt works but can re-ask after an update because the signature changes; notarisation and silent auto-update need the paid account. Windows unsigned shows SmartScreen once. Linux needs no signing. Auto-update on mac without notarisation: notify-only with a download link.

## 7. Risks, ranked
1. Mic and audio behaviour differs between OS builds (permissions, echo cancellation, device switching). Mitigation: P0 on all four machines first; reuse `window.__voice` stats as the test oracle.
2. macOS unsigned friction and permission resets. Mitigation: document first-run; stable ad-hoc identity; buy the Apple account later if it hurts.
3. Server/front-end drift. Mitigation: manifest, drift CI, version banner, mirror refresh.
4. Proxy bugs (WebSocket backpressure on audio and camera streams). Mitigation: stream pipes with backpressure; use the `/ws` close-code pass-through; load test with a 10 minute call.
5. WebGL/GPU quirks on Kali VMs or Intel Macs. Mitigation: the existing governor and `?orb=classic` fallback carry over; flags exposed in settings.
6. Wayland blocks global shortcuts. Mitigation: X11 is Kali's default; tray click as fallback.
7. Electron size and security surface. Mitigation: contextIsolation, no nodeIntegration, loopback bound to 127.0.0.1 with a per-launch secret path or header so other local apps cannot use the proxy.
8. Hotkey conflicts. Mitigation: configurable.

## 8. Questions Zain must answer before build
1. Approve Electron + loopback gateway + vendored web client?
2. Vendored copy only, or also the "refresh UI from server" mirror mode?
3. App name and bundle id (suggest `Jarvis Desktop`, `com.zain.jarvis-desktop`)?
4. Default global mute hotkey?
5. Multiple saved servers like iOS, or one Base URL?
6. Remote servers (Tailscale/ngrok) in scope for v1, or localhost only?
7. Are you willing to buy the Apple Developer account later (notarisation, silent updates)?
8. Where will releases live (private GitHub Releases)?
9. Minimum OS versions (macOS 12+, Windows 10+, Debian-based)?
10. Do you want the optional server changes (bearer token, origin allow-list) ever, or keep the server frozen?
11. Do you have an Intel Mac to test on, or rely on CI only?
12. Should closing the window hide to tray while a call runs?
