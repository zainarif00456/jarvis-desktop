// Earbud taps read straight from the kernel input device (Linux).
//
// Why: a Bluetooth earbud reports a tap as an AVRCP key. Many earbuds alternate Play and Pause on
// every tap (KEY_PLAYCD 200 / KEY_PAUSECD 201), and Electron's globalShortcut can only grab the
// combined MediaPlayPause key, so taps were missed. Reading /dev/input directly sees every tap.
// Needs the user to be in the `input` group; without it we report "unavailable" and the caller
// falls back to the old globalShortcut grab.
const fs = require('fs');

const EVENT_SIZE = 24;        // struct input_event on 64-bit Linux: 16-byte timeval + type + code + value
const EV_KEY = 1;
// Which keys count as a tap. In music mode an earbud sends Play and Pause (alternating); in call mode it
// sends other keys (we saw Next). So ANY key-down from the earbud's own remote device counts, except the
// volume keys, which must never mute the call.
const IGNORED_CODES = new Set([113, 114, 115]);   // KEY_MUTE, KEY_VOLUMEDOWN, KEY_VOLUMEUP
const TAP_CODES = { has: (code) => !IGNORED_CODES.has(code) };
const DEBOUNCE_MS = 350;      // one tap can arrive as a Play+Pause pair or repeat quickly

// Find /dev/input/eventN for Bluetooth remote-control (AVRCP) devices out of /proc/bus/input/devices text.
function parseBluetoothRemotes(text) {
  const out = [];
  for (const block of String(text).split(/\n\s*\n/)) {
    const name = (block.match(/^N: Name="(.*)"$/m) || [])[1];
    const handlers = (block.match(/^H: Handlers=(.*)$/m) || [])[1] || '';
    const ev = handlers.match(/\bevent(\d+)\b/);
    if (!name || !ev) continue;
    const isBt = /\(AVRCP\)/i.test(name) || (/^B: EV=/m.test(block) && /bluetooth|bluez/i.test(block) && /\bkbd\b/.test(handlers));
    if (isBt) out.push({ name, path: `/dev/input/event${ev[1]}` });
  }
  return out;
}

// Decode a buffer of raw events; returns { taps, rest } where taps counts key-down tap events
// and rest is any incomplete trailing bytes to prepend to the next chunk.
function decodeTaps(buf) {
  let taps = 0;
  const whole = buf.length - (buf.length % EVENT_SIZE);
  for (let i = 0; i + EVENT_SIZE <= whole; i += EVENT_SIZE) {
    const type = buf.readUInt16LE(i + 16);
    const code = buf.readUInt16LE(i + 18);
    const value = buf.readInt32LE(i + 20);
    if (type === EV_KEY && value === 1 && TAP_CODES.has(code)) taps++;
  }
  return { taps, rest: buf.subarray(whole) };
}

function createEarbudWatcher({ onTap, log = () => {}, procDevices = '/proc/bus/input/devices', rescanMs = 5000 }) {
  let want = false;
  let streams = new Map();   // path -> ReadStream
  let timer = null;
  let lastTap = 0;
  let available = false;
  let lastError = null;

  function tap() {
    const now = Date.now();
    if (now - lastTap < DEBOUNCE_MS) return;
    lastTap = now;
    onTap();
  }

  function openOne(dev) {
    if (streams.has(dev.path)) return;
    let rest = Buffer.alloc(0);
    const s = fs.createReadStream(dev.path, { highWaterMark: EVENT_SIZE * 16 });
    streams.set(dev.path, s);
    s.on('open', () => { available = true; lastError = null; log('earbud watch open', dev.name, dev.path); });
    s.on('data', (chunk) => {
      const r = decodeTaps(Buffer.concat([rest, chunk]));
      rest = Buffer.from(r.rest);
      for (let i = 0; i < r.taps; i++) tap();
    });
    s.on('error', (e) => { lastError = e.code || e.message; streams.delete(dev.path); available = streams.size > 0; if (e.code !== 'ENODEV') log('earbud watch error', dev.path, lastError); });
    s.on('close', () => { streams.delete(dev.path); available = streams.size > 0; });
  }

  function scan() {
    if (!want) return;
    let text = '';
    try { text = fs.readFileSync(procDevices, 'utf8'); } catch { return; }
    for (const dev of parseBluetoothRemotes(text)) openOne(dev);
  }

  return {
    start() {
      if (want) return;
      want = true; scan();
      timer = setInterval(scan, rescanMs); timer.unref?.();
    },
    stop() {
      want = false; clearInterval(timer); timer = null;
      for (const s of streams.values()) { try { s.destroy(); } catch { /* gone */ } }
      streams = new Map(); available = false;
    },
    // true once at least one earbud device is open for reading; false if none/no permission
    isActive: () => available,
    lastError: () => lastError,
  };
}

module.exports = { createEarbudWatcher, parseBluetoothRemotes, decodeTaps, TAP_CODES, EVENT_SIZE };
