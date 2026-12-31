// Installs a test copy under its own name, lets it update itself from a simulated release, and removes it again.
// Usage: node tests/update.mjs <empty folder>. Needs the .NET 10 SDK and Inno Setup 6.
import { spawn } from 'node:child_process'; import { createHash } from 'node:crypto'; import http from 'node:http';
import fs from 'node:fs'; import path from 'node:path';
const dir = path.resolve(process.argv[2]), root = path.resolve(import.meta.dirname, '..'), data = path.join(dir, 'data'), app = path.join(dir, 'app');
const wait = ms => new Promise(r => setTimeout(r, ms)), started = Date.now();
const say = (good, ...x) => { console.log(good ? 'ok' : 'WRONG', ...x, `(${Math.round((Date.now() - started) / 1000)} s)`); if (!good) process.exitCode = 1; };
const run = (exe, args, env = {}) => new Promise((ok, no) => { let out = ''; const p = spawn(exe, args, { cwd: root, env: { ...process.env, ...env }, windowsHide: true }); p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('error', no); p.on('exit', c => c ? no(new Error(`${path.basename(exe)} ended with ${c}\n${out.slice(-1500)}`)) : ok(out)); });
const iscc = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA + '\\Programs'].map(p => p + '\\Inno Setup 6\\ISCC.exe').find(f => fs.existsSync(f));
const setup = v => path.join(dir, `ArmorDesk-Setup-${v}.exe`);
async function build(v) {
  const out = path.join(dir, 'publish-' + v);
  await run('dotnet', ['publish', '-c', 'Release', '-r', 'win-x64', '--self-contained', 'true', '-o', out, `-p:Version=${v}`, '-p:UpdateFeed=http://127.0.0.1:5188/latest']);
  return () => run(iscc, [`/DAppVersion=${v}`, '/DAppName=ArmorDeskTest', '/DAppId=ArmorDeskTest', `/DPublishDir=${out}`, `/DRelaunchArgs=--offscreen --data=${data}`, `/O${dir}`, 'installer\\ArmorDesk.iss']);
}
let digest, tag = 'v1.0.1';
const server = http.createServer((q, r) => {
  if (q.url === '/latest') return r.end(JSON.stringify({ tag_name: tag, assets: [{ name: 'ArmorDesk-Setup-1.0.1.exe', browser_download_url: 'http://127.0.0.1:5188/ArmorDesk-Setup-1.0.1.exe', digest }] }));
  fs.createReadStream(setup('1.0.1')).pipe(r);
}).listen(5188, '127.0.0.1');
// The page of the running test copy.
async function connect() {
  let page; for (let i = 0; i < 100 && !page; i++) { await wait(300); page = (await fetch('http://127.0.0.1:9378/json').then(r => r.json()).catch(() => [])).find(p => p.url.includes('app.armordesk')); }
  if (!page) throw new Error('The app page did not open');
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); let n = 0;
  const ev = expression => new Promise(r => { const id = ++n; const got = m => { const d = JSON.parse(m.data); if (d.id === id) { ws.removeEventListener('message', got); r(d.result?.result?.value); } }; ws.addEventListener('message', got); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
  const until = async (e, want) => { let v; for (let i = 0; i < 60; i++) { v = await ev(e); if (want.test(v)) break; await wait(250); } return v; };
  return { ev, until, ws };
}
const env = { WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9378' }, about = "document.getElementById('about').innerText.replace(/\\s+/g,' ')", banner = "document.getElementById('update').innerText.replace(/\\s+/g,' ')";
try {
  const packs = [await build('1.0.0'), await build('1.0.1')]; await Promise.all(packs.map(p => p()));
  const good = 'sha256:' + createHash('sha256').update(fs.readFileSync(setup('1.0.1'))).digest('hex'); say(true, 'two test versions built');
  await run(setup('1.0.0'), ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CURRENTUSER', '/NOICONS', `/DIR=${app}`]); say(fs.existsSync(path.join(app, 'unins000.exe')), 'version 1.0.0 installed');
  digest = 'sha256:' + '0'.repeat(64); // first a damaged download
  const old = spawn(path.join(app, 'ArmorDesk.exe'), ['--offscreen', '--data=' + data], { env: { ...process.env, ...env } }), gone = new Promise(r => old.on('exit', r));
  let p = await connect(), t = await p.until(about, /available/); say(/ArmorDesk 1\.0\.0 Version 1\.0\.1 is available/.test(t), t);
  await p.ev("document.getElementById('install').click()"); t = await p.until(banner, /damaged/); say(/damaged/.test(t) && old.exitCode === null, t);
  digest = good; await p.ev("document.getElementById('checkUpdate').click()"); await p.until(about, /available/); await wait(500);
  await p.ev("document.getElementById('install').click()"); await Promise.race([gone, wait(30000)]); say(old.exitCode === 0, 'it closed itself');
  p = await connect(); t = await p.until(about, /newest/); say(/ArmorDesk 1\.0\.1 You have the newest version/.test(t), 'opened again:', t);
} catch (e) { say(false, e.message); }
finally {
  server.close(); server.closeAllConnections();
  await run('powershell', ['-NoProfile', '-Command', `Get-Process ArmorDesk -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq '${path.join(app, 'ArmorDesk.exe')}' } | Stop-Process -Force; exit 0`]).catch(() => {});
  await wait(1000);
  if (fs.existsSync(path.join(app, 'unins000.exe'))) await run(path.join(app, 'unins000.exe'), ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART']).catch(() => {});
  for (let i = 0; i < 20 && fs.existsSync(path.join(app, 'ArmorDesk.exe')); i++) await wait(500);
  say(!fs.existsSync(path.join(app, 'ArmorDesk.exe')), 'test copy removed'); process.exit();
}
