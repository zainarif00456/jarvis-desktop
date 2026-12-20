#!/usr/bin/env bash
# Launch the "Jarvis Cards Test" app against its OWN private server (port 8791, data in ~/.jarvis-cards-test,
# no Redis). It never touches the running Jarvis server or the installed Jarvis Desktop. Ctrl-C / closing the app stops both.
# Usage: scripts/cards-test.sh [--server-only]
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
SERVER_REPO="${JARVIS_CARDS_SERVER:-$HOME/Documents/Projects/project-jarvis-dynamic-cards}"
KEYS_FROM="${JARVIS_CARDS_KEYS:-$HOME/Documents/Projects/project-jarvis/.env}"   # read only: API keys
PORT=8791
HOME_DIR="$HOME/.jarvis-cards-test"
APP="$HERE/dist-cards-test/linux-unpacked/jarvis-desktop"
UD="$HOME/.config/jarvis-cards-test"
PY=/home/hunter/miniconda3/envs/jarvis/bin
mkdir -p "$HOME_DIR/logs" "$UD"
[ -f "$KEYS_FROM" ] && { set -a; . "$KEYS_FROM"; set +a; }
export JARVIS_HOME="$HOME_DIR" JARVIS_PORT=$PORT JARVIS_REDIS_PORT=6399 JARVIS_AUTO_CARDS=true
export PYTHONPATH="$SERVER_REPO/server" PYTHON_KEYRING_BACKEND=keyring.backends.null.Keyring
cd "$SERVER_REPO"
"$PY/jarvis" serve --port $PORT --no-open >>"$HOME_DIR/logs/serve.log" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do curl -fs -m2 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break; sleep 1; done
curl -fs -m2 "http://127.0.0.1:$PORT/health" >/dev/null || { echo "test server did not start, see $HOME_DIR/logs/serve.log" >&2; exit 1; }
[ -f "$UD/config.json" ] || echo "{\"baseUrl\":\"http://127.0.0.1:$PORT\",\"configured\":true,\"closeToTray\":false,\"overlay\":false}" >"$UD/config.json"
echo "test server up on 127.0.0.1:$PORT (home $HOME_DIR)"
echo "pairing code (first launch only, enter it in the app's Settings > Pair):"
"$PY/jarvis" pair 2>&1 | grep -i "pairing code" || true
[ "${1:-}" = "--server-only" ] && { wait $SRV; exit 0; }
JARVIS_DESKTOP_USERDATA="$UD" "$APP" --no-sandbox
