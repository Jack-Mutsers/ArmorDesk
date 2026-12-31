// From an account to a worn build: read the vault, solve, equip, and check the character's stats afterwards.
// Usage: node tests/equip.mjs [shard]
import assert from 'node:assert/strict';
import load from '../web/vendor/highs.mjs'; import { solve, STATS } from '../web/solver.js';
import { readProfile, pickMembership } from '../web/account.js'; import { planEquip, runSteps } from '../web/equip.js';
import { ASPECTS, FRAGMENTS, SUBCLASSES, MODS } from '../web/data.js'; import { FakeBungie } from './fake-bungie.mjs';
const shard = +process.argv[2] || 0, highs = await load(), noWait = () => Promise.resolve(); let total = 0; const kinds = {};
for (let c = 0; c < 10; c++) {
  const f = new FakeBungie(1 + shard * 100 + c, c % 3 === 2 ? 70 : 45, c % 2 ? [1, 1, 1] : [1, 0, 2]), rnd = n => f.rnd(n);
  const ch = f.chars[c % 3], other = f.chars[(c + 1) % 3], call = (p, b) => f.call(p, b);
  // Awkward places: worn by, carried by or in the postmaster of someone else.
  const m = pickMembership((await call('/User/GetMembershipsForCurrentUser/')).Response);
  let acc = readProfile((await call('/profile')).Response); assert.equal(acc.differs, 0);
  const cls = acc.characters.find(x => x.id === ch.characterId).cls, armor0 = acc.armor.filter(a => a.cls === cls);
  for (const [n, a] of armor0.filter(a => a.owner === 'vault').slice(0, 12).entries()) { const it = f.items.find(i => i.id === a.id); if (n % 3 === 0) { it.owner = other.characterId; it.post = n % 2 === 0; } else if (n % 3 === 1) { it.owner = ch.characterId; it.post = true; } }
  for (const a of armor0.filter(a => a.owner === 'vault').slice(12)) { const it = f.items.find(i => i.id === a.id); // fill two slots to the brim
    if (a.slot < 2 && f.items.filter(i => i.owner === ch.characterId && i.slot === a.slot && !i.post).length < 10) it.owner = ch.characterId; }
  acc = readProfile((await call('/profile')).Response); assert(acc.armor.every(a => a.exotic || f.items.find(i => i.id === a.id).tier === 5));
  const element = Object.keys(FRAGMENTS)[rnd(6)], as = [...ASPECTS[cls][element]].sort(() => rnd(3) - 1).slice(0, 2), slots = as[0].slots + as[1].slots;
  const targets = Object.fromEntries(STATS.map(s => [s, rnd(2) ? rnd(31) * 5 : 0]));
  const locked = FRAGMENTS[element][rnd(FRAGMENTS[element].length)];
  const r = solve(highs, { targets, must: {}, cls, subclass: element, slots, suggest: true, fragments: { [locked.id]: 'on' }, owned: acc.armor.filter(a => a.cls === cls), ownedOnly: true, exotic: 'any', sets: [], limit: 5 });
  assert.equal(r.pieces.length, 5);
  const cheap = s => MODS[s].filter(m => m.options[0][1] <= 2).map(m => m.name);
  const build = { characterId: ch.characterId, membershipType: m.membershipType, subclass: { cls, element, aspects: as.map(a => a.id), fragments: [...r.locked, ...r.suggested].map(x => x.id) },
    pieces: r.pieces.map(p => ({ item: p.owned, mod: p.mod, tuning: p.tuning, mods: c % 2 ? [cheap(p.slot)[0], cheap(p.slot)[1]] : [] })) };
  const plan = planEquip(acc, build); assert.deepEqual(plan.warnings, []);
  if (c === 0) { f.offline = false; const blocked = await runSteps(structuredClone(plan.steps), call, undefined, noWait); assert(/orbit/.test(blocked.stopped) && blocked.done === 0); f.offline = true; }
  const res = await runSteps(plan.steps, call, undefined, noWait); assert.deepEqual(res.failed.map(x => x.step.text + ': ' + x.message), []);
  total += res.done; for (const s of plan.steps) { const k = s.path.split('/')[4] + (s.on ? ' (other character)' : /Make room/.test(s.text) ? ' (make room)' : ''); kinds[k] = (kinds[k] ?? 0) + 1; }
  // The simulated game's own count of the character must equal the planned totals.
  const shown = f.characterStats(ch.characterId), extra = Object.fromEntries(STATS.map(s => [s, 0])), used = new Set(build.subclass.fragments);
  const sub = f.items.find(i => i.sub && i.equipped && i.owner === ch.characterId); assert.equal(sub.sub, element);
  SUBCLASSES[cls][element].aspects.forEach(i => assert(as.some(a => a.id === sub.plugs[i])));
  for (const i of SUBCLASSES[cls][element].fragments.slice(0, slots)) { const x = FRAGMENTS[element].find(x => x.id === sub.plugs[i]); if (x && !used.has(x.id)) for (const [s, v] of Object.entries(x.byClass ? x.byClass[cls] : x.stats)) { assert(v > 0, 'a fragment that lowers a stat was left on'); extra[s] += v; } }
  for (const s of STATS) assert.equal(shown[s], r.totals[s] + extra[s], s);
  // Reading the account again must leave nothing to do.
  const after = readProfile((await call('/profile')).Response), again = planEquip(after, { ...build, pieces: build.pieces.map(p => ({ ...p, item: after.armor.find(a => a.id === p.item.id) })) });
  assert.deepEqual(again.steps, []);
}
console.log(`shard ${shard}: 10 builds equipped, ${total} steps, stats match`, JSON.stringify(kinds));
