import { FRAGMENTS, ASPECTS, SUBCLASSES, SETS, MODS } from './data.js';
import { ARMOR } from './data-account.js';
import { STATS, FONT_BONUS, SLOT_NAMES, fragmentStats } from './solver.js';
import { plan } from './planner.js';
import { capacity, aspectNeeds, fragmentNeeds, lowerText } from './needs.js';
import { readProfile, pickMembership, PROFILE_COMPONENTS, CLASSES } from './account.js';
import { planEquip, runSteps, modVersion } from './equip.js';
import { host, bungie, read, available } from './host.js';
import { dimLink } from './dim.js';
import { setSearch, sourceText } from './sources.js';
import { createD1 } from './d1/screen.js';
import { NAME, cap, plural, effects, picture, armorPicture, buildHtml, buildText } from './view.js';

const $ = id => document.getElementById(id);
const each = v => Object.fromEntries(STATS.map(s => [s, v]));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ENERGY = 11, STAT_MOD_COST = 3;

const DEFAULTS = {
  targets: { ...each(0), weapons: 150, health: 100, grenade: 100 }, must: each(false), extra: '',
  exotic: 'any', set0: 0, count0: 2, set1: 0, balancedOnly: false, cls: 'hunter', subclass: 'prismatic', aspects: [], suggest: true,
  fragments: {}, mods: SLOT_NAMES.map(() => ['', '', '']), other: each(0), countBoosts: false, view: 'ideal', character: '', browser: '', game: 'd2',
};
const KEY = 'armordesk.build';
let state = load();
function load() {
  const d = structuredClone(DEFAULTS);
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)) ?? {};
    for (const k of Object.keys(d)) {
      if (typeof saved[k] !== typeof d[k] || Array.isArray(saved[k]) !== Array.isArray(d[k])) continue;
      d[k] = d[k] && typeof d[k] === 'object' && !Array.isArray(d[k]) ? { ...d[k], ...saved[k] } : saved[k];
    }
  } catch { /* unreadable: start fresh */ }
  return tidy(d);
}
/** Drops choices that don't exist (any more). */
function tidy(d) {
  if (!ASPECTS[d.cls]?.[d.subclass]) { d.cls = DEFAULTS.cls; d.subclass = DEFAULTS.subclass; }
  const list = ASPECTS[d.cls][d.subclass];
  d.aspects = d.aspects.filter(a => list.some(x => x.id === a)).slice(0, 2);
  d.mods = SLOT_NAMES.map((_, s) => [0, 1, 2].map(n => MODS[s].some(m => m.name === d.mods[s]?.[n]) ? d.mods[s][n] : ''));
  for (const k of ['set0', 'set1']) if (!SETS.some(s => s.id === d[k])) d[k] = 0;
  d.fragments = trim(d, capacity(list, []));
  return d;
}
/** The chosen fragments that fit in this many slots. Ones that raise no stat go first. */
function trim(d, slots) {
  const out = { ...d.fragments }, raises = f => Object.values(fragmentStats(f, d.cls)).some(v => v > 0);
  const on = FRAGMENTS[d.subclass].filter(f => out[f.id] === 'on').sort((a, b) => raises(b) - raises(a));
  for (const f of on.slice(slots)) delete out[f.id];
  return out;
}
const aspectList = () => ASPECTS[state.cls][state.subclass];
const frags = () => FRAGMENTS[state.subclass];
const fonts = s => state.mods.flat().filter(m => m === `${NAME[s]} Font`).length;
const boostOf = s => FONT_BONUS[Math.min(3, fonts(s))] + state.other[s];

// ---- solver workers -------------------------------------------------------------------------
const pool = Array.from({ length: Math.min(4, Math.max(2, (navigator.hardwareConcurrency || 4) - 2)) }, () => ({ worker: null, job: null }));
let queue = [], jobId = 0;
function run(input) { return new Promise((ok, fail) => { queue.push({ id: ++jobId, input, ok, fail }); pump(); }); }
function pump() {
  for (const slot of pool) {
    if (slot.job || !queue.length) continue;
    if (!slot.worker) {
      slot.worker = new Worker('worker.js', { type: 'module' });
      slot.worker.onmessage = ({ data }) => {
        const job = slot.job; slot.job = null;
        if (job?.id === data.id) data.error ? job.fail(new Error(data.error)) : job.ok(data.result);
        pump();
      };
      slot.worker.onerror = e => {
        const job = slot.job; slot.job = null; slot.worker.terminate(); slot.worker = null;
        job?.fail(new Error(e.message || 'The solver could not start.')); pump();
      };
    }
    slot.job = queue.shift();
    slot.worker.postMessage({ id: slot.job.id, input: slot.job.input });
  }
}
function cancelAll() { // abandoned jobs simply never answer
  queue = [];
  for (const slot of pool) if (slot.job) { slot.worker.terminate(); slot.worker = null; slot.job = null; }
}

// ---- calculation ----------------------------------------------------------------------------
let turn = 0, timer, results = {};
let locks = {}; // view -> what its targets can't do without: aspectNeeds() plus {fragments: {id: missing}, full}
function changed() {
  save(); clearTimeout(timer); equipState = null; turn++; // late answers to the old question no longer count
  $('result').classList.add('busy'); timer = setTimeout(calculate, 200);
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage is off */ } }

