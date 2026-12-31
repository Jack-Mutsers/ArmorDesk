// Serves web/ on http://localhost:5177 for working on the interface in a browser, with a simulated Bungie account.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { FakeBungie } from '../tests/fake-bungie.mjs'; import { FakeD1 } from '../tests/fake-bungie-d1.mjs';
let fake = new FakeBungie(7), old = new FakeD1(7), signedIn = false, configured = false;
const answer = async m => {
  if (m.method === 'api' && /^\/D1\/|LinkedProfiles/.test(m.path)) return old.call(m.path, m.body);
  if (m.method === 'api') { const r = await fake.call(m.path, m.body); if (/Memberships/.test(m.path)) r.Response.bungieNetUser = { membershipId: '1' }; return r; }
  if (m.method === 'saveKeys') { if (!m.apiKey) throw new Error('Fill in the API key and the client ID. The client ID is a number.'); configured = true; }
  if (m.method === 'signIn') signedIn = true; if (m.method === 'signOut') signedIn = false; if (m.method === 'offline') fake.offline = m.on;
  if (m.method === 'waitSignIn') { await new Promise(r => setTimeout(r, m.wait ?? 4000)); signedIn = true; } // the browser comes back
  if (m.method === 'peek') return { stats: fake.characterStats(m.id), calls: fake.calls.length };
  if (m.method === 'installUpdate') { await new Promise(r => setTimeout(r, 1500)); throw new Error("The update couldn't be downloaded. Try again later."); }
  const update = m.method === 'checkUpdate' ? { version: '1.8.0', installable: true } : null;
  const page = m.method === 'openSignIn' ? 'https://www.bungie.net/en/OAuth/Authorize?simulated' : null;
  return { version: '1.7.0', update, page, browsers: ['Google Chrome', 'Microsoft Edge', 'Mozilla Firefox'], configured, signedIn, redirect: 'armordesk://signin' };
};
const root = path.resolve(import.meta.dirname, '../web');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
http.createServer((q, r) => {
  if (q.method === 'POST' && q.url === '/fake') {
    let b = ''; q.on('data', d => b += d).on('end', () => answer(JSON.parse(b)).then(result => ({ result }), e => ({ error: e.message })).then(x => r.end(JSON.stringify(x))));
    return;
  }
  const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(r);
}).listen(5177, '127.0.0.1');
