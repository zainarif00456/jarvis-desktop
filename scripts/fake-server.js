// Dev/verification helper ONLY: a stand-in "paired" Jarvis server so the stage UI can be exercised without pairing
// the real server. Usage: node scripts/fake-server.js [port=8765]. Replies {} to /api/*, accepts /ws/session and sends
// a few frames. Not part of the app.
const http = require('http'), crypto = require('crypto');
const port = Number(process.argv[2] || 8765);
const srv = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/health') return res.end('{"ok":true,"version":"0.1.0"}');
  if (req.url.startsWith('/api/session')) return res.end('{"paired":true}');
  if (req.url.startsWith('/api/agents') ) return res.end('{"agents":[]}');
  res.end(req.url.match(/history|list|files|schedules|briefings|sessions/) ? '[]' : '{}');
});
const frame = (obj) => { const b = Buffer.from(JSON.stringify(obj)); return Buffer.concat([Buffer.from([0x81, b.length < 126 ? b.length : 126]), ...(b.length < 126 ? [] : [Buffer.from([b.length >> 8, b.length & 255])]), b]); };
srv.on('upgrade', (req, sock) => {
  const acc = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acc}\r\n\r\n`);
  console.log('ws', req.url, 'cookie=', req.headers.cookie, 'origin=', req.headers.origin);
  sock.write(frame({ type: 'status', version: 1 }));
  sock.on('data', () => {}); sock.on('error', () => {});
});
srv.listen(port, '127.0.0.1', () => console.log('fake jarvis on', port));