const exotics = cls => { // name -> {name, slot, hashes}
  const m = new Map();
  for (const [h, a] of Object.entries(ARMOR)) if (a[3] && CLASSES[a[2]] === cls) {
    if (!m.has(a[0])) m.set(a[0], { name: a[0], slot: a[1], hashes: [], ownedOnly: a[1] === 4 }); // exotic class items have rolls of their own
    m.get(a[0]).hashes.push(+h);
  }
  return m;
};
const chosenSets = () => {
  const at = id => SETS.findIndex(s => s.id === id), out = [];
  if (state.set0) out.push({ set: at(state.set0), count: state.count0 });
  if (state.set0 && state.count0 === 2 && state.set1 && state.set1 !== state.set0) out.push({ set: at(state.set1), count: 2 });
  return out;
};
const myArmor = () => account ? account.armor.filter(a => a.cls === state.cls) : [];

async function calculate() {
  const mine = ++turn; cancelAll(); results = {};
  const settle = () => { if (mine === turn) { draw(); drawSubclass(); } };
  if (!STATS.some(s => state.targets[s] > 0) && !state.extra) { results.message = ['Set a stat target', 'Move a slider on the left and the best armor for it appears here.']; locks = {}; return settle(); }
  const exotic = ['none', 'any'].includes(state.exotic) ? state.exotic : exotics(state.cls).get(state.exotic) ?? 'any';
  const input = {
    targets: { ...state.targets }, must: { ...state.must }, extra: state.extra || null, cls: state.cls, subclass: state.subclass,
    fragments: { ...state.fragments }, suggest: state.suggest, exotic, sets: chosenSets(), balancedOnly: state.balancedOnly,
    boosts: state.countBoosts ? Object.fromEntries(STATS.map(s => [s, boostOf(s)])) : each(0),
    owned: myArmor().map(({ id, hash, slot, exotic, set, stats, off, tuned }) => ({ id, hash, slot, exotic, set, stats, off, tuned })),
  };
  const byId = new Map(myArmor().map(a => [a.id, a]));
  const picks = [...state.aspects], list = aspectList(), top = capacity(list, []), active = state.view === 'mine' && account ? 'mine' : 'ideal';
  /** Solves one view: first with the aspects as chosen, and again when the targets turn out to need other ones. */
  async function solveView(view, base, ready) {
    let settled = false, attempt = 0, q, r;
    const show = (r, n, aspects, slots) => {
      if (mine !== turn || n !== attempt) return;
      if (!r.none) for (const p of r.pieces) if (p.owned) p.owned = byId.get(p.owned.id);
      results[view] = { ...r, aspects, slots, checking: r.checking || (!r.none && !settled) }; draw();
    };
    const solve = async aspects => {
      const n = ++attempt, slots = capacity(list, aspects); q = { ...base, slots, fragments: trim(state, slots) };
      const best = await plan(run, q, r => show(r, n, aspects, slots)); if (best.none) show(best, n, aspects, slots);
      return best;
    };
    try {
      const first = solve(picks); first.catch(() => {}); // reported below
      await ready;
      const asked = aspectNeeds(run, base, picks); asked.catch(() => {});
      // With every slot in use and still short, nothing can be required.
      const need = await Promise.race([asked, first.then(r => capacity(list, picks) === top && r.proven && (r.none || r.shortfall) ? null : asked)]);
      if (mine !== turn) return null;
      locks[view] = need && { ...need, fragments: {}, full: null };
      const aspects = need?.aspects ?? picks;
      if (capacity(list, aspects) !== capacity(list, picks)) r = await solve(aspects);
      else { r = await first; if (results[view]) results[view].aspects = aspects; }
      if (need && !r.none && !r.shortfall) { drawSubclass(); Object.assign(locks[view], await fragmentNeeds(run, q, r)); }
      settled = true; if (results[view] && mine === turn) results[view].checking = false;
      settle(); return { r, q };
    } catch (e) { if (mine === turn) { results[view] = { error: e.message }; locks[view] = null; settle(); } return null; }
  }
  const mineInput = { ...input, ownedOnly: true };
  const front = solveView(active, active === 'mine' ? mineInput : input);
  const back = !account ? null : active === 'mine' ? solveView('ideal', input, front) : solveView('mine', mineInput, front);
  const best = await (active === 'ideal' ? front : back);
  if (mine === turn && best?.r.tuned > 0) {
    const easy = await run({ ...best.q, balancedOnly: true, limit: 5 }).catch(() => null);
    if (mine === turn && easy && !easy.none && easy.pieces) { results.easy = easy; draw(); }
  }
}

