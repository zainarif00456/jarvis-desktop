// Earbud tap in CALL mode (Bluetooth HFP / headset-head-unit), Linux.
//
// In call mode the earbud does not send a media key and the kernel creates no input event. A tap is sent over the
// RFCOMM link as an AT command ("AT+CHUP" hang-up on the earbuds we tested). PipeWire/WirePlumber handles that link; with no
// phone stack (oFono / hsphfpd) it drops the command and logs one line to the user journal:
//     spa.bluez5.native: RFCOMM receive command but modem not available: AT+CHUP
// We follow that journal line (`journalctl --user -u wireplumber -f -n 0`) while a call is live and treat it as a tap.
// Tradeoff: this depends on a log message of WirePlumber/PipeWire 1.4.x (not a stable API) and on the journal being readable
// by the user. The cleaner alternative, answering the call as an HFP audio gateway over D-Bus (oFono/hsphfpd), would need a phone
// stack that conflicts with PipeWire's own HFP backend. If the line format changes, taps in call mode stop being seen; the
// log says "hfp watch open" but never "earbud tap (hfp ...)" and the media-key / input-device path for music mode still works.
const { spawn } = require('child_process');

// Commands a headset sends for its button. CHUP hang-up, CKPD=200 the headset key, BVRA voice recognition, BLDN redial.
const TAP_COMMANDS = ['AT+CHUP', 'AT+CKPD', 'AT+BVRA', 'AT+BLDN'];
const LINE_RE = /RFCOMM receive command but modem not available:\s*(AT\+[A-Za-z]+)/;
// One physical tap has been seen to repeat for a few seconds, so repeats inside this window are one tap.
// A deliberate second tap (about a second later or more) toggles again, so double tap = mute then unmute.
const DEBOUNCE_MS = 1000;

// Returns the AT command name when this journal line is a button press, else null.
function parseHfpLine(line) {
  const m = LINE_RE.exec(String(line));
  if (!m) return null;
  const cmd = m[1].toUpperCase();
  return TAP_COMMANDS.includes(cmd) ? cmd : null;
}

function createHfpWatcher({ onTap, log = () => {}, spawnFn = spawn, now = Date.now, retryMs = 5000 }) {
  let child = null, want = false, buf = '', lastTap = -Infinity, retry = null;

  function feed(text) {
    buf += text;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      const cmd = parseHfpLine(line);
      if (!cmd) continue;
      const t = now();
      if (t - lastTap < DEBOUNCE_MS) { log('earbud hfp repeat ignored', cmd); continue; }
      lastTap = t;
      onTap(cmd);
    }
  }

  function open() {
    if (!want || child) return;
    let c;
    try { c = spawnFn('journalctl', ['--user', '-u', 'wireplumber', '-f', '-n', '0', '-o', 'cat', '--no-pager'], { stdio: ['ignore', 'pipe', 'ignore'] }); }
    catch (e) { log('earbud hfp watch failed', e.message); return; }
    child = c; buf = '';
    log('earbud hfp watch open');
    c.stdout.on('data', (d) => feed(d.toString('utf8')));
    c.on('error', (e) => { log('earbud hfp watch error', e.code || e.message); if (child === c) child = null; });
    c.on('close', () => { if (child === c) child = null; if (want) { clearTimeout(retry); retry = setTimeout(open, retryMs); retry.unref?.(); } });
  }

  return {
    start() { if (want) return; want = true; open(); },
    stop() {
      want = false; clearTimeout(retry); retry = null;
      const c = child; child = null;
      if (c) { try { c.kill(); } catch { /* gone */ } }
    },
    isActive: () => !!child,
    feed,   // exposed for tests
  };
}

module.exports = { createHfpWatcher, parseHfpLine, DEBOUNCE_MS };
