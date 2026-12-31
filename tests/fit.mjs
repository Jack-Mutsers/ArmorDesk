// Compares the quick "can every target be met?" question with the full solver. Usage: node tests/fit.mjs [shard]
import assert from 'node:assert/strict';
import load from '../web/vendor/highs.mjs'; import { solve, STATS, FRAMES, masterworked } from '../web/solver.js';
import { FRAGMENTS } from '../web/data.js';
let seed = 77 + (+process.argv[2] || 0) * 9173; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
function randomItem(slot, n) {
  const f = FRAMES[rnd(FRAMES.length)], exotic = rnd(5) === 0;
  return { id: 'i' + n, hash: n, slot, exotic, set: exotic ? -1 : rnd(3), ...masterworked(Object.fromEntries(STATS.map(s => [s, f.stats[s] === 5 ? 0 : f.stats[s]]))), tuned: exotic ? 'any' : STATS[rnd(6)] };
}
const highs = await load(), t0 = Date.now(); let yes = 0, no = 0, open = 0, a = 0, b = 0;
while (Date.now() - t0 < 40000 && yes + no < 400) {
  const own = rnd(3), items = own ? Array.from({ length: 30 }, (_, n) => randomItem(n % 5, n)) : [], el = Object.keys(FRAGMENTS)[rnd(6)];
  const x = { targets: Object.fromEntries(STATS.map(s => [s, rnd(4) ? 40 + rnd(60) + rnd(2) * rnd(60) : 0])), must: {}, cls: 'titan', subclass: el, slots: rnd(5), suggest: !!rnd(3),
    fragments: { [FRAGMENTS[el][rnd(8)].id]: 'on' }, owned: items, ownedOnly: own === 1, exotic: ['none', 'any'][rnd(2)], sets: rnd(2) ? [{ set: rnd(3), count: 2 }] : [], boosts: { melee: rnd(4) } };
  let t = performance.now(); const fit = solve(highs, { ...x, check: 'fit', limit: 5 }); a = Math.max(a, performance.now() - t);
  t = performance.now(); const full = solve(highs, { ...x, check: true, limit: 5 }); b = Math.max(b, performance.now() - t);
  if (!fit.proven || !full.proven) { open++; continue; }
  assert.equal(!fit.none, !full.none && full.shortfall === 0, JSON.stringify(x.targets)); fit.none ? no++ : yes++;
}
console.log(`shard ${+process.argv[2] || 0}: ${yes} possible and ${no} impossible agree, ${open} not settled in time; slowest ${Math.round(a)} ms, full ${Math.round(b)} ms`);
