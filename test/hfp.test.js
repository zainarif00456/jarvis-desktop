const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { createHfpWatcher, parseHfpLine, DEBOUNCE_MS } = require('../src/main/hfp');

const L = (cmd) => `Dec 19 14:09:05 kali wireplumber[1234]: spa.bluez5.native: RFCOMM receive command but modem not available: ${cmd}`;

test('recognises the journal line a hang-up tap produces', () => {
  assert.strictEqual(parseHfpLine(L('AT+CHUP')), 'AT+CHUP');
  assert.strictEqual(parseHfpLine('spa.bluez5.native: RFCOMM receive command but modem not available: AT+CHUP'), 'AT+CHUP');
  assert.strictEqual(parseHfpLine(L('AT+BVRA')), 'AT+BVRA');
  assert.strictEqual(parseHfpLine(L('AT+BLDN')), 'AT+BLDN');
  assert.strictEqual(parseHfpLine(L('AT+CKPD')), 'AT+CKPD');
});

test('ignores unrelated lines and unrelated AT commands', () => {
  assert.strictEqual(parseHfpLine('spa.bluez5.native: RFCOMM receive command but modem not available: AT+VGS=7'), null);
  assert.strictEqual(parseHfpLine('wireplumber: some other message AT+CHUP'), null);
  for (const hs of ['AT+CHLD=?', 'AT+NREC=0', 'AT+CGMI?']) assert.strictEqual(parseHfpLine('spa.bluez5.native: RFCOMM receive command but modem not available: ' + hs), null);   // handshake lines seen on connect
  assert.strictEqual(parseHfpLine(''), null);
});

test('one tap toggles once, a repeat burst is one tap, a later tap toggles again', () => {
  let t = 1_000_000, taps = [];
  const w = createHfpWatcher({ onTap: (c) => taps.push(c), now: () => t });
  w.feed(L('AT+CHUP') + '\n');                 // tap 1
  t += 100; w.feed(L('AT+CHUP') + '\n');       // earbud repeats
  t += 400; w.feed(L('AT+CHUP') + '\n');
  assert.strictEqual(taps.length, 1);
  t += DEBOUNCE_MS; w.feed(L('AT+CHUP') + '\n');   // deliberate second tap
  assert.strictEqual(taps.length, 2);
});

test('lines split across chunks are reassembled, partial lines do not fire', () => {
  let n = 0;
  const w = createHfpWatcher({ onTap: () => n++, now: () => 5e6 });
  const line = L('AT+CHUP');
  w.feed(line.slice(0, 40)); assert.strictEqual(n, 0);
  w.feed(line.slice(40)); assert.strictEqual(n, 0);   // no newline yet
  w.feed('\n'); assert.strictEqual(n, 1);
});

test('polls the user journal from a cursor, never replays the backlog, stops on stop()', async () => {
  const spawned = [];
  const spawnFn = (cmd, args) => {
    const c = new EventEmitter(); c.stdout = new EventEmitter(); c.killed = false; c.kill = () => { c.killed = true; };
    spawned.push({ cmd, args, c }); return c;
  };
  let taps = 0;
  const w = createHfpWatcher({ onTap: () => taps++, spawnFn, pollMs: 5, now: () => 9e6 });
  w.start();
  assert.strictEqual(spawned.length, 1);
  assert.strictEqual(spawned[0].cmd, 'journalctl');
  assert.ok(spawned[0].args.includes('--show-cursor'));
  assert.deepStrictEqual(spawned[0].args.slice(-2), ['-n', '0'], 'first poll: only what comes after now');
  spawned[0].c.stdout.emit('data', Buffer.from('-- cursor: s=abc\n'));
  spawned[0].c.emit('close');
  await new Promise((r) => setTimeout(r, 30));
  assert.strictEqual(spawned.length, 2);
  assert.ok(spawned[1].args.includes('--after-cursor=s=abc'));
  spawned[1].c.stdout.emit('data', Buffer.from(L('AT+CHUP') + '\n-- cursor: s=def\n'));
  spawned[1].c.emit('close');
  assert.strictEqual(taps, 1); assert.ok(w.isActive());
  w.stop();
  assert.ok(!w.isActive());
});
