// Owned armor, set bonuses and exotics: compares the solver with a full search over two slots.
// Usage: node tests/owned.mjs [shard]
import assert from 'node:assert/strict';
import load from '../web/vendor/highs.mjs';
import { solve, STATS, FRAMES, masterworked } from '../web/solver.js';
let seed = 5 + (+process.argv[2] || 0) * 6151; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
const highs = await load(), W = 1300, NO = { totals: null };
const vec = o => STATS.map(s => o[s]);
const tunings = (stats, off, ups) => [vec(stats).map((x, i) => x + (off.includes(STATS[i]) ? 1 : 0)),
  ...ups.flatMap(u => STATS.filter(d => d !== u).map(d => vec(stats).map((x, i) => x + (STATS[i] === u ? 5 : STATS[i] === d ? -5 : 0))))];
const farmVecs = [...new Map(FRAMES.flatMap(f => tunings(f.stats, f.off, STATS)).map(v => [v.join(), v])).values()];
export function randomItem(slot, n, sets = 3) {
  const f = FRAMES[rnd(FRAMES.length)], rolled = Object.fromEntries(STATS.map(s => [s, f.stats[s] === 5 ? 0 : f.stats[s]])), exotic = rnd(5) === 0;
  return { id: 'i' + n, hash: exotic ? 1000 + slot * 10 + rnd(2) : n, slot, exotic, set: exotic ? -1 : rnd(sets), ...masterworked(rolled), tuned: exotic ? 'any' : STATS[rnd(6)] };
}
const modPairs = []; for (let i = 0; i < 6; i++) for (let j = i; j < 6; j++) modPairs.push(STATS.map((_, k) => (k === i ? 10 : 0) + (k === j ? 10 : 0)));
let checked = 0; const t0 = Date.now();
for (let c = 0; c < 24; c++) {
  const items = Array.from({ length: 10 }, (_, n) => randomItem(n % 2, n));
  const exotic = c % 4 === 0 ? 'none' : c % 4 === 1 ? { hashes: [items.find(i => i.exotic)?.hash ?? 1000], slot: items.find(i => i.exotic)?.slot ?? 0 } : 'any';
  const sets = c % 3 === 0 ? [] : c % 3 === 1 ? [{ set: rnd(3), count: 1 }] : [{ set: rnd(3), count: 2 }];
  const targets = Object.fromEntries(STATS.map(s => [s, rnd(2) ? rnd(17) * 5 : 0])), must = { [STATS[rnd(6)]]: true };
  const ownedOnly = c % 2 === 0, t = vec(targets), w = STATS.map(s => must[s] ? W : 1);
  const score = v => v.reduce((m, x, i) => m + Math.max(0, t[i] - x) * w[i], 0);
  const options = [0, 1].map(slot => [
    ...items.filter(i => i.slot === slot).map(i => ({ v: tunings(i.stats, i.off, i.tuned === 'any' ? STATS : [i.tuned]), ex: i.exotic ? i.hash : 0, set: i.set, farm: 0 })),
    ...(ownedOnly ? [] : [{ v: farmVecs, ex: 0, set: 'any', farm: 1 }, { v: farmVecs, ex: typeof exotic === 'object' ? (exotic.slot === slot ? exotic.hashes[0] : -1) : 1, set: -1, farm: 1 }])]);
  let best = Infinity, farm = Infinity;
  for (const a of options[0]) for (const b of options[1]) {
    const ex = [a.ex, b.ex].filter(Boolean);
    if (ex.length > 1 || (exotic === 'none' && ex.length) || (typeof exotic === 'object' && ex[0] !== exotic.hashes[0])) continue;
    if (sets.some(s => [a, b].filter(x => x.set === s.set || x.set === 'any').length < s.count)) continue;
    if (a.farm && b.farm && best <= 0 && farm <= 2) continue;
    for (const x of a.v) for (const y of b.v) for (const m of a.farm && b.farm ? modPairs.slice(0) : modPairs) {
      let sc = 0; for (let i = 0; i < 6; i++) { const d = t[i] - x[i] - y[i] - m[i]; if (d > 0) sc += d * w[i]; }
      if (sc < best || (sc === best && a.farm + b.farm < farm)) { best = sc; farm = a.farm + b.farm; }
    }
  }
  const r = solve(highs, { targets, must, cls: 'hunter', subclass: 'arc', slots: 0, suggest: false, fragments: {}, pieces: 2, owned: items, ownedOnly, exotic, sets });
  if (best === Infinity) { assert(r.none, 'should be impossible'); checked++; continue; }
  assert(!r.none, 'solver found nothing, search found ' + best);
  assert.equal(r.miss.must * W + r.miss.rest, best); assert.equal(r.farm, farm); assert.equal(r.proven, true);
  assert.equal(score(vec(r.totals)), best);
  assert.deepEqual(r.pieces.map(p => p.slot), [0, 1]);
  for (const p of r.pieces) if (p.owned?.tuned && p.owned.tuned !== 'any' && p.tuning.type === 'swap') assert.equal(p.tuning.plus, p.owned.tuned);
  for (const s of sets) assert(r.pieces.filter(p => p.set === s.set && !p.exotic).length >= s.count);
  assert(r.pieces.filter(p => p.exotic).length <= 1);
  checked++;
}
console.log(`shard ${process.argv[2] ?? 0}: ${checked}/24 match a full search, ${Date.now() - t0} ms`);
