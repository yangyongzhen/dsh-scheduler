// Local webhook receiver for dsh-scheduler live tests.
// Prints every POST body and appends it to live-received.jsonl.
import { createServer } from 'node:http';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PORT = Number(process.env.PORT ?? 9998);
const LOG = join(dirname(fileURLToPath(import.meta.url)), 'live-received.jsonl');

const server = createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    const line = JSON.stringify({ time: new Date().toISOString(), method: req.method, url: req.url, body: raw });
    appendFileSync(LOG, line + '\n');
    console.log('HOOK ' + line);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });
});

server.listen(PORT, '127.0.0.1', () => console.log(`hook server listening on ${PORT}`));
