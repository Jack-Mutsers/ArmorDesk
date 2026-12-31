// Full five-piece builds: recounts every build from its pieces with the game's rules and checks the limits.
// Usage: node tests/builds.mjs [shard]
import { Worker } from 'node:worker_threads';
import assert from 'node:assert/strict';
import { plan } from '../web/planner.js';
import { STATS, fragmentStats } from '../web/solver.js';
import { ARCHETYPES, FRAGMENTS, ASPECTS } from '../web/data.js';
const shard = +process.argv[2] || 0; let seed = 11 + shard * 104729;
const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
const code = `const {parentPort:p}=require('worker_threads');(async()=>{const h=await (await import(${JSON.stringify(new URL('../web/vendor/highs.mjs', import.meta.url).href)})).default();
const {solve}=await import(${JSON.stringify(new URL('../web/solver.js', import.meta.url).href)});p.on('message',m=>{try{p.postMessage({id:m.id,result:solve(h,m.input)})}catch(e){p.postMessage({id:m.id,error:e.message})}});})()`;
const pool = Array.from({ length: 3 }, () => ({ w: new Worker(code, { eval: true }), q: Promise.resolve() })); let next = 0;
const run = input => { const s = pool[next++ % pool.length]; return s.q = s.q.catch(() => {}).then(() => new Promise((ok, no) => {
  s.w.once('message', m => m.error ? no(new Error(m.error)) : ok(m.result)); s.w.postMessage({ id: 0, input }); })); };
const T = (...a) => Object.fromEntries(STATS.map((s, i) => [s, a[i]]));
const fixedCases = [
  { targets: T(85, 85, 85, 85, 85, 85), suggest: false, expect: 3 },
  { targets: T(200, 200, 200, 200, 200, 200) },
  { targets: T(100, 100, 100, 100, 100, 100), suggest: false, expect: 85 },
  { targets: T(200, 0, 0, 200, 0, 100), must: { weapons: true } },
];
const cases = [fixedCases[shard % 4], ...Array.from({ length: 5 }, () => ({
  targets: T(...STATS.map(() => rnd(3) ? rnd(41) * 5 : 0)), must: { [STATS[rnd(6)]]: rnd(2) === 0 },
  extra: rnd(2) ? STATS[rnd(6)] : null, exotic: rnd(2) ? 'any' : 'none', balancedOnly: rnd(3) === 0, suggest: rnd(2) === 0 }))];
for (const c of cases) {
  const cls = ['hunter', 'titan', 'warlock'][rnd(3)], subclass = Object.keys(FRAGMENTS)[rnd(6)];
  const input = { must: {}, extra: null, suggest: true, exotic: 'none', balancedOnly: false, boosts: {}, cls, subclass,
    slots: ASPECTS[cls][subclass].map(a => a.slots).sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b), fragments: { [FRAGMENTS[subclass][rnd(5)].id]: 'on', [FRAGMENTS[subclass][6].id]: 'off' }, ...c };
  if (c.expect !== undefined) input.fragments = {};
  const t0 = Date.now(), r = await plan(run, input), ms = Date.now() - t0;
  assert.equal(r.pieces.length, 5);
  const tot = T(0, 0, 0, 0, 0, 0); let swaps = 0;
  for (const p of r.pieces) {
    const a = ARCHETYPES.find(a => a.name === p.frame.archetype), s = T(0, 0, 0, 0, 0, 0);
    assert(![a.primary, a.secondary].includes(p.frame.tertiary));
    s[a.primary] = 30; s[a.secondary] = 25; s[p.frame.tertiary] = 20;
    const low = STATS.filter(x => s[x] === 0); assert.equal(low.length, 3);
    low.forEach(x => s[x] += 5);
    if (p.tuning.type === 'balanced') low.forEach(x => s[x] += 1);
    else { swaps++; assert(p.tuning.plus && p.tuning.minus && p.tuning.plus !== p.tuning.minus); s[p.tuning.plus] += 5; s[p.tuning.minus] -= 5; }
    s[p.mod] += 10; assert.deepEqual(s, p.stats); assert(Object.values(s).every(v => v >= 0));
    STATS.forEach(x => tot[x] += s[x]);
  }
  const fr = [...r.locked, ...r.suggested];
  assert(fr.length <= input.slots && new Set(fr).size === fr.length);
  assert(r.suggested.every(f => !input.fragments[f.id]) && (input.suggest || !r.suggested.length));
  if (input.balancedOnly) assert(swaps <= (input.exotic === 'any' ? 1 : 0));
  for (const f of fr) for (const [s, v] of Object.entries(fragmentStats(f, cls))) tot[s] += v;
  assert.deepEqual(tot, r.totals);
  if (c.expect !== undefined) assert.equal(r.shortfall, c.expect);
  console.log(`shard ${shard}: ok ${ms} ms short ${r.shortfall} ${r.proven ? 'proven' : 'NOT PROVEN'} [${Object.values(input.targets)}]`);
}
process.exit(0);
