// Speed with a big vault: 150 owned pieces, both views. Usage: node tests/vault.mjs [shard]
import load from '../web/vendor/highs.mjs'; import { solve, STATS, FRAMES, masterworked } from '../web/solver.js';
let seed = 77 + (+process.argv[2] || 0) * 911; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
const owned = Array.from({ length: 150 }, (_, n) => { const f = FRAMES[rnd(48)], ex = rnd(6) === 0;
  return { id: n, hash: ex ? 9000 + rnd(20) : n, slot: n % 5, exotic: ex, set: ex ? -1 : rnd(12), tuned: ex ? 'any' : STATS[rnd(6)], ...masterworked(Object.fromEntries(STATS.map(s => [s, f.stats[s] === 5 ? 0 : f.stats[s]]))) }; });
const h = await load();
for (let c = 0; c < 4; c++) { const targets = Object.fromEntries(STATS.map(s => [s, rnd(3) ? rnd(31) * 5 : 0]));
  for (const ownedOnly of [true, false]) { const t = Date.now();
    const r = solve(h, { targets, must: {}, cls: 'titan', subclass: 'solar', slots: 5, suggest: true, fragments: {}, owned, ownedOnly, exotic: 'any', sets: c % 2 ? [{ set: rnd(12), count: 2 + 2 * rnd(2) }] : [], limit: 2 });
    console.log(process.argv[2] ?? 0, ownedOnly ? 'owned' : 'ideal', Date.now() - t + 'ms', r.none ? 'none' : `short ${r.shortfall} farm ${r.farm} ${r.proven} [${r.times}]`, Object.values(targets).join()); } }