function draw() {
  const el = $('result'), openDetails = el.querySelector('details')?.open;
  if (!account && state.view === 'mine' && results.message === undefined) results.mine = undefined;
  const status = v => { const r = results[v]; return !r ? '' : r.none ? 'No set fits' : r.error ? 'No result' : r.shortfall ? `${plural(r.shortfall, 'point')} short` : 'Reaches your targets'; };
  $('views').innerHTML = [['ideal', 'Ideal set', status('ideal')], ['mine', 'Best from my armor', account ? status('mine') : 'Connect your account']]
    .map(([v, label, s]) => `<button type="button" role="tab" data-v="${v}" aria-selected="${state.view === v}">${label}<small>${s || '&nbsp;'}</small></button>`).join('');
  const say = (h, p) => { el.classList.remove('busy'); el.innerHTML = `<h1>${esc(h)}</h1><p class="hint">${esc(p)}</p>`; drawEquip(); };
  if (results.message) return say(...results.message);
  if (state.view === 'mine' && !account) return say('See what your own armor can do', 'Connect your Bungie account at the top left. ArmorDesk then finds the best set in your vault and can equip it for you.');
  const r = results[state.view]; if (!r) return drawEquip();
  if (r.error) return say('No result', r.error);
  if (r.none) return say(state.view === 'mine' ? 'You don\'t own a set that fits' : 'These choices don\'t fit together', state.view === 'mine'
    ? 'You need a Tier 5 piece for every slot, with the exotic and set bonus you chose. Look at Ideal set to see what to farm, or loosen the exotic or set bonus.'
    : 'Check the exotic and the set bonuses. Exotic class items can only be used when you own one.');
  el.classList.remove('busy');
  el.innerHTML = buildHtml(r, { state, view: state.view, boostOf, easy: state.view === 'ideal' && !r.checking ? results.easy : null, required: locks[state.view]?.fragments, signedIn: !!account, characters: account?.characters ?? [], me: me()?.id, openDetails });
  $('copy').onclick = async () => {
    let done = true; try { await navigator.clipboard.writeText(buildText(r, state)); } catch { done = false; }
    if ($('copy')) $('copy').textContent = done ? 'Copied' : 'Copy failed';
    setTimeout(() => { if ($('copy')) $('copy').textContent = 'Copy build'; }, 1500);
  };
  $('dim').onclick = async () => {
    const url = dimLink(r, state, chosenSets(), account?.enabled);
    let done = true; try { if (window.chrome?.webview) await host('openDim', { url }); else window.open(url, '_blank', 'noopener'); } catch { done = false; }
    if ($('dim')) $('dim').textContent = done ? 'Opened in your browser' : 'Could not open DIM';
    setTimeout(() => { if ($('dim')) $('dim').textContent = 'Open in DIM'; }, 2500);
  };
  if ($('useEasy')) $('useEasy').onclick = () => { state.balancedOnly = $('balancedOnly').checked = true; changed(); };
  drawEquip();
}
$('views').onclick = e => { const v = e.target.closest('button')?.dataset.v; if (!v || v === state.view) return; state.view = v; equipState = null; save(); draw(); drawSubclass(); };

// ---- account --------------------------------------------------------------------------------
let account = null, member = null, login = { configured: false, signedIn: false }, accountBusy = '', accountError = '';
const mineByClass = () => (account?.characters ?? []).filter(c => c.cls === state.cls);
const me = () => mineByClass().find(c => c.id === state.character) ?? mineByClass()[0];

async function fetchAccount() {
  member ??= pickMembership(await read('/User/GetMembershipsForCurrentUser/'));
  if (!member) throw new Error('This Bungie account has no Destiny 2 profile.');
  return readProfile(await read(`/Destiny2/${member.membershipType}/Profile/${member.membershipId}/?components=${PROFILE_COMPONENTS}`));
}
async function refresh() {
  if (accountBusy) return; // one at a time
  accountBusy = 'Reading your vault…'; accountError = ''; drawAccount();
  if (state.game === 'd1') {
    try { await d1.refresh(); } catch (e) { accountError = e.message; login = await host('status').catch(() => login); if (!login.signedIn) d1.clear(); }
    accountBusy = ''; drawAccount(); if (state.game !== 'd1' && !account && login.signedIn) refresh(); return;
  }
  try { account = await fetchAccount(); if (!account.characters.length) throw new Error('No Destiny 2 characters found on this account.'); }
  catch (e) { accountError = e.message; login = await host('status').catch(() => login); if (!login.signedIn) account = null; }
  accountBusy = ''; drawAccount(); drawExotics(); drawMods(); changed(); if (state.game === 'd1' && !d1.loaded && login.signedIn) refresh();
}
// Signing in happens in the user's own browser, which comes back to ArmorDesk by itself.
let signingIn = 0, forgetful = false; // forgetful: after signing out, Bungie must ask for the account again
async function openBrowser(again) {
  $('signinError').textContent = '';
  try { await host('openSignIn', { open: true, browser: $('signinWhich').value, again }); } catch (e) { $('signinError').textContent = e.message; }
}
async function signIn() {
  const mine = ++signingIn, list = login.browsers ?? [];
  $('signinWhich').innerHTML = option('', 'Default browser') + list.map(b => option(b, b, b === state.browser)).join('');
  $('signin').showModal(); $('signinOpen').focus();
  await openBrowser(forgetful);
  while (mine === signingIn) {
    try { login = await host('waitSignIn'); if (mine === signingIn) return signedIn(); }
    catch (e) { if (mine === signingIn) $('signinError').textContent = e.message; await new Promise(r => setTimeout(r, 300)); }
  }
}
async function signedIn() { stopSignIn(); forgetful = false; account = member = null; d1.clear(); accountBusy = ''; await refresh(); }
function stopSignIn() { signingIn++; if ($('signin').open) $('signin').close(); }
async function signInHere() {
  stopSignIn(); host('cancelSignIn').catch(() => {});
  accountBusy = 'Waiting for the Bungie sign-in…'; accountError = ''; drawAccount();
  try { login = await host('signIn'); } catch (e) { accountBusy = ''; accountError = e.message; return drawAccount(); }
  await signedIn();
}
$('signinWhich').onchange = e => { state.browser = e.target.value; save(); };
$('signinOpen').onclick = () => openBrowser(forgetful); $('signinOther').onclick = () => openBrowser(forgetful = true);
$('signinHere').onclick = signInHere; $('signinCancel').onclick = () => $('signin').close();
$('signin').onclose = () => { signingIn++; host('cancelSignIn').catch(() => {}); };
function drawAccount() {
  const el = $('account'); if (!available) { el.hidden = true; return; }
  const name = member ? esc(member.bungieGlobalDisplayName || member.displayName || 'your account') : '';
  const owned = myArmor().length;
  const old = state.game === 'd1', have = old ? d1.loaded : !!account;
  const left = accountBusy ? `<p class="hint">${accountBusy}</p>`
    : old && have ? d1.accountHtml()
    : have ? `<div><strong>${name}</strong><small>${plural(owned, `Tier 5 ${state.cls} piece`)} found${account.differs ? `. ${plural(account.differs, 'piece')} on your account add up differently than the game shows, so check those` : ''}</small></div>`
    : `<p class="hint">${login.signedIn ? 'Your vault isn\'t loaded.' : 'Connect to use the armor you own.'}</p>`;
  el.innerHTML = left + (accountBusy ? '' : `<span class="btns">${old ? d1.platformHtml() : ''}${have || login.signedIn ? '<button type="button" id="again">Refresh</button><button type="button" id="out" class="danger">Sign out</button>'
    : `<button type="button" id="in" class="primary">${login.builtIn ? 'Sign in with Bungie' : login.configured ? 'Sign in' : 'Connect Bungie account'}</button>${login.configured && !login.builtIn ? '<button type="button" id="edit" class="quiet">Change keys</button>' : ''}`}</span>`)
    + (accountError ? `<p class="error" role="alert">${esc(accountError)}</p>` : '');
  const on = (id, f) => { if ($(id)) $(id).onclick = f; }, keys = () => { $('redirect').textContent = login.redirect ?? ''; $('keysError').textContent = ''; $('keys').showModal(); };
  if ($('platform1')) $('platform1').onchange = e => { d1.setPlatform(+e.target.value); refresh(); };
  on('again', refresh); on('in', () => login.configured ? signIn() : keys()); on('edit', keys);
  on('out', async () => { login = await host('signOut'); forgetful = true; account = member = null; d1.clear(); accountError = ''; drawAccount(); drawExotics(); drawMods(); changed(); });
}
$('openKeys').onclick = () => host('openKeysPage');
$('saveKeys').onclick = async () => {
  try { login = await host('saveKeys', { apiKey: $('apiKey').value, clientId: $('clientId').value, clientSecret: $('clientSecret').value }); }
  catch (e) { $('keysError').textContent = e.message; return; }
  for (const id of ['apiKey', 'clientId', 'clientSecret']) $(id).value = '';
  $('keys').close(); signIn();
};

