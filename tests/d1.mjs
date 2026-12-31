// Checks the Destiny 1 side on simulated accounts: reading, the best set against a full search, and equipping. Usage: node tests/d1.mjs
import { FakeD1 } from './fake-bungie-d1.mjs'; import { fetchAccount } from '../web/d1/account.js'; import { solveMine, solveIdeal } from '../web/d1/solver.js';
import { planEquip } from '../web/d1/equip.js'; import { runSteps } from '../web/equip.js'; import { rolled, tiers } from '../web/d1/rules.js';
let bad = 0; const check = (good, ...x) => { if (!good) { bad++; console.log('WRONG', ...x); } };
const getter = f => async p => { const r = await f.call(p); if (r.ErrorCode !== 1) throw Object.assign(new Error(r.Message), { code: r.ErrorCode }); return r.Response; };
const mineOf = (a, c) => a.armor.filter(i => !i.cls || i.cls === c.cls), short = (t, want) => want.reduce((n, w, k) => n + Math.max(0, w - t[k]), 0), sum = v => v.reduce((x, y) => x + y, 0);

// Every combination, the slow way.
function brute(owned, exotic, infused, want) {
  let top = [Infinity, 0]; const all = new Set();
  const go = (slot, v, used, has) => {
    if (slot === 7) { if (typeof exotic === 'object' && !has) return; const t = tiers(v), s = [short(t, want), -sum(t)]; all.add(t.join()); if (s[0] < top[0] || (s[0] === top[0] && s[1] < top[1])) top = s; return; }
    for (const i of owned) if (i.slot === slot) {
      if (i.exotic && (used || exotic === 'none')) continue;
      const { base, bonus } = rolled(i, infused);
      for (const n of i.nodes.length ? i.nodes : [null]) go(slot + 1, v.map((x, s) => x + base[s] + (s === n ? bonus : 0)), used || i.exotic, has || i.name === exotic.name);
    }
  };
  go(0, [0, 0, 0], false, false);
  const list = [...all].map(t => t.split(',').map(Number));
  return { missing: top[0], total: -top[1], none: top[0] === Infinity, reach: list.filter(a => !list.some(b => b !== a && b.every((x, k) => x >= a[k]))).map(String).sort() };
}

let sets = 0, equips = 0;
for (let seed = 1; seed <= 24; seed++) {
  const f = new FakeD1(seed, { classes: [seed % 3], perSlot: 3 }), a = await fetchAccount(getter(f)), c = a.characters[0], owned = mineOf(a, c).filter((i, n) => n % 5 !== seed % 5 || i.slot > 3);
  const want = [seed % 6, (seed * 3) % 6, 12 - (seed % 6) - ((seed * 3) % 6)].map(v => Math.min(5, Math.max(0, v))), x = owned.find(i => i.exotic);
  for (const exotic of ['any', 'none', x && { slot: x.slot, name: x.name }].filter(Boolean)) for (const infused of [false, true]) {
    const r = solveMine({ owned, exotic, infused, me: c.id }, want), b = brute(owned, exotic, infused, want); sets++;
    if (b.none || r.none) { check(!!r.none === b.none, seed, exotic, 'complete set', r.none, b.none); continue; }
    check(r.missing === b.missing && sum(tiers(r.totals)) === b.total, seed, exotic, infused, want, 'best', r.missing, tiers(r.totals), 'full search', b.missing, b.total);
    check(r.reach.map(String).sort().join(' ') === b.reach.join(' '), seed, 'reach', r.reach.join(' '), '|', b.reach.join(' '));
    check(r.pieces.length === 7 && r.pieces.filter(p => p.exotic).length <= 1 && r.pieces.every((p, s) => p.item.slot === s), seed, 'pieces');
    check(typeof exotic !== 'object' || r.pieces[exotic.slot].item.name === exotic.name, seed, 'chosen exotic');
  }
}
console.log(`${sets} sets compared with a full search`);

for (let seed = 1; seed <= 40; seed++) {
  const f = new FakeD1(seed, { profiles: seed % 2 ? [2] : [1, 2] }), get = getter(f); let a = await fetchAccount(get);
  check(a.type === 2 && a.characters.length === 4, seed, 'account', a.type);
  for (const c of a.characters) { // what is worn must add up to what the game says
    const worn = a.armor.filter(i => i.owner === c.id && i.equipped), t = worn.reduce((v, i) => v.map((x, s) => x + i.base[s] + (i.active === s ? i.bonus : 0)), [0, 0, 0]);
    check(worn.length === 7 && t.join() === c.stats.join(), seed, 'worn', t, c.stats);
  }
  const c = a.characters[seed % 4], r = solveMine({ owned: mineOf(a, c), exotic: 'any', infused: false, me: c.id }, [5, 5, 2]);
  const plan = planEquip(a, { characterId: c.id, pieces: r.pieces }), res = await runSteps(plan.steps, (p, b) => f.call(p, b), () => {}, async () => {}); equips++;
  check(!res.failed.length, seed, 'equip', res.failed.map(x => x.step.text + ': ' + x.message));
  a = await fetchAccount(get); const now = new Map(a.armor.map(i => [i.id, i]));
  const left = planEquip(a, { characterId: c.id, pieces: r.pieces.map(p => ({ item: now.get(p.item.id), node: p.node })) });
  check(!left.steps.length || plan.warnings.length, seed, 'still to do', left.steps.map(s => s.text), plan.warnings);
  // With the nodes switched as told, the game must show what ArmorDesk promised.
  for (const p of r.pieces) { const it = f.items.find(i => i.id === p.item.id); check((p.item.active === p.node) !== left.nodes.some(n => n.startsWith(p.item.name + ': ')) || r.pieces.filter(q => q.item.name === p.item.name).length > 1, seed, 'node list', p.item.name); it.active = p.node; }
  if (!plan.warnings.length) check(f.characterStats(c.id).join() === r.totals.join(), seed, 'totals', f.characterStats(c.id), r.totals);
  f.offline = false; const stop = await runSteps(planEquip(a, { characterId: a.characters[(seed + 1) % 4].id, pieces: solveMine({ owned: mineOf(a, a.characters[(seed + 1) % 4]), exotic: 'any', me: 'x' }, [2, 5, 5]).pieces }).steps, (p, b) => f.call(p, b), () => {}, async () => {});
  check(stop.stopped === null || /orbit/.test(stop.stopped), seed, 'in an activity', stop.stopped);
}
console.log(`${equips} sets equipped`);

const ideal = t => solveIdeal({ owned: [], exotic: 'any' }, t), full = ideal([5, 5, 2]), easy = ideal([3, 3, 1]), no = ideal([5, 5, 3]);
check(!full.missing && full.farm === 7 && full.quality === 100, 'tier 12 with perfect armor', full.totals, full.quality); check(!easy.missing && easy.quality < 75, 'tier 7 with weaker armor', easy.quality); check(no.missing === 1, 'tier 13 is impossible', no.missing);
const none = new FakeD1(1, { profiles: [1] }); check(await fetchAccount(getter(none)).then(() => false, e => /No Destiny 1 account/.test(e.message)), 'no account');
console.log(bad ? `${bad} WRONG` : 'all ok'); process.exitCode = bad ? 1 : 0;
