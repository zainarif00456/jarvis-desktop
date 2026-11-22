# Development Mode: the native browser

Development Mode (server feature, see `docs/development-mode.md` in project-jarvis) tests a web frontend with a real browser. In this app that browser is a `WebContentsView` laid over the IDE's browser pane. The server fallback is a headless Playwright browser, used on the phone or when this shell is not the client.

## How it works
- `src/main/devbrowser/index.js` creates the view on first use, in an **isolated in-memory profile** (partition `devbrowser`, no `persist:`): none of your cookies or logins. No permissions, no downloads; popups open in the same view. Pages in it may navigate (it is a browser), unlike the Jarvis page itself.
- `src/main/devbrowser/driver.js` drives the page over the Chrome DevTools Protocol (`webContents.debugger`): open, snapshot (accessibility-style tree with refs, `snapshot.js`), click, type, press, scroll, reload, screenshot, settle, console, network (API bodies kept short), close. Same operations and result shapes as the server's headless backend, so the server's evidence-first QA loop does not care which one answers.
- The Jarvis page calls `window.jarvisBrowser.call(op, args)` (`src/preload/app.js`) after the server sends `browser_cmd`; the answer goes back over the socket as `browser_result`. `setBounds` places the view over the pane; with no pane, or while the hologram overlay floats, the view sits off screen (and keeps rendering). Only the Jarvis page may use the bridge; any other web contents is refused.
- The web client is vendored from the server's `feat/dev-mode` branch (`scripts/sync-web.sh`, which re-applies `patches/`).

## Verify
- `npm test` (41 tests; `test/devbrowser.test.js` runs the driver against a fake CDP).
- Real Electron against a local todo app: `xvfb-run -a npx electron --no-sandbox scripts/smoke-devbrowser.js` (headless) or `npx electron scripts/smoke-devbrowser.js` (a display). 14 checks: snapshot, typing, click with the POST and its response recorded, console errors, PNG screenshot, reload persistence, link navigation, stale ref and script-URL errors, profile isolation, bridge refusal for other pages.

## Known limits
- Minimised window: Chromium may stop painting, so a screenshot can time out (30 s) with a plain error; the server then reports the step `untested`, never `pass`.
- Phone/remote clients have no native view: the server's headless browser answers instead.
- Not verified here: macOS and Windows (Linux, Electron under Xvfb only).