// ---- equip ----------------------------------------------------------------------------------
let equipState = null; // {steps, warnings, status: [], running, note}
function drawEquip() {
  const el = $('equip'), r = results[state.view];
  if (!account || !r?.pieces || r.checking) { el.innerHTML = ''; return; }
  const own = r.pieces.filter(p => p.owned).length, chars = mineByClass(), s = equipState;
  if (!chars.length) { el.innerHTML = `<h2>Equip</h2><p class="hint">You don't have a ${cap(state.cls)}.</p>`; return; }
  const label = own === 5 ? 'Prepare to equip' : own ? `Prepare the ${plural(own, 'piece')} you own` : 'Prepare subclass';
  el.innerHTML = `<h2>Equip</h2>
    <p class="hint">Puts on the armor, all mods${r.aspects.length ? ', aspects' : ''} and fragments. Fragments you already have on stay in free slots, unless they lower a stat. Your character must be in orbit, in a social space such as the Tower, or out of the game.</p>
    <div class="equipbar">${chars.length > 1 ? `<select id="who" aria-label="Character">${chars.map((c, n) => `<option value="${c.id}" ${c.id === me().id ? 'selected' : ''}>${cap(c.cls)} ${n + 1}, power ${c.light}</option>`).join('')}</select>` : ''}
      ${s?.steps?.length && !s.finished ? `<button type="button" id="start" class="primary" ${s.running ? 'disabled' : ''}>${s.running ? 'Equipping…' : 'Equip now'}</button><button type="button" id="cancel" class="quiet" ${s.running ? 'hidden' : ''}>Cancel</button>`
        : `<button type="button" id="prepare" class="primary" ${s?.loading ? 'disabled' : ''}>${s?.loading ? 'Checking your character…' : label}</button>`}</div>
    ${s?.note ? `<p role="status"><strong>${esc(s.note)}</strong></p>` : ''}
    ${(s?.warnings ?? []).map(w => `<p class="warn">${esc(w)}</p>`).join('')}
    ${s?.steps?.length ? `<ul class="steps">${s.steps.map((x, n) => `<li data-s="${s.status[n]?.[0] ?? ''}"><span>${esc(x.text)}${s.status[n]?.[1] ? `<br><small class="down">${esc(s.status[n][1])}</small>` : ''}</span></li>`).join('')}</ul>` : ''}`;
  if ($('who')) { $('who').disabled = !!s?.running; $('who').onchange = e => { state.character = e.target.value; equipState = null; save(); draw(); }; }
  if ($('prepare')) $('prepare').onclick = prepare;
  if ($('cancel')) $('cancel').onclick = () => { equipState = null; drawEquip(); };
  if ($('start')) $('start').onclick = start;
}
/** The equip steps for the shown build, based on where everything is right now. */
async function stepsNow(r) {
  account = await fetchAccount();
  const byId = new Map(account.armor.map(a => [a.id, a])), gone = [];
  const pieces = r.pieces.filter(p => p.owned).flatMap(p => {
    const item = byId.get(p.owned.id); if (!item) { gone.push(p.owned.name); return []; }
    return [{ item, mod: p.mod, tuning: p.tuning, mods: state.mods[p.slot].filter(Boolean) }];
  });
  const out = planEquip(account, { characterId: me().id, membershipType: member.membershipType, pieces,
    subclass: { cls: state.cls, element: state.subclass, aspects: r.aspects, fragments: [...r.locked, ...r.suggested].map(f => f.id) } });
  for (const g of gone) out.warnings.push(`${g} isn't on your account any more. Refresh and calculate again.`);
  return out;
}
async function prepare() {
  const r = results[state.view], mine = equipState = { loading: true, steps: [], warnings: [], status: [] }; drawEquip();
  try {
    const p = await stepsNow(r); if (equipState !== mine) return;
    equipState = { ...p, status: [], note: p.steps.length ? `${plural(p.steps.length, 'step')}, about ${plural(Math.ceil(p.steps.reduce((t, s) => t + s.wait + 400, 0) / 1000), 'second')}.` : 'Your character already has this build.' };
  } catch (e) { if (equipState === mine) equipState = { steps: [], status: [], warnings: [], note: e.message }; }
  drawEquip();
}
async function start() {
  const r = results[state.view], s = equipState; s.running = true; s.note = ''; $('left').inert = $('views').inert = true; drawEquip();
  const res = await runSteps(s.steps, bungie, (n, st, msg) => { s.status[n] = [st, msg]; drawEquip(); });
  s.note = 'Checking the result…'; drawEquip();
  let left = null;
  try { left = await stepsNow(r); if (left.steps.length && !res.failed.length) { await new Promise(x => setTimeout(x, 4000)); left = await stepsNow(r); } } catch { /* reported below */ }
  s.running = false; s.finished = true; $('left').inert = $('views').inert = false;
  s.note = res.stopped ? `Stopped: ${res.stopped}` : res.failed.length ? `Done, but ${plural(res.failed.length, 'step')} didn't work.`
    : !left ? 'All steps went through. I could not read your character again to check.'
    : left.steps.length ? `All steps went through, but the game still shows ${plural(left.steps.length, 'difference')}. It can lag a minute; prepare again to check.` : 'Done. Your character wears this build.';
  drawAccount(); draw();
}

