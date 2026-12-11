const test = require('node:test');
const assert = require('node:assert');
const { parseBluetoothRemotes, decodeTaps, EVENT_SIZE } = require('../src/main/earbud');

function ev(type, code, value) {
  const b = Buffer.alloc(EVENT_SIZE);
  b.writeUInt16LE(type, 16); b.writeUInt16LE(code, 18); b.writeInt32LE(value, 20);
  return b;
}

test('finds the Bluetooth AVRCP remote and its event node', () => {
  const text = [
    'I: Bus=0003 Vendor=1 Product=2 Version=1\nN: Name="Some Keyboard"\nH: Handlers=sysrq kbd event3 leds\nB: EV=120013',
    'I: Bus=0005 Vendor=1 Product=2 Version=1\nN: Name="AIRBUD 550 ENC QUAD MIC (AVRCP)"\nH: Handlers=kbd event18\nB: EV=100003',
  ].join('\n\n');
  assert.deepStrictEqual(parseBluetoothRemotes(text), [{ name: 'AIRBUD 550 ENC QUAD MIC (AVRCP)', path: '/dev/input/event18' }]);
});

test('counts alternating play and pause taps, ignores releases and volume keys', () => {
  const buf = Buffer.concat([
    ev(1, 200, 1), ev(1, 200, 0), ev(0, 0, 0),   // Play tap
    ev(1, 201, 1), ev(1, 201, 0), ev(0, 0, 0),   // Pause tap
    ev(1, 115, 1),                               // volume up: not a tap
  ]);
  assert.strictEqual(decodeTaps(buf).taps, 2);
});

test('call-mode keys (next/previous) also count, volume keys do not', () => {
  assert.strictEqual(decodeTaps(Buffer.concat([ev(1, 163, 1), ev(1, 165, 1)])).taps, 2);
  assert.strictEqual(decodeTaps(Buffer.concat([ev(1, 114, 1), ev(1, 115, 1), ev(1, 113, 1)])).taps, 0);
});

test('keeps a partial trailing event for the next chunk', () => {
  const full = ev(1, 164, 1);
  const r1 = decodeTaps(full.subarray(0, 10));
  assert.strictEqual(r1.taps, 0);
  const r2 = decodeTaps(Buffer.concat([r1.rest, full.subarray(10)]));
  assert.strictEqual(r2.taps, 1);
});
