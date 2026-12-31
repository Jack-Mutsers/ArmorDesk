// Starts the published app off-screen and checks that it calculates a build. Usage: node tests/app.mjs [--signin] [--built-in]
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const data = mkdtempSync(join(tmpdir(), 'armordesk-test-')); // never the real keys, and works while the app is open
const app = spawn(process.env.APP ?? 'publish/ArmorDesk.exe', ['--offscreen', '--data=' + data], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9377' } });
let page; const wait = ms => new Promise(r => setTimeout(r, ms));
try {
  for (let i = 0; i < 40 && !page; i++) { await wait(500); page = (await fetch('http://127.0.0.1:9377/json').then(r => r.json()).catch(() => [])).find(p => p.url.includes('app.armordesk')); }
  if (!page) throw new Error('The app page did not open');
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let n = 0; const ev = expression => new Promise(r => { const id = ++n; ws.addEventListener('message', m => { const d = JSON.parse(m.data); if (d.id === id) r(d.result.result.value); }); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true } })); });
  let text = ''; for (let i = 0; i < 40 && !/reached|short|No result/.test(text); i++) { await wait(250); text = await ev("document.getElementById('result').innerText") ?? ''; }
  console.log(await ev('location.href'), '|', text.slice(0, 160).replace(/\n+/g, ' | '));
  if (!/reached|short/.test(text)) process.exitCode = 1;
  // The line to the Windows part: it must answer, and refuse what it should refuse. Nothing is saved.
  const ask = m => ev(`new Promise(r=>{const w=chrome.webview,f=e=>{const d=JSON.parse(e.data);if(d.id===${n + 900}){w.removeEventListener('message',f);r(JSON.stringify(d.error??d.result))}};w.addEventListener('message',f);w.postMessage(JSON.stringify({id:${n + 900},...${JSON.stringify(m)}}))})`);
  const checks = [[{ method: 'status' }, /"redirect":"armordesk:\/\/signin"/], [{ method: 'saveKeys', apiKey: '', clientId: 'x' }, /Fill in the API key/],
    [{ method: 'api', path: '/App/OAuth/Token/' }, /isn't allowed/], [{ method: 'openDim', url: 'https://example.com/loadouts?loadout=1' }, /isn't allowed/], [{ method: 'nonsense' }, /Unknown request/],
    [{ method: 'api', path: '/D1/Platform/App/OAuth/Token/' }, /isn't allowed/], [{ method: 'api', path: '/D1/Platform/Destiny/%2e%2e/App/' }, /isn't allowed/],
    [{ method: 'installUpdate' }, /no update to install/]];
  if (!JSON.parse(await ask({ method: 'status' })).signedIn) checks.push(...['/Destiny2/Manifest/', '/D1/Platform/Destiny/2/MyAccount/Vault/'].map(path => [{ method: 'api', path }, /Sign in to Bungie first/]));
  for (const [m, want] of checks) { const a = await ask(m), good = want.test(JSON.parse('"x"') && a); console.log(good ? 'ok' : 'WRONG', m.method, m.path ?? '', a); if (!good) process.exitCode = 1; }
  if (process.argv.includes('--built-in')) { // a release must come with the Bungie app everyone signs in through
    const { builtIn, configured } = JSON.parse(await ask({ method: 'status' })), good = builtIn && configured;
    console.log(good ? 'ok' : 'WRONG', 'the Bungie app is built in'); if (!good) process.exitCode = 1;
  }
  const pics = await ev(`(async()=>{document.getElementById('exotic').click();let n=0;for(let i=0;i<40&&!n;i++){await new Promise(r=>setTimeout(r,250));n=[...document.querySelectorAll('#pickBody img')].filter(i=>i.naturalWidth).length}document.getElementById('pickClose').click();return n})()`);
  console.log(pics ? 'ok' : 'WRONG', 'exotic pictures loaded:', pics); if (!pics) process.exitCode = 1;
  const sets = await ev(`(()=>{document.getElementById('sets').click();const p=()=>document.querySelectorAll('#pickBody [data-pick]');p()[0].click();p()[2].click();const full=p()[4].disabled;document.getElementById('pickOk').click();return full+' '+document.querySelectorAll('#bonus .perk').length})()`);
  console.log(sets === 'true 2' ? 'ok' : 'WRONG', 'two set bonuses chosen, no room for a third:', sets); if (sets !== 'true 2') process.exitCode = 1;
  const old = await ev(`(async()=>{const q=s=>document.querySelector(s);q('[data-game=d1]').click();q('#views1 [data-v=ideal]').click();let t='';for(let i=0;i<40&&!/Tier/.test(t);i++){await new Promise(r=>setTimeout(r,250));t=q('#result1 h1')?.innerText??''}const seen=q('#d2').hidden&&!q('#d1').hidden;q('[data-game=d2]').click();return t+' '+seen})()`);
  console.log(old === 'Tier 12: 5 / 5 / 2 true' ? 'ok' : 'WRONG', 'Destiny 1:', old); if (old !== 'Tier 12: 5 / 5 / 2 true') process.exitCode = 1;
  const copy = await ev(`navigator.permissions.query({name:'clipboard-write'}).then(p=>p.state)`); // asked, not tried: that would replace the user's clipboard
  console.log(copy === 'granted' ? 'ok' : 'WRONG', 'may copy text:', copy); if (copy !== 'granted') process.exitCode = 1;
  // The sign-in window must open Bungie's page. Made-up keys, in the test's own data folder.
  if (process.argv.includes('--signin')) {
    const st = JSON.parse(await ask({ method: 'status' }));
    if (!st.builtIn) await ask({ method: 'saveKeys', apiKey: 'test', clientId: '1', clientSecret: 'test' });
    console.log('built-in keys:', st.builtIn);
    // Through the user's own browser (not opened here). Windows starts ArmorDesk again with the address, and that one passes it on.
    const page = JSON.parse(await ask({ method: 'openSignIn' })).page, state = new URL(page).searchParams.get('state'), back = 'armordesk://signin/?code=test&state=';
    const again = JSON.parse(await ask({ method: 'openSignIn', again: true })).page, urls = /^https:\/\/www\.bungie\.net\/en\/OAuth\/Authorize\?[^&]*&response_type=code&state=[0-9A-F]{32}$/.test(page) && again === page + '&reauth=true';
    console.log(urls ? 'ok' : 'WRONG', 'sign-in page, and asking for the account'); if (!urls) process.exitCode = 1;
    for (const [address, want] of [[back + 'x', /another sign-in/], [back, /another sign-in/], ['armordesk://other?code=test&state=' + state, /isn't an address/], ['armordesk://signin?error=x&state=' + state, /didn't give access/],
      [back + state, /Bungie('s sign-in service| didn't accept)/], [back + state, /another sign-in/]]) {
      const answer = ask({ method: 'waitSignIn' }); await wait(200); const started = Date.now();
      const code = await new Promise(r => spawn(process.env.APP ?? 'publish/ArmorDesk.exe', ['--data=' + data, address]).on('exit', r)), a = await answer, good = code === 0 && want.test(a);
      console.log(good ? 'ok' : 'WRONG', 'browser comes back:', a, Date.now() - started + ' ms'); if (!good) process.exitCode = 1;
    }
    const waits = ask({ method: 'waitSignIn' }); await wait(100); await ask({ method: 'cancelSignIn' }); await waits; console.log('ok cancelled');
    const no = await ask({ method: 'openSignIn', open: true, browser: 'C:\\Windows\\notepad.exe' }); // only browsers from Windows' own list, by name
    console.log(/isn't on this PC/.test(no) ? 'ok' : 'WRONG', 'other programs are refused', no, st.browsers); if (!/isn't on this PC/.test(no) || !st.browsers.length) process.exitCode = 1;
    ev(`chrome.webview.postMessage(JSON.stringify({id:1,method:'signIn'}))`);
    let hit; for (let i = 0; i < 30 && !hit; i++) { await wait(500); hit = (await fetch('http://127.0.0.1:9377/json').then(r => r.json())).find(p => /^https:\/\/([\w-]+\.)*bungie\.net\//.test(p.url)); }
    console.log(hit ? 'ok sign-in window opened ' + new URL(hit.url).host + new URL(hit.url).pathname : 'WRONG sign-in window stayed blank'); if (!hit) process.exitCode = 1;
  }
  ws.close();
} finally {
  app.kill();
  for (let i = 0; i < 20; i++) { await wait(500); try { rmSync(data, { recursive: true, force: true }); break; } catch { /* the browser part is still closing */ } }
}
