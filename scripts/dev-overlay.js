#!/usr/bin/env node
// Dev command: fire test portals (a picture, a terminal, a briefing card) at the running Jarvis Desktop while its main window
// is minimised, so you can watch them hover over your other apps.
//
//   terminal 1:  node scripts/fake-server.js 8765
//   terminal 2:  JARVIS_DESKTOP_DEV=1 JARVIS_DESKTOP_USERDATA=/tmp/jd-dev npm start      (config: baseUrl http://127.0.0.1:8765, configured:true)
//   terminal 3:  node scripts/dev-overlay.js /tmp/jd-dev            fire portals (minimises the main window first)
//                node scripts/dev-overlay.js /tmp/jd-dev clear      dissolve them again
//                node scripts/dev-overlay.js /tmp/jd-dev state      print overlay state
//                node scripts/dev-overlay.js /tmp/jd-dev hotkey     same as pressing the overlay hotkey
// The messages go through the fake server as if Jarvis had sent them, so the web client's own code builds the portals.
const net = require('net'), http = require('http'), path = require('path');
const [dir = '/tmp/jd-dev', what = 'fire'] = process.argv.slice(2);
const FAKE = Number(process.env.FAKE_PORT || 8765);
const dev = (msg) => new Promise((res, rej) => {
  const c = net.connect(path.join(dir, 'dev.sock'), () => c.write(JSON.stringify(msg) + '\n'));
  c.on('data', (d) => { res(JSON.parse(String(d))); c.end(); }); c.on('error', rej);
});
const push = (msg) => new Promise((res, rej) => {
  const body = JSON.stringify(msg);
  const r = http.request({ host: '127.0.0.1', port: FAKE, path: '/__push', method: 'POST' }, (x) => { let b = ''; x.on('data', (c) => (b += c)); x.on('end', () => res(JSON.parse(b))); });
  r.on('error', rej); r.end(body);
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const file = { id: 'f1', name: 'hologram-test.png', mime: 'image/png', owner: 'jarvis', size: 33975, created_at: new Date().toISOString(), description: 'test picture' };

(async () => {
  if (what === 'state') return console.log(await dev({ cmd: 'state' }));
  if (what === 'eval') return console.log(JSON.stringify((await dev({ cmd: 'eval', code: process.argv[4], target: process.argv[5] })).result, null, 1));   // optional 5th arg: 'settings' evaluates in the settings window
  if (what === 'hotkey') return console.log(await dev({ cmd: 'hotkey' }));
  if (what === 'clear') {
    await push({ type: 'screen_cmd', cmd_id: 'c9', action: 'close_all', args: {} });
    await push({ type: 'terminal_closed', id: 't1' }); await push({ type: 'briefing_cleared', ids: ['b1'] });
    return console.log('cleared');
  }
  if (!process.env.NO_APP && process.env.MAIN_ACTION !== 'none') { await dev({ cmd: 'main', action: process.env.MAIN_ACTION || 'minimize' }); await sleep(600); }   // NO_APP=1: only push (e.g. to a browser tab on the fake server)
  console.log('pushed', await push({ type: 'file_added', file }));
  await push({ type: 'screen_cmd', cmd_id: 'c1', action: 'open', target: null, args: { what: 'file', id: 'f1' } });
  await sleep(500);
  await push({ type: 'terminal_opened', terminal: { id: 't1', title: 'deploy.sh', cwd: '~/jarvis', by: 'jarvis' } });
  await sleep(500);
  await push({ type: 'briefing_request', runs: [{ id: 'b1', title: 'Morning briefing', priority: 'high', preview: 'Three things need you today: the staging deploy, two approvals and a calendar clash.' }] });
  await sleep(2500);
  if (!process.env.NO_APP) console.log(await dev({ cmd: 'state' }));
})().catch((e) => { console.error('failed:', e.message); process.exit(1); });
