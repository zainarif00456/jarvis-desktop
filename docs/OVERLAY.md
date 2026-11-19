# Hologram overlay

The web deck draws briefings, terminals, files, pictures and cameras as hologram portals that form out of the orb and dissolve back into it. In the browser they live inside the page. The desktop app can also float them **over your other applications** while its window is minimised, hidden to the tray, or behind another app, and you keep controlling them by voice exactly as in the browser.

## How it works (one page, one call, one microphone)

There is **one** web page: the Jarvis client in a `WebContentsView` (`src/main/main.js`). Its WebSocket, the call, the microphone and the deck state all live in that page and never move.

While the main window is in front, the page sits inside it. When the deck has something on it **and** the main window is minimised, hidden, or not focused, `src/main/overlay.js` re-parents the same view into a transparent, frameless, always-on-top, non-focusable window that covers the display (the one under the cursor). Nothing is reloaded or recreated. When the deck empties, the overlay waits about 1.1 s so the portals can fold back into the orb, then hides and gives the page back to the main window. Focusing the main window gives it back at once.

The look is the web client's own CSS and code (portal plates, edge light, arcs, fonts, the orb, the forming and dissolving effects). The shell only injects `src/main/overlay.css` (via `insertCSS`, so the page CSP is untouched) while floating, to hide the stage furniture (top bar, rail, side panels, voice dock, grid, corner brackets) and make the page background transparent. The server and the web code in project-jarvis are **not** modified.

- `src/preload/app.js` watches the page (read only): is anything on the deck, where are the portals. It reports to the shell.
- Click-through: the overlay window ignores the mouse everywhere. The shell polls the cursor (33 ms) and lets the window take the mouse only while the cursor is over a portal (or a button pressed on a portal is still down, so drags work). This is used instead of `setShape` because X11 `setShape` also clips what is drawn (the orb and its tendrils vanish), and instead of `forward` because that only exists on macOS and Windows.
- No keyboard focus: the window is `focusable: false` and shown with `showInactive()`. It never takes focus from the app you are typing in. Consequence: Esc / F / typing do not reach portals in the overlay. Use voice, the mouse, or the hide hotkey. Terminals in the overlay show output but cannot be typed into until you bring the main window back.
- Browser full screen (`F`) is refused while floating; a portal fills the overlay page instead.

## Settings and hotkeys

- Settings > Desktop > **Hologram overlay** (on by default): off keeps everything inside the main window.
- **Hide / show overlay hotkey**, default `Ctrl+Shift+H` (`Cmd+Shift+H`): hides the overlay instantly and keeps it hidden (the page returns to the main window) until you press it again. Also in the tray menu ("Hologram overlay").
- Mute hotkey `Ctrl+Shift+M` is unchanged and works while the overlay shows.

## Trying it without the real server

```
npm run dev:fake                                   # stand-in server on 8765 (also serves the web client to a browser for comparison)
echo '{"configured":true,"baseUrl":"http://127.0.0.1:8765"}' > /tmp/jd-dev/config.json   # (mkdir /tmp/jd-dev first)
JARVIS_DESKTOP_DEV=1 JARVIS_DESKTOP_USERDATA=/tmp/jd-dev npm start
node scripts/dev-overlay.js /tmp/jd-dev            # minimises the window, then pushes a picture, a terminal and a briefing card
node scripts/dev-overlay.js /tmp/jd-dev clear      # dissolve them
node scripts/dev-overlay.js /tmp/jd-dev state      # overlay state (floating, rects, focus)
node scripts/dev-overlay.js /tmp/jd-dev hotkey     # same as the hide hotkey
```
`JARVIS_DESKTOP_DEV=1` opens a unix socket in the user-data directory (`dev.sock`) that can minimise the window and run JavaScript in the page. It is off in normal use. `MAIN_ACTION=hide|none` and `NO_APP=1` are described in the script header.

## Platform notes (what was and was not tested)

| Platform | Expected | Tested |
|---|---|---|
| Linux X11 (Kali, GNOME/mutter, compositor on) | Transparent, always on top, click-through by cursor polling | **Yes**, screenshots in `docs/shots/`. |
| Linux X11 without a compositing manager | Transparency shows as black. Turn the overlay off in Settings. | Not tested on a real desktop. |
| Wayland | Limited. A client cannot position itself or stay above other windows, and `screen-saver` level / `showInactive` are advisory. With Electron's XWayland mode (`--ozone-platform=x11`) it behaves like X11; native Wayland may show the overlay as an ordinary window that can take focus or sit behind others. Global hotkeys need the portal. **Fallback**: turn the overlay off; portals then stay in the main window as before (the tray menu and the mute hotkey still work). | **Not tested** (this laptop is X11). |
| Windows | Transparent frameless always-on-top windows are supported; `focusable:false` keeps focus. Same polling click-through. | **Not tested.** |
| macOS (Intel and Apple Silicon) | Window level `screen-saver`, visible on all workspaces and over full-screen apps are set. Transparent windows are supported. | **Not tested** (no Mac available). |

Other limits: one display is covered (the one under the cursor when the overlay appears); a portal larger than the display is clipped; multi-monitor spanning is not implemented; GNOME may animate the overlay window's first appearance.