// ---- setup form -----------------------------------------------------------------------------
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(+v || 0)));
const option = (value, label, on, off) => `<option value="${esc(value)}" ${on ? 'selected' : ''} ${off ? 'disabled' : ''}>${esc(label)}</option>`;

function drawSetup() {
  $('targets').innerHTML = STATS.map(s => `<div class="target"><label for="r-${s}">${NAME[s]}</label>
    <input type="range" id="r-${s}" min="0" max="200" step="5" value="${state.targets[s]}">
    <input type="number" id="n-${s}" min="0" max="200" value="${state.targets[s]}" aria-label="${NAME[s]} target">
    <button type="button" class="star" id="m-${s}" aria-pressed="${state.must[s]}" aria-label="${NAME[s]} comes first" title="Reach this one first">${state.must[s] ? '★' : '☆'}</button></div>`).join('');
  for (const s of STATS) {
    const range = $('r-' + s), num = $('n-' + s), star = $('m-' + s);
    const set = v => { state.targets[s] = v; budget(); changed(); };
    range.oninput = () => { num.value = range.value; set(+range.value); };
    num.oninput = () => { const v = clamp(num.value, 0, 200); range.value = v; set(v); };
    num.onblur = () => { num.value = state.targets[s]; };
    star.onclick = () => { state.must[s] = !state.must[s]; star.setAttribute('aria-pressed', state.must[s]); star.textContent = state.must[s] ? '★' : '☆'; changed(); };
  }
  $('extra').innerHTML = option('', 'whatever is easiest') + STATS.map(s => option(s, NAME[s])).join('');
  $('extra').value = state.extra; $('extra').onchange = e => { state.extra = e.target.value; changed(); };
  for (const k of ['balancedOnly', 'suggest', 'countBoosts']) { $(k).checked = state[k]; $(k).onchange = e => { state[k] = e.target.checked; changed(); }; }
  $('boosts').innerHTML = STATS.map(s => `<div class="boost"><label for="ot-${s}" style="justify-content:start;color:inherit;font-size:inherit">${NAME[s]}</label><small id="fb-${s}"></small>
    <input type="number" id="ot-${s}" min="-200" max="200" value="${state.other[s]}"></div>`).join('');
  for (const s of STATS) {
    $('ot-' + s).oninput = e => { state.other[s] = clamp(e.target.value, -200, 200); changed(); };
    $('ot-' + s).onblur = e => { e.target.value = state.other[s]; };
  }
  $('exotic').onclick = pickExotic; $('sets').onclick = pickSets;
  $('reset').onclick = () => { locks = {}; state = tidy({ ...structuredClone(DEFAULTS), view: state.view, character: state.character, browser: state.browser, game: state.game }); drawSetup(); changed(); };
  segment('cls', ['hunter', 'titan', 'warlock'], v => { state.cls = v; state.aspects = []; if (state.exotic !== 'none') state.exotic = 'any'; });
  segment('subclass', Object.keys(FRAGMENTS).sort((a, b) => (a !== 'prismatic') - (b !== 'prismatic') || a.localeCompare(b)), v => { state.subclass = v; state.aspects = []; });
  drawExotics(); drawSets(); drawSubclass(); drawMods(); drawAccount(); budget();
}
function segment(id, values, pick) {
  $(id).innerHTML = values.map(v => `<button type="button" role="radio" data-v="${v}" aria-checked="${state[id] === v}">${cap(v)}</button>`).join('');
  $(id).onclick = e => {
    const v = e.target.closest('[data-v]')?.dataset.v; if (!v || v === state[id]) return;
    pick(v); locks = {}; tidy(state);
    for (const b of $(id).children) b.setAttribute('aria-checked', b.dataset.v === v);
    drawSubclass(); drawExotics(); drawAccount(); changed();
  };
}
const exoticList = () => {
  const have = new Set(myArmor().filter(a => a.exotic).map(a => a.name));
  return [...exotics(state.cls).values()].filter(x => !x.ownedOnly || have.has(x.name)).map(x => ({ ...x, have: have.has(x.name) }))
    .sort((a, b) => a.slot - b.slot || a.name.localeCompare(b.name));
};
function drawExotics() {
  const x = exoticList().find(x => x.name === state.exotic);
  if (!x && state.exotic !== 'none') state.exotic = 'any';
  $('exotic').innerHTML = x ? `${armorPicture(x.hashes[0])}<span>${esc(x.name)}<small>${SLOT_NAMES[x.slot]}${account && !x.have ? ', not owned' : ''}</small></span>`
    : `<span>${state.exotic === 'none' ? 'No exotic' : 'Any exotic'}</span>`;
}
const bonusHtml = b => `${picture(b.icon)}<span><b>${b.count} pieces: ${esc(b.name)}</b><small>${esc(b.text)}</small></span>`;
function drawSets() {
  const l = chosenSets().map(c => ({ ...c, s: SETS[c.set] }));
  $('sets').innerHTML = `<span>${l.map(c => `${esc(c.s.name)}<small>${c.count} pieces</small>`).join('') || 'No set bonus'}</span>`;
  $('bonus').innerHTML = l.flatMap(c => c.s.bonuses.filter(b => b.count <= c.count).map(b => `<div class="perk">${bonusHtml(b)}</div>`)).join('');
}

