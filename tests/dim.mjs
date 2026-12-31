// Checks Open in DIM links: reads each link back the way DIM does and compares it with the build.
// Usage: node tests/dim.mjs [shard]
import assert from 'node:assert/strict';
import load from '../web/vendor/highs.mjs'; import { solve, STATS } from '../web/solver.js';
import { readProfile } from '../web/account.js'; import { dimLink, DIM_LOADOUTS } from '../web/dim.js';
import { ASPECTS, FRAGMENTS, SUBCLASSES, MODS, SETS, STAT_MODS, TUNING_MODS, BALANCED_TUNING } from '../web/data.js';
import { ARMOR } from '../web/data-account.js'; import { FakeBungie } from './fake-bungie.mjs';
const shard = +process.argv[2] || 0, highs = await load(); let longest = 0, farmed = 0, swaps = 0, noted = 0;
for (let c = 0; c < 12; c++) {
  const f = new FakeBungie(5000 + shard * 100 + c, 40, [0, 1, 2]), rnd = n => f.rnd(n), cls = ['titan', 'hunter', 'warlock'][c % 3];
  const acc = readProfile((await f.call('/profile')).Response), mine = acc.armor.filter(a => a.cls === cls);
  const element = Object.keys(FRAGMENTS)[rnd(6)], as = ASPECTS[cls][element].slice(0, 2), sets = c % 4 === 1 ? [{ set: rnd(SETS.length), count: 4 }] : [];
  const state = { cls, subclass: element, aspects: as.map(a => a.id), targets: Object.fromEntries(STATS.map(s => [s, rnd(2) ? rnd(31) * 5 : 0])), must: { melee: true },
    mods: MODS.map(m => c % 2 ? [m[0].name, m[1].name, m[2].name] : ['', '', '']) };
  const r = solve(highs, { ...state, slots: as[0].slots + as[1].slots, suggest: true, fragments: {}, owned: mine, ownedOnly: c % 4 === 0, exotic: 'any', sets, limit: 5 });
  const link = dimLink(r, state, sets, acc.enabled); longest = Math.max(longest, link.length);
  assert(link.startsWith(DIM_LOADOUTS) && link.length <= 2000, 'length ' + link.length); assert(/^[\x21-\x7e]+$/.test(link) && !/["<>\\^`{|}]/.test(link));
  const l = JSON.parse(new URLSearchParams(new URL(link).search).get('loadout')); // what DIM does
  assert.equal(['titan', 'hunter', 'warlock'][l.classType], cls);
  const sub = l.equipped.find(i => i.hash === SUBCLASSES[cls][element].id); assert(sub);
  assert.deepEqual(Object.values(sub.socketOverrides).map(Number).sort(), [...as, ...r.locked, ...r.suggested].map(x => x.id).sort());
  const own = r.pieces.filter(p => p.owned);
  assert.deepEqual(l.equipped.filter(i => i.id).map(i => i.id), own.map(p => p.owned.id));
  for (const i of l.equipped) if (i !== sub) assert(ARMOR[i.hash]);
  const mods = l.parameters.mods; assert(mods.every(Number.isInteger));
  assert.deepEqual(mods.filter(h => Object.values(STAT_MODS).includes(h)).sort(), r.pieces.map(p => STAT_MODS[p.mod]).sort());
  // DIM gives each tuning mod to the first piece, in slot order, that can take it. Every piece must get its own.
  const left = [...own];
  for (const h of mods.filter(h => TUNING_MODS[h] || h === BALANCED_TUNING)) {
    const up = TUNING_MODS[h]?.[0], n = left.findIndex(p => p.exotic || !up || p.owned.tuned === up), p = left.splice(n, 1)[0];
    assert(p && (up ? p.tuning.type === 'swap' && p.tuning.plus === up && p.tuning.minus === TUNING_MODS[h][1] : p.tuning.type === 'balanced')); if (up) swaps++;
  }
  assert.equal(left.length, 0); farmed += 5 - own.length; if (l.notes) noted++;
  assert.deepEqual(l.parameters.statConstraints.map(x => x.minStat).sort(), STATS.map(s => state.targets[s]).filter(Boolean).sort());
  if (sets.length) assert.deepEqual(l.parameters.setBonuses, { [SETS[sets[0].set].id]: 4 });
}
console.log(`shard ${shard}: 12 DIM links match, longest ${longest}, ${farmed} pieces to farm, ${swaps} tunings, ${noted} with notes`);
