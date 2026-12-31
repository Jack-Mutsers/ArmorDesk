// Checks which aspects and fragments are called required, by trying every pair of aspects and leaving out every fragment.
// Usage: node tests/needs.mjs [shard]
import assert from 'node:assert/strict';
import load from '../web/vendor/highs.mjs'; import { solve, STATS } from '../web/solver.js';
import { readProfile } from '../web/account.js'; import { aspectNeeds, fragmentNeeds, capacity } from '../web/needs.js';
import { ASPECTS, FRAGMENTS } from '../web/data.js'; import { FakeBungie } from './fake-bungie.mjs';
const shard = +process.argv[2] || 0, highs = await load(), run = async input => solve(highs, input), t0 = Date.now();
let met = 0, req = 0, fr = 0, blocked = 0, dropped = 0, full = 0, tried = 0, slow = 0, skipped = 0;
while (Date.now() - t0 < 45000 && tried < 60) {
  const f = new FakeBungie(9000 + shard * 1000 + tried++, 30, [0, 1, 2]), rnd = n => f.rnd(n), cls = ['titan', 'hunter', 'warlock'][rnd(3)];
  const element = Object.keys(FRAGMENTS)[rnd(6)], list = ASPECTS[cls][element], all = FRAGMENTS[element];
  const owned = readProfile((await f.call('/profile')).Response).armor.filter(a => a.cls === cls);
  const input = { targets: Object.fromEntries(STATS.map(s => [s, 0])), must: {}, cls, subclass: element, suggest: true, fragments: {}, owned, ownedOnly: tried % 3 > 0, exotic: 'any', sets: [], limit: 10 };
  if (rnd(2)) for (let n = 0; n < 2; n++) input.fragments[all[rnd(all.length)].id] = rnd(3) ? 'on' : 'off';
  // Aim at the edge of what is possible: take a good build and ask for exactly that, now and then a bit less.
  const wish = Object.fromEntries(STATS.map(s => [s, rnd(3) ? 60 + rnd(90) : 0])), top = capacity(list, []);
  const good = solve(highs, { ...input, targets: tried % 2 ? Object.fromEntries(STATS.map(s => [s, 170])) : wish, slots: top, limit: 1.5 }); if (good.none) continue;
  input.targets = Object.fromEntries(STATS.map(s => [s, tried % 2 || wish[s] ? Math.max(0, Math.min(200, good.totals[s] - rnd(2) * rnd(4))) : 0]));
  if (tried % 5) for (const s of STATS) input.targets[s] -= input.targets[s] % 5;
  const seen = new Map(), short = (slots, extra = {}) => { // 0 = every target fits, 1 = not; each question once
    const key = slots + JSON.stringify(extra); if (seen.has(key)) return seen.get(key);
    const q = { ...input, slots, ...extra, check: 'fit' }; let r = solve(highs, { ...q, limit: 1.5 }), v = r.none ? 1 : 0;
    if (r.none && !r.proven) { const p = [0, 1, 2, 3, 4, 5].map(balancedCount => solve(highs, { ...q, balancedCount, beat: { must: 0, rest: 1 }, limit: 15 })); v = p.some(x => !x.none) ? 0 : 1; assert(!v || p.every(x => x.proven)); }
    seen.set(key, v); return v; };
  const picks = list.map(a => a.id).sort(() => rnd(3) - 1).slice(0, rnd(3));
  input.limit = 5; const start = Date.now(), need = await aspectNeeds(run, input, picks); assert(need, 'the targets can be met'); met++;
  const on = all.filter(x => input.fragments[x.id] === 'on').length, relaxed = Object.fromEntries(Object.entries(input.fragments).filter(([, v]) => v === 'off')),
    fitsAt = s => (s >= on ? short(s) : short(s, { fragments: relaxed })) === 0, enough = s => [6, 5, 4, 3, 2].filter(x => x >= s && x <= top).every(fitsAt);
  const pairs = list.flatMap((a, i) => list.slice(i + 1).map(b => ({ ids: [a.id, b.id], ok: enough(a.slots + b.slots) })));
  const works = ids => pairs.some(p => p.ok && ids.every(id => p.ids.includes(id)));
  assert(works(need.aspects)); if (works(picks)) assert.deepEqual(need.dropped, []);
  for (const a of list) {
    const others = need.aspects.filter(id => id !== a.id); if (others.length > 1) continue;
    const without = pairs.some(p => p.ok && !p.ids.includes(a.id) && others.every(id => p.ids.includes(id)));
    assert.equal(!!need.required[a.id], !without, 'aspect ' + a.name);
    if (need.required[a.id]) { // lowering the targets as told must free it
      const targets = Object.fromEntries(STATS.map(s => [s, input.targets[s] - (need.required[a.id][s] ?? 0)]));
      assert.equal(short(capacity(list, others, a.id), { targets }), 0); req++;
    }
    if (!need.aspects.includes(a.id)) { assert.equal(!!need.blocked[a.id], !works([...need.aspects, a.id])); if (need.blocked[a.id]) blocked++; }
  }
  dropped += need.dropped.length;
  const final = { ...input, slots: capacity(list, need.aspects) }, build = solve(highs, { ...final, limit: 3 }); if (build.shortfall) { skipped++; continue; }
  const n = await fragmentNeeds(run, final, build); slow = Math.max(slow, Date.now() - start);
  for (const x of all) {
    const must = short(final.slots, { fragments: { ...input.fragments, [x.id]: 'off' } }) > 0, up = Object.values(x.byClass?.[cls] ?? x.stats).some(v => v > 0);
    if (up || !input.fragments[x.id]) assert.equal(!!n.fragments[x.id], must, 'fragment ' + x.name);
    if (n.fragments[x.id]) { fr++; const targets = Object.fromEntries(STATS.map(s => [s, input.targets[s] - (n.fragments[x.id][s] ?? 0)])); assert.equal(short(final.slots, { targets, fragments: { ...input.fragments, [x.id]: 'off' } }), 0); }
  }
  if (final.slots > on) assert.equal(!!n.full, short(final.slots - 1) > 0); if (n.full) full++;
}
console.log(`shard ${shard}: ${met} builds, ${req} required and ${blocked} blocked aspects, ${dropped} picks dropped, ${fr} required fragments, ${full} full, slowest ${slow} ms one after another, ${skipped} not solved in time`);