// ---- the window to choose an exotic or set bonus ----
let picker = null; // {render(match, query), pick(value), mark?(), none?(), ok?()}; with ok() the window stays open until Confirm
function openPicker(title, hint, filter, render, pick, many) {
  picker = { render, pick, ...many }; $('pickFoot').hidden = !many;
  $('pickTitle').textContent = title; $('pickHint').textContent = hint; $('pickHint').hidden = !hint;
  $('pickFilter').value = ''; $('pickFilter').placeholder = filter; $('pickFilter').setAttribute('aria-label', filter);
  fillPicker(); $('picker').showModal();
  const now = $('pickBody').querySelector('[aria-pressed=true]');
  if (now) now.scrollIntoView({ block: 'center' }); else $('pickBody').scrollTop = 0;
}
function fillPicker() {
  const words = $('pickFilter').value.toLowerCase().split(/\s+/).filter(Boolean);
  $('pickBody').innerHTML = picker.render(text => words.every(w => text.toLowerCase().includes(w)), $('pickFilter').value) || '<p class="hint">Nothing matches. Try fewer or other words.</p>';
  picker.mark?.();
}
$('pickFilter').oninput = fillPicker;
$('pickClose').onclick = () => $('picker').close();
$('picker').onclick = e => {
  if (e.target === $('picker')) return $('picker').close(); // beside the window
  const b = e.target.closest('[data-pick]'); if (!b) return;
  if (!picker.ok) $('picker').close();
  picker.pick(b.dataset.pick);
};
$('pickNone').onclick = () => picker.none();
$('pickOk').onclick = () => { $('picker').close(); picker.ok(); };
function pickExotic() {
  const list = exoticList(), plain = (v, label) => `<button type="button" data-pick="${v}" aria-pressed="${state.exotic === v}">${label}</button>`;
  openPicker('Choose an exotic', 'Exotic class items appear here once you own one.', 'Search by name', match => {
    const groups = SLOT_NAMES.map((n, s) => {
      const l = list.filter(x => x.slot === s && match(x.name)); if (!l.length) return '';
      return `<h3>${n}</h3><div class="tiles">${l.map(x => `<button type="button" class="tile${account && !x.have ? ' missing' : ''}" data-pick="${esc(x.name)}" aria-pressed="${state.exotic === x.name}">${armorPicture(x.hashes[0])}<span>${esc(x.name)}</span>${account && !x.have ? '<small>Not owned</small>' : ''}</button>`).join('')}</div>`;
    }).join('');
    return groups && `<div class="line plain">${plain('any', 'Any exotic')}${plain('none', 'No exotic')}</div>${groups}`;
  }, v => { state.exotic = v; drawExotics(); $('exotic').focus(); changed(); });
}
const MAX_SET_PIECES = 4;
function pickSets() {
  const have = {}; // set index -> slots with a piece of it
  for (const a of myArmor()) if (a.set >= 0) (have[a.set] ??= new Set()).add(a.slot);
  const draft = new Map(chosenSets().map(c => [SETS[c.set].id, c.count])); // set id -> 2 or 4 pieces
  const total = () => [...draft.values()].reduce((t, n) => t + n, 0);
  const mark = () => { // shows the choice without drawing the list again
    const left = MAX_SET_PIECES - total();
    for (const b of $('pickBody').querySelectorAll('[data-pick]')) {
      const [id, count] = b.dataset.pick.split(':').map(Number), now = draft.get(id) ?? 0;
      b.setAttribute('aria-pressed', now >= count); b.disabled = now < count && count - now > left;
    }
    const names = [...draft].map(([id, n]) => `${esc(SETS.find(s => s.id === id).name)} (${n})`).join(' + ');
    $('pickCount').innerHTML = `<b>${total()} of ${MAX_SET_PIECES} pieces chosen</b><small>${names ? `${names}, ${plural(5 - total(), 'free piece')}` : 'No set bonus, only stats matter'}</small>`;
    $('pickNone').disabled = !draft.size;
  };
  openPicker('Choose set bonuses', 'Choose one 4-piece bonus, one or two 2-piece bonuses, or none. A 4-piece bonus includes the 2-piece bonus of that set. You can search for a source too, such as PvP, raids or Vault of Glass.', 'Search name, effect or source', (_, query) => {
    const match = setSearch(query), cards = SETS.map((s, n) => !match(s) ? ''
      : `<article><h3><span>${esc(s.name)}${s.source ? `<small>${esc(sourceText(s))}</small>` : ''}</span>${account ? `<small>You own ${have[n]?.size ?? 0} of 5 pieces</small>` : ''}</h3>${s.bonuses.map(b =>
        `<button type="button" class="perk" data-pick="${s.id}:${b.count}">${bonusHtml(b)}</button>`).join('')}</article>`).join('');
    return cards && `<div class="sets">${cards}</div>`;
  }, v => {
    const [id, count] = v.split(':').map(Number), next = (draft.get(id) ?? 0) >= count ? count - 2 : count;
    if (next) draft.set(id, next); else draft.delete(id);
    mark();
  }, { mark, none: () => { draft.clear(); mark(); $('pickOk').focus(); }, ok: () => {
    const [one, two] = [...draft];
    state.set0 = one?.[0] ?? 0; state.count0 = one?.[1] ?? 2; state.set1 = two?.[0] ?? 0;
    drawSets(); $('sets').focus(); changed();
  } });
}
function drawSubclass() {
  for (const b of $('subclass').children) b.innerHTML = `${picture(SUBCLASSES[state.cls][b.dataset.v].icon)}<span>${cap(b.dataset.v)}</span>`; // every class has its own icons
  const focus = document.activeElement?.closest('#aspects, #fragments') ? document.activeElement : null, { id: had, set: hadSet } = focus?.dataset ?? {}, where = focus?.closest('#aspects, #fragments').id;
  const list = aspectList(), lock = locks[state.view], worn = lock?.aspects ?? state.aspects, slots = capacity(list, worn), must = lock?.fragments ?? {};
  const free = m => { const t = lowerText(m, state.targets, NAME); return t ? ` To remove it, ${t}.` : ''; };
  const shown = trim(state, slots), n = frags().filter(f => shown[f.id] === 'on' || must[f.id]).length;
  $('slotUse').textContent = `${n} of ${slots} slots ${Object.keys(must).length ? 'taken by your picks and required fragments' : 'used'}${worn.length < 2 ? '. Fewer may fit, depending on your aspects' : ''}.`;
  const room = lock?.full && n < slots && lowerText(lock.full, state.targets, NAME);
  $('slotFull').textContent = room ? `Your targets also need the other ${slots - n === 1 ? 'slot' : `${slots - n} slots`} for stat fragments. To keep one free, ${room}.` : '';
  $('aspects').innerHTML = list.map(a => {
    const on = worn.includes(a.id), required = lock?.required[a.id], blocked = lock?.blocked[a.id], dropped = lock?.dropped.includes(a.id);
    const lower = blocked && lowerText(blocked, state.targets, NAME);
    const note = required ? `Required: your targets need its fragment slots.${free(required)}`
      : blocked || dropped ? `${dropped ? 'You picked this, but it' : 'This'} leaves too few fragment slots for your targets.${lower ? ` To use it, ${lower}.` : ''}` : '';
    return `<div class="frag"><span>${esc(a.name)}<br><span class="fx">${a.slots} fragment slots</span></span><span><button type="button" data-id="${a.id}" aria-pressed="${on}" ${required ? 'class="locked"' : ''} aria-label="${required ? 'Required' : 'Equip'} ${esc(a.name)}" ${required || (!on && (worn.length > 1 || blocked)) ? 'disabled' : ''}>${required ? 'Required' : 'Equip'}</button></span>${note ? `<p class="lock">${note}</p>` : ''}</div>`; }).join('');
  $('aspects').onclick = e => {
    const id = +e.target.dataset?.id; if (!id) return;
    const next = worn.includes(id) ? worn.filter(a => a !== id) : [...worn, id];
    state.aspects = next.filter(a => a === id || state.aspects.includes(a)); if (lock) Object.assign(lock, { aspects: next, dropped: [] });
    state.fragments = trim(state, capacity(list, next));
    drawSubclass(); changed();
  };
  const sum = f => Object.values(fragmentStats(f, state.cls)).reduce((t, v) => t + v, 0);
  const groups = [['Raises a stat', f => sum(f) > 0], ['Lowers a stat', f => sum(f) < 0], ['No stat change', f => sum(f) === 0]];
  $('fragments').innerHTML = groups.map(([title, test]) => {
    const list = frags().filter(test);
    return list.length ? `<h3>${title}</h3>` + list.map(f => {
      const s = shown[f.id], required = must[f.id];
      return `<div class="frag"><span>${esc(f.name)}<br><span class="fx">${effects(f, state.cls)}</span></span><span>
        <button type="button" data-id="${f.id}" data-set="on" aria-pressed="${s === 'on' || !!required}" ${required ? 'class="locked"' : ''} aria-label="${required ? 'Required' : 'Equip'} ${esc(f.name)}" ${required || (s !== 'on' && n >= slots) ? 'disabled' : ''}>${required ? 'Required' : 'Equip'}</button>
        ${sum(f) > 0 && !required ? `<button type="button" class="skip" data-id="${f.id}" data-set="off" aria-pressed="${s === 'off'}" aria-label="Skip ${esc(f.name)}">Skip</button>` : ''}</span>${required ? `<p class="lock">Required to meet your targets.${free(required)}</p>` : ''}</div>`;
    }).join('') : '';
  }).join('');
  $('fragments').onclick = e => {
    const { id, set } = e.target.dataset ?? {}; if (!id) return;
    if (state.fragments[id] === set) delete state.fragments[id]; else state.fragments[id] = set;
    drawSubclass(); changed();
  };
  if (had) $(where).querySelector(`[data-id="${had}"]${hadSet ? `[data-set="${hadSet}"]` : ''}`)?.focus();
}
function drawMods() {
  const cost = (slot, name) => name ? modVersion(slot, name, account?.enabled).cost : 0;
  $('mods').innerHTML = SLOT_NAMES.map((label, s) => {
    const used = STAT_MOD_COST + state.mods[s].reduce((t, m) => t + cost(s, m), 0);
    return `<div class="modrow"><span>${label}</span><small>${used} of ${ENERGY} energy</small><div class="three">${state.mods[s].map((m, n) =>
      `<select id="mod-${s}-${n}" aria-label="${label} mod ${n + 1}">${option('', 'Keep', !m)}${MODS[s].map(x => { const c = cost(s, x.name);
        return option(x.name, `${x.name} (${c})`, x.name === m, x.name !== m && used - cost(s, m) + c > ENERGY); }).join('')}</select>`).join('')}</div></div>`;
  }).join('');
  $('mods').onchange = e => { const [, s, n] = e.target.id.split('-'); state.mods[s][n] = e.target.value; drawMods(); $(e.target.id)?.focus(); changed(); };
  for (const s of STATS) { const n = fonts(s); $('fb-' + s).textContent = n ? `${plural(n, 'Font')}: +${FONT_BONUS[Math.min(3, n)]}` : ''; }
}
function budget() {
  const want = STATS.reduce((t, s) => t + state.targets[s], 0);
  $('budget').textContent = `You're asking for ${want} points. Five pieces with mods give 500, up to 515 with Balanced Tuning; fragments come on top.`;
}

