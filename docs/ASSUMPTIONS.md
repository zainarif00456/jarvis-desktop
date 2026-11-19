# Assumptions (plan section 8 questions were unanswered; plan-recommended defaults chosen)

1. **Electron + loopback gateway + vendored web client**: approved (as the task states).
2. **Vendored copy only**; no "refresh UI from server" mirror mode in v1. The app warns when the server version differs from the vendored one (`vendor/manifest.json` `serverVersion`). Re-vendor with `scripts/sync-web.sh`.
3. **Name / id**: `Jarvis Desktop`, `com.zain.jarvis-desktop`.
4. **Hotkey**: `Ctrl+Shift+M` (`Cmd+Shift+M` on macOS), configurable in Settings.
5. **One Base URL** (stored per URL, token kept per URL). No profile list in v1.
6. **Remote servers**: supported by address entry (https, or http for localhost/LAN/Tailscale addresses only), but only localhost was tested. ngrok handling is a header + warning, untested.
7. **No paid Apple account**: ad-hoc signing, no notarization, no auto-update. Windows unsigned.
8. **Releases**: local files / GitHub Actions artifacts only; nothing is published, nothing was pushed anywhere.
9. **Minimum OS**: macOS 12+ (Electron 45 requires a recent macOS, check Electron docs when upgrading), Windows 10+, Debian/Ubuntu with GTK3.
10. **Server stays frozen**: no bearer token / origin allow-list changes asked for.
11. **Intel Mac**: none assumed; the CI builds one universal binary, the Intel half is untested by anyone.
12. **Close button hides to tray** while the tray exists (a call keeps running); can be turned off in Settings. If the tray cannot be created (no system tray on the desktop), closing quits.
13. Hotkey **mute only clicks the real Mute button while in a call** (it is disabled otherwise, so the hotkey is ignored outside a call).
14. Default window 1360x860, dark background `#010509` to match the UI.
15. Device name shown on the server: `Jarvis Desktop (<hostname>)`.
16. Deep link `jarvisdesk://pair` from the plan is **not implemented** (not in the task's required extras).
17. Token fallback: if the OS has no usable keyring (Linux without libsecret / `basic_text` backend), the token is stored AES-256-GCM encrypted with a random key in a 0600 file beside it. This is weaker than a keychain (same-user processes can read both) and is shown in Settings as "encrypted file; no keyring found".
18. **Overlay**: on by default; floats when the deck is non-empty and the main window is minimised, hidden or unfocused; the other conditions and limits are in `docs/OVERLAY.md`. Default hide hotkey `Ctrl+Shift+H`. Covers the display under the cursor only. Not tested on Wayland, Windows or macOS.
