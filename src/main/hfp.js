// Earbud tap in CALL mode (Bluetooth HFP / headset-head-unit), Linux.
//
// In call mode the earbud does not send a media key and the kernel creates no input event. A tap is sent over the
// RFCOMM link as an AT command ("AT+CHUP" hang-up on the earbuds we tested). PipeWire/WirePlumber handles that link; with no
// phone stack (oFono / hsphfpd) it drops the command and logs one line to the user journal:
//     spa.bluez5.native: RFCOMM receive command but modem not available: AT+CHUP
// We poll the journal (`journalctl --user -u wireplumber --after-cursor`) while a call is live and treat that line as a tap.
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

function createHfpWatcher({ onTap, log = () => {}, spawnFn = spawn, now = Date.now, pollMs = 400 }) {
  let child = null, want = false, buf = '', lastTap = -Infinity, timer = null, cursor = null;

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

  // `journalctl -f` showed no new lines at all when read through a pipe on this laptop (taps were in the journal but the
  // follow never delivered them), so we poll: each run prints only what came after the saved cursor.
  function poll() {
    if (!want || child) return;
    const args = ['--user', '-u', 'wireplumber', '-o', 'cat', '--no-pager', '--show-cursor'];
    if (cursor) args.push('--after-cursor=' + cursor); else args.push('-n', '0');
    let c, out = '';
    try { c = spawnFn('journalctl', args, { stdio: ['ignore', 'pipe', 'ignore'] }); }
    catch (e) { log('earbud hfp watch failed', e.message); schedule(); return; }
    child = c;
    c.stdout.on('data', (d) => { out += d.toString('utf8'); });
    const done = () => {
      if (child !== c) return;
      child = null;
      const lines = out.split('\n');
      for (const l of lines) { const m = /^-- cursor: (\S+)/.exec(l); if (m) cursor = m[1]; }
      feed(lines.filter((l) => !l.startsWith('-- cursor:')).join('\n') + '\n');
      schedule();
    };
    c.on('error', (e) => { log('earbud hfp watch error', e.code || e.message); done(); });
    c.on('close', done);
  }

  function schedule() {
    if (!want) return;
    clearTimeout(timer);
    timer = setTimeout(poll, pollMs);
    timer.unref?.();
  }

  return {
    start() { if (want) return; want = true; cursor = null; log('earbud hfp watch open'); poll(); },
    stop() {
      want = false; clearTimeout(timer); timer = null;
      const c = child; child = null;
      if (c) { try { c.kill(); } catch { /* gone */ } }
    },
    isActive: () => want,
    feed,   // exposed for tests
  };
}

module.exports = { createHfpWatcher, parseHfpLine, DEBOUNCE_MS };