// Pictures come from Bungie. Without internet the frame stays empty.
document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);

// ---- Destiny 1 or 2 -------------------------------------------------------------------------
const d1 = createD1({ openPicker, accountChanged: () => drawAccount() });
let shown1 = false;
function showGame() {
  const old = state.game === 'd1';
  for (const id of ['setup', 'd2']) $(id).hidden = old;
  for (const id of ['setup1', 'd1']) $(id).hidden = !old;
  for (const b of $('games').children) b.setAttribute('aria-checked', b.dataset.game === state.game);
  if (old && !shown1) { shown1 = true; d1.calculate(); }
  drawAccount();
}
$('games').onclick = e => {
  const g = e.target.dataset.game; if (!g || g === state.game) return;
  state.game = g; accountError = ''; save(); showGame(); $('left').scrollTop = 0;
  if (login.signedIn && !(g === 'd1' ? d1.loaded : account)) refresh();
};

showGame(); drawSetup(); calculate();
if (available) host('status').then(s => { login = s; drawAccount(); showVersion(s.version); if (s.signedIn) refresh(); }).catch(() => {});

// ArmorDesk looks for a new release when it starts and every six hours after that, or after 15 minutes when that failed. Nothing is installed without a click.
const released = v => /^\d+\.\d+\.\d+$/.test(v);
let updating = false, nextCheck;
function showVersion(version) {
  if (!version) return;
  $('about').hidden = false; $('version').textContent = `ArmorDesk ${version}`;
  $('checkUpdate').hidden = !released(version);
  if (!released(version)) return void ($('updateState').textContent = 'Test version, without updates');
  checkUpdate();
}
async function checkUpdate() {
  if (updating) return;
  clearTimeout(nextCheck); let hours = 6;
  $('updateState').textContent = 'Looking for updates…'; $('checkUpdate').disabled = true;
  try {
    const { update } = await host('checkUpdate');
    $('updateState').textContent = update ? `Version ${update.version} is available` : 'You have the newest version';
    if (!updating) offerUpdate(update);
  } catch (e) { $('updateState').textContent = e.message; hours = 0.25; }
  $('checkUpdate').disabled = false; nextCheck = setTimeout(checkUpdate, hours * 3600e3);
}
function offerUpdate(update, error = '') {
  const el = $('update'); el.hidden = !update; if (!update) return;
  el.innerHTML = `<span><strong>ArmorDesk ${esc(update.version)} is available.</strong>${error ? `<br><span class="down">${esc(error)}</span>` : ''}</span>
    <button type="button" id="notes" class="quiet">What's new</button>${update.installable ? '<button type="button" id="install" class="primary">Update now</button>' : ''}`;
  $('notes').onclick = () => host('openReleases').catch(() => {});
  if (update.installable) $('install').onclick = async () => {
    updating = true; el.innerHTML = `<span>Downloading ArmorDesk ${esc(update.version)}. It closes and opens again by itself.</span>`;
    try { await host('installUpdate'); } catch (e) { updating = false; offerUpdate(update, e.message); }
  };
}
$('checkUpdate').onclick = checkUpdate;
