// The Destiny 1 side of the window. Everything about Destiny 2 is in app.js.
import { ITEMS } from './data.js';
import { STATS, ABILITY, SLOTS, SPLIT, STAT_CAP, COOLDOWN, tier, tiers, rolled, quality, nodeBonus } from './rules.js';
import { fetchAccount, CLASSES, PLATFORM } from './account.js';
import { planEquip } from './equip.js';
import { runSteps } from '../equip.js';
import { bungie, read } from '../host.js';
import { cap, plural } from '../view.js';

const $ = id => document.getElementById(id), KEY = 'armordesk.d1';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const picture = icon => `<span class="pic">${icon ? `<img src="https://www.bungie.net/common/destiny_content/icons/${icon}" alt="" loading="lazy">` : ''}</span>`;
const DEFAULTS = { targets: [5, 5, 2], cls: 'hunter', exotic: 'any', infused: false, view: 'mine', character: '', platform: 0 };
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const every = (s, t) => [...new Set(COOLDOWN[s].map(l => clock(l[t])))].join(' or ');
const sum = v => v.reduce((a, b) => a + b, 0);
const PIECE_MAX = Math.max(...SPLIT) + 25; // a perfect chest piece

/** ui: {openPicker, accountChanged} from app.js. */
export function createD1({ openPicker, accountChanged }) {
  let state = load(), account = null, results = {}, turn = 0, equipState = null, worker = null, jobs = new Map(), next = 0;
  function load() {
    const d = structuredClone(DEFAULTS);
    try { const s = JSON.parse(localStorage.getItem(KEY)) ?? {}; for (const k in d) if (typeof s[k] === typeof d[k]) d[k] = s[k]; } catch { /* unreadable: start fresh */ }
    if (!CLASSES.includes(d.cls)) d.cls = DEFAULTS.cls;
    d.targets = [0, 1, 2].map(s => Math.min(5, Math.max(0, Math.round(+d.targets[s] || 0))));
    return d;
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage is off */ } };
  const chars = () => (account?.characters ?? []).filter(c => c.cls === state.cls);
  const me = () => chars().find(c => c.id === state.character) ?? chars()[0];
  const mine = () => { const level = Math.max(0, ...chars().map(c => c.level ?? 40)) || 40; return (account?.armor ?? []).filter(a => (!a.cls || a.cls === state.cls) && a.level <= level); };

  const exotics = () => {
    const m = new Map(), have = new Set(mine().filter(a => a.exotic).map(a => a.name));
    for (const [name, slot, cls, exotic, icon] of Object.values(ITEMS)) if (exotic && CLASSES[cls] === state.cls && !m.has(name)) m.set(name, { name, slot, icon, have: have.has(name) });
    return [...m.values()].sort((a, b) => a.slot - b.slot || a.name.localeCompare(b.name));
  };
  const chosenExotic = () => ['any', 'none'].includes(state.exotic) ? state.exotic : exotics().find(x => x.name === state.exotic) ?? 'any';

  // ---- calculation, in its own thread ----
  function ask(message) {
    worker ??= Object.assign(new Worker('d1/worker.js', { type: 'module' }), {
      onmessage: ({ data }) => { const j = jobs.get(data.id); jobs.delete(data.id); if (j) data.error ? j.fail(new Error(data.error)) : j.ok(data.result); },
      onerror: e => { for (const j of jobs.values()) j.fail(new Error(e.message || 'The calculation could not start.')); jobs.clear(); worker = null; },
    });
    return new Promise((ok, fail) => { jobs.set(++next, { ok, fail }); worker.postMessage({ ...message, id: next }); });
  }
  let timer;
  function changed() { save(); equipState = null; turn++; $('result1').classList.add('busy'); clearTimeout(timer); timer = setTimeout(calculate, 120); }
  async function calculate() {
    const now = ++turn, x = chosenExotic(), input = { owned: mine(), exotic: typeof x === 'object' ? { slot: x.slot, name: x.name } : x, infused: state.infused, me: me()?.id };
    results = {}; if (jobs.size) { worker?.terminate(); worker = null; jobs.clear(); } // an older question
    const views = state.view === 'mine' ? ['mine', 'ideal'] : ['ideal', 'mine'];
    for (const view of views) {
      if (view === 'mine' && !account) continue;
      try { const r = await ask({ view, input, targets: [...state.targets] }); if (now !== turn) return; results[view] = r; }
      catch (e) { if (now !== turn) return; results[view] = { error: e.message }; }
      draw();
    }
    if (!account) draw();
  }

  // ---- left side ----
  const option = (v, label, on) => `<option value="${esc(v)}" ${on ? 'selected' : ''}>${esc(label)}</option>`;
  function drawSetup() {
    $('cls1').innerHTML = ['hunter', 'titan', 'warlock'].map(v => `<button type="button" role="radio" data-v="${v}" aria-checked="${state.cls === v}">${cap(v)}</button>`).join('');
    $('cls1').onclick = e => { const v = e.target.closest('[data-v]')?.dataset.v; if (!v || v === state.cls) return; state.cls = v; if (state.exotic !== 'none') state.exotic = 'any'; drawSetup(); accountChanged(); changed(); };
    drawTargets(); drawExotic();
    $('infused').checked = state.infused; $('infused').onchange = e => { state.infused = e.target.checked; changed(); };
    $('exotic1').onclick = pickExotic;
    $('reset1').onclick = () => { state = { ...structuredClone(DEFAULTS), cls: state.cls, view: state.view, character: state.character, platform: state.platform }; drawSetup(); changed(); };
  }
  function drawTargets() {
    $('targets1').innerHTML = STATS.map((n, s) => `<div class="tiers"><span>${n}<small>${ABILITY[s]} ${every(s, state.targets[s])}</small></span>
      <div class="seg" role="radiogroup" aria-label="${n} tier">${[0, 1, 2, 3, 4, 5].map(t => `<button type="button" role="radio" data-s="${s}" data-t="${t}" aria-checked="${state.targets[s] === t}">${t}</button>`).join('')}</div></div>`).join('');
    const total = sum(state.targets);
    $('budget1').textContent = `You're asking for tier ${total}. ${total > 12 ? 'Even perfect armor stops at tier 12.' : 'Perfect armor reaches tier 12.'}`;
    $('targets1').onclick = e => {
      const { s, t } = e.target.dataset ?? {}; if (t === undefined) return;
      state.targets[s] = +t; drawTargets(); $('targets1').querySelector(`[data-s="${s}"][data-t="${t}"]`).focus(); changed();
    };
  }
  function drawExotic() {
    const x = chosenExotic(); if (x === 'any') state.exotic = 'any';
    $('exotic1').innerHTML = typeof x === 'object' ? `${picture(x.icon)}<span>${esc(x.name)}<small>${SLOTS[x.slot]}${account && !x.have ? ', not owned' : ''}</small></span>` : `<span>${x === 'none' ? 'No exotic' : 'Any exotic'}</span>`;
  }
  function pickExotic() {
    const list = exotics(), plain = (v, label) => `<button type="button" data-pick="${v}" aria-pressed="${state.exotic === v}">${label}</button>`;
    openPicker('Choose an exotic', 'Exotic class items don\'t count towards your one exotic, so they are used when they fit.', 'Search by name', match => {
      const groups = SLOTS.slice(0, 4).map((n, s) => {
        const l = list.filter(x => x.slot === s && match(x.name)); if (!l.length) return '';
        return `<h3>${n}</h3><div class="tiles">${l.map(x => `<button type="button" class="tile${account && !x.have ? ' missing' : ''}" data-pick="${esc(x.name)}" aria-pressed="${state.exotic === x.name}">${picture(x.icon)}<span>${esc(x.name)}</span>${account && !x.have ? '<small>Not owned</small>' : ''}</button>`).join('')}</div>`;
      }).join('');
      return groups && `<div class="line plain">${plain('any', 'Any exotic')}${plain('none', 'No exotic')}</div>${groups}`;
    }, v => { state.exotic = v; drawExotic(); $('exotic1').focus(); changed(); });
  }

  // ---- result ----
  function draw() {
    const el = $('result1'), r = results[state.view];
    const status = v => { const r = results[v]; return !r ? '' : r.none ? 'No complete set' : r.error ? 'No result' : r.missing ? `${plural(r.missing, 'tier')} short` : 'Reaches your tiers'; };
    $('views1').innerHTML = [['mine', 'Best from my armor', account ? status('mine') : 'Connect your account'], ['ideal', 'Ideal set', status('ideal')]]
      .map(([v, label, s]) => `<button type="button" role="tab" data-v="${v}" aria-selected="${state.view === v}">${label}<small>${s || '&nbsp;'}</small></button>`).join('');
    const say = (h, p) => { el.classList.remove('busy'); el.innerHTML = `<h1>${esc(h)}</h1><p class="hint">${esc(p)}</p>`; drawEquip(); };
    if (state.view === 'mine' && !account) return say('See what your own Destiny 1 armor can do', 'Sign in at the top left. ArmorDesk then finds the best set on your characters and in your vault, and can equip it for you.');
    if (!r) return drawEquip();
    if (r.error) return say('No result', r.error);
    if (r.none) return say('You don\'t have a complete set', `There is nothing for the ${SLOTS[r.slot].toLowerCase()} slot that fits your choices. Only armor of at least 280 light counts. Look at Ideal set to see what to find, or choose another exotic.`);
    el.classList.remove('busy'); el.innerHTML = resultHtml(r);
    $('copy1').onclick = async () => {
      let done = true; try { await navigator.clipboard.writeText(text(r)); } catch { done = false; }
      if ($('copy1')) $('copy1').textContent = done ? 'Copied' : 'Copy failed';
      setTimeout(() => { if ($('copy1')) $('copy1').textContent = 'Copy set'; }, 1500);
    };
    for (const b of el.querySelectorAll('[data-reach]')) b.onclick = () => { state.targets = b.dataset.reach.split('/').map(Number); drawTargets(); changed(); };
    drawEquip();
  }
  const where = i => {
    const c = account.characters.find(c => c.id === i.owner);
    return i.owner === 'vault' ? 'In the vault' : i.owner === me()?.id ? (i.equipped ? 'Wearing it' : 'Carrying it') : `On your ${c && c.cls !== state.cls ? '' : 'other '}${cap(c?.cls ?? 'character')}`;
  };
  function resultHtml(r) {
    const turnOn = r.pieces.filter(p => p.item && p.node !== null && p.item.active !== p.node), locked = turnOn.filter(p => p.item.ready[p.node] === false).length;
    const nodes = turnOn.length ? ` You still have to switch on ${plural(turnOn.length, 'stat node')} in the game${locked ? `; ${locked === turnOn.length ? 'they' : `${locked} of them`} may need more levels first` : ''}.` : '';
    const got = tiers(r.totals), total = sum(got), ideal = state.view === 'ideal';
    const what = !r.missing ? (ideal ? (r.farm ? `You need to find ${plural(r.farm, 'piece')}${r.quality < 100 ? `. Rolls of ${r.quality}% are good enough` : ' with a perfect roll'}.` : `You already own everything for this set.${nodes}`) : `You own everything for this.${nodes}`)
      : ideal ? 'Not even perfect armor reaches these tiers together. Lower one of them.' : 'This is the closest your own armor gets. The combinations below are what it can reach.';
    const bars = STATS.map((n, s) => {
      const v = r.totals[s], want = state.targets[s], pct = Math.min(100, v / STAT_CAP * 100), left = got[s] < 5 ? (got[s] + 1) * 60 - v : 0;
      return `<div class="stat" title="${n}: ${v}, tier ${got[s]}"><span>${n}</span><div class="track"><div class="bar" style="width:${pct}%"></div>${want ? `<div class="goal" style="left:${want * 20}%"></div>` : ''}</div>
        <b>T${got[s]}</b><span><span class="note ${got[s] < want ? 'miss' : ''}">${got[s] < want ? `${want * 60 - v} points below tier ${want}` : `${v} points${left ? `, ${left} to the next` : ''}`}</span><span class="note">${ABILITY[s]} ${every(s, got[s])}</span></span></div>`;
    }).join('');
    const reach = r.reach && !ideal ? `<section class="result-block"><h2>What your armor can reach</h2><p class="hint">Intellect / Discipline / Strength. Choose one to see that set.</p>
      <div class="reach">${r.reach.slice(0, 24).map(t => `<button type="button" data-reach="${t.join('/')}" aria-pressed="${t.every((v, k) => v === got[k])}">${t.join(' / ')}<small>Tier ${sum(t)}</small></button>`).join('')}</div></section>` : '';
    const pieces = r.pieces.map(p => {
      const i = p.item, x = !i && p.exotic ? chosenExotic() : null, def = i ? ITEMS[i.hash] : null;
      const kept = i ? rolled(i, state.infused) : { bonus: nodeBonus(p.slot, 400) };
      const stats = STATS.map((n, s) => { const plus = p.node === s ? kept.bonus : 0;
        return `<li title="${n}: ${p.v[s] - plus} from the armor${plus ? `, +${plus} from the stat node` : ''}"><span>${n}</span><span class="mini"><i style="width:${(p.v[s] - plus) / PIECE_MAX * 100}%"></i>${plus ? `<i class="plus" style="width:${plus / PIECE_MAX * 100}%"></i>` : ''}</span><b>${p.v[s]}</b></li>`; }).join('');
      const node = p.node === null ? '<dd>None</dd>' : `<dd>${STATS[p.node]}<small>${!i ? '' : i.active === p.node ? 'Already set' : i.ready[p.node] === false ? 'Level the piece first' : 'Set it in the game'}</small></dd>`;
      return `<li class="piece">${picture(def ? def[4] : x?.icon)}<div><small>${SLOTS[p.slot]}</small><strong>${esc(i?.name ?? x?.name ?? `${STATS[p.pair[0]]} and ${STATS[p.pair[1]]}`)}</strong>${p.exotic ? '<span class="tag">Exotic</span>' : ''}
        <small>${i ? `${i.light} light, ${quality(i)}% roll` : r.quality < 100 ? `At least a ${r.quality}% roll` : 'Perfect roll'}</small>${i ? `<span class="have">${where(i)}</span>` : account ? '<span>To find</span>' : ''}</div>
        <ul class="stats">${stats}</ul><dl><dt>Stat node</dt>${node}</dl></li>`;
    }).join('');
    const grow = r.pieces.filter(p => p.item?.infuse && p.item.light < 335).length;
    return `<div class="head"><div><h1 class="${r.missing ? 'short' : 'ok'}">Tier ${total}: ${got.join(' / ')}</h1><p>${what}</p></div><div class="btns"><button type="button" id="copy1">Copy set</button></div></div>
      <div class="fade">${bars}<div class="scale"><div><span>0</span><span>T1</span><span>T2</span><span>T3</span><span>T4</span><span>T5</span></div></div>
      <div class="key"><span><i></i>From the armor</span><span><i class="g"></i>Target</span></div>${reach}
      <section class="result-block"><h2>Armor</h2><p class="hint">Each piece has two stat nodes, and one of them can be on. You switch them in the game, on the piece itself.${state.infused && grow ? ` ${plural(grow, 'piece')} here ${grow === 1 ? 'reaches' : 'reach'} these numbers after infusing to 335 light.` : ''}</p>
        <div class="key"><span><i></i>From the armor</span><span><i class="p"></i>From the stat node</span></div><ul class="pieces">${pieces}</ul></section></div>`;
  }
  const text = r => [`Destiny 1 ${cap(state.cls)}, tier ${sum(tiers(r.totals))}`, STATS.map((n, s) => `${n} ${r.totals[s]} (T${tier(r.totals[s])})`).join(' | '), '',
    ...r.pieces.map(p => `${SLOTS[p.slot]}: ${p.item?.name ?? (p.exotic ? chosenExotic().name : `${STATS[p.pair[0]]} and ${STATS[p.pair[1]]}, ${r.quality < 100 ? `${r.quality}% roll or better` : 'perfect roll'}`)}${p.node === null ? '' : `, node ${STATS[p.node]}`}`)].join('\n');

  // ---- equipping ----
  function drawEquip() {
    const el = $('equip1'), r = results[state.view], s = equipState, own = r?.pieces?.filter(p => p.item).length;
    if (!account || !own) { el.innerHTML = ''; return; }
    if (!chars().length) { el.innerHTML = `<h2>Equip</h2><p class="hint">You don't have a ${cap(state.cls)} in Destiny 1.</p>`; return; }
    el.innerHTML = `<h2>Equip</h2><p class="hint">Moves the armor to your character and puts it on. Stat nodes can only be switched in the game, so you get a list of those. Your character must be in orbit, in the Tower or another social space, or out of the game.</p>
      <div class="equipbar">${chars().length > 1 ? `<select id="who1" aria-label="Character">${chars().map((c, n) => option(c.id, `${cap(c.cls)} ${n + 1}, light ${c.light}`, c.id === me().id)).join('')}</select>` : ''}
        ${s?.steps?.length && !s.finished ? `<button type="button" id="start1" class="primary" ${s.running ? 'disabled' : ''}>${s.running ? 'Equipping…' : 'Equip now'}</button><button type="button" id="cancel1" class="quiet" ${s.running ? 'hidden' : ''}>Cancel</button>`
          : `<button type="button" id="prepare1" class="primary" ${s?.loading ? 'disabled' : ''}>${s?.loading ? 'Checking your character…' : own === SLOTS.length ? 'Prepare to equip' : `Prepare the ${plural(own, 'piece')} you own`}</button>`}</div>
      ${s?.note ? `<p role="status"><strong>${esc(s.note)}</strong></p>` : ''}${(s?.warnings ?? []).map(w => `<p class="warn">${esc(w)}</p>`).join('')}
      ${s?.steps?.length ? `<ul class="steps">${s.steps.map((x, n) => `<li data-s="${s.status[n]?.[0] ?? ''}"><span>${esc(x.text)}${s.status[n]?.[1] ? `<br><small class="down">${esc(s.status[n][1])}</small>` : ''}</span></li>`).join('')}</ul>` : ''}
      ${s?.nodes?.length ? `<h3>Switch these stat nodes in the game</h3><ul class="steps">${s.nodes.map(n => `<li><span>${esc(n)}</span></li>`).join('')}</ul>` : ''}`;
    if ($('who1')) { $('who1').disabled = !!s?.running; $('who1').onchange = e => { state.character = e.target.value; changed(); }; }
    if ($('prepare1')) $('prepare1').onclick = prepare;
    if ($('cancel1')) $('cancel1').onclick = () => { equipState = null; drawEquip(); };
    if ($('start1')) $('start1').onclick = start;
  }
  async function stepsNow(r) {
    account = await fetchAccount(read, state.platform);
    const byId = new Map(account.armor.map(a => [a.id, a])), gone = [];
    const pieces = r.pieces.filter(p => p.item).flatMap(p => { const item = byId.get(p.item.id); if (!item) { gone.push(p.item.name); return []; } return [{ item, node: p.node }]; });
    const out = planEquip(account, { characterId: me().id, pieces });
    for (const g of gone) out.warnings.push(`${g} isn't on your account any more. Refresh and calculate again.`);
    return out;
  }
  async function prepare() {
    const r = results[state.view], now = equipState = { loading: true, steps: [], warnings: [], nodes: [], status: [] }; drawEquip();
    try {
      const p = await stepsNow(r); if (equipState !== now) return;
      equipState = { ...p, status: [], note: p.steps.length ? `${plural(p.steps.length, 'step')}, about ${plural(Math.ceil(p.steps.length * 1.4), 'second')}.` : 'Your character already wears this set.' };
    } catch (e) { if (equipState === now) equipState = { steps: [], status: [], warnings: [], note: e.message }; }
    drawEquip();
  }
  async function start() {
    const r = results[state.view], s = equipState, lock = on => { $('left').inert = $('views1').inert = on; };
    s.running = true; s.note = ''; lock(true); drawEquip();
    const res = await runSteps(s.steps, bungie, (n, st, msg) => { s.status[n] = [st, msg]; drawEquip(); });
    s.note = 'Checking the result…'; drawEquip();
    let left = null;
    try { left = await stepsNow(r); if (left.steps.length && !res.failed.length) { await new Promise(x => setTimeout(x, 4000)); left = await stepsNow(r); } } catch { /* reported below */ }
    s.running = false; s.finished = true; lock(false); if (left) s.nodes = left.nodes;
    s.note = res.stopped ? `Stopped: ${res.stopped}` : res.failed.length ? `Done, but ${plural(res.failed.length, 'step')} didn't work.`
      : !left ? 'All steps went through. I could not read your character again to check.'
      : left.steps.length ? `All steps went through, but the game still shows ${plural(left.steps.length, 'difference')}. It can lag a minute; prepare again to check.`
      : `Done. Your character wears this set.${left.nodes.length ? ' Only the stat nodes are left.' : ''}`;
    // The pieces are somewhere else now; show where, without calculating again.
    const byId = new Map(account.armor.map(a => [a.id, a])); for (const v of Object.values(results)) for (const p of v.pieces ?? []) if (p.item) p.item = byId.get(p.item.id) ?? p.item;
    accountChanged(); draw();
  }

  drawSetup(); draw();
  $('views1').onclick = e => { const v = e.target.closest('button')?.dataset.v; if (!v || v === state.view) return; state.view = v; equipState = null; save(); draw(); };
  return {
    calculate,
    get loaded() { return !!account; },
    async refresh() { account = await fetchAccount(read, state.platform); if (!chars().length) { state.cls = account.characters[0].cls; if (state.exotic !== 'none') state.exotic = 'any'; } drawSetup(); changed(); },
    clear() { account = null; state.character = ''; state.platform = 0; drawSetup(); changed(); },
    /** The lines for the account box. */
    accountHtml: () => `<div><strong>${esc(account.name || 'your account')}</strong><small>${plural(mine().length, `${state.cls} piece`)} on ${PLATFORM[account.type]}</small></div>`,
    /** Only with a Destiny 1 account on both consoles. */
    platformHtml: () => account?.platforms.length > 1 ? `<select id="platform1" aria-label="Destiny 1 account">${account.platforms.map(p => option(p, PLATFORM[p], p === account.type)).join('')}</select>` : '',
    setPlatform(type) { state.platform = type; save(); },
  };
}
