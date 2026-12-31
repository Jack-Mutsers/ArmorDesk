// Compares the solver with a full search over every two-piece build (all rolls, tunings, mods, fragments).
// Usage: node tests/brute.mjs [shard]   - every shard uses its own random targets.
import load from '../web/vendor/highs.mjs';
import { solve, STATS, FRAMES, fragmentStats } from '../web/solver.js';
import { FRAGMENTS } from '../web/data.js';
let seed = 1 + (+process.argv[2] || 0) * 7919;
const rnd = n => (seed = (seed * 48271) % 2147483647) % n;

const one = new Map(), key = v => v.join();
for (const f of FRAMES) {
  const b = STATS.map(s => f.stats[s]);
  const add = v => one.set(key(v), v);
  add(b.map((x, i) => x + (f.off.includes(STATS[i]) ? 1 : 0)));
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) if (i !== j) add(b.map((x, k) => x + (k === i ? 5 : k === j ? -5 : 0)));
}
const L = [...one.values()], pack = v => v.reduce((t, x) => t * 128 + x, 0), two = new Set();
for (let a = 0; a < L.length; a++) for (let b = a; b < L.length; b++) two.add(pack(L[a].map((x, i) => x + L[b][i])));
const flat = new Uint8Array(two.size * 6); let n = 0;
for (let p of two) { for (let i = 5; i >= 0; i--) { flat[n + i] = p % 128; p = Math.floor(p / 128); } n += 6; }

const highs = await load(), classes = ['hunter', 'titan', 'warlock'], subs = Object.keys(FRAGMENTS);
let bad = 0; const CASES = 12, started = Date.now();
for (let c = 0; c < CASES; c++) {
  const cls = classes[rnd(3)], subclass = subs[rnd(6)], slots = c % 2 ? 2 : 0;
  const lockedF = c % 4 === 3 ? FRAGMENTS[subclass][rnd(FRAGMENTS[subclass].length)] : null;
  const targets = Object.fromEntries(STATS.map(s => [s, rnd(3) ? (rnd(2) ? rnd(16) * 5 : rnd(80)) : 0]));
  const must = Object.fromEntries(STATS.map(s => [s, c % 3 === 0 && rnd(3) === 0]));
  const vec = f => STATS.map(s => fragmentStats(f, cls)[s] ?? 0);
  const others = FRAGMENTS[subclass].filter(f => f !== lockedF).map(vec), base = lockedF ? vec(lockedF) : Array(6).fill(0);
  let extras = new Map([[key(base), base]]);
  for (let k = lockedF ? 1 : 0; k < slots; k++) for (const e of [...extras.values()]) for (const o of others) {
    const v = e.map((x, i) => x + o[i]); extras.set(key(v), v); // may reuse a fragment; filtered below
  }
  if (slots === 2 && !lockedF) { // two different fragments
    extras = new Map([[key(base), base]]);
    others.forEach((o, i) => { extras.set(key(o), o); others.slice(i + 1).forEach(q => { const v = o.map((x, k) => x + q[k]); extras.set(key(v), v); }); });
  }
  const adds = new Map();
  for (const e of extras.values()) for (let i = 0; i < 6; i++) for (let j = i; j < 6; j++) {
    const v = [...e]; v[i] += 10; v[j] += 10; adds.set(key(v), v);
  }
  const t = STATS.map(s => targets[s]), w = STATS.map(s => must[s] ? 1300 : 1);
  let best = Infinity;
  for (const a of adds.values()) for (let p = 0; p < flat.length; p += 6) {
    let m = 0;
    for (let i = 0; i < 6; i++) { const d = t[i] - a[i] - flat[p + i]; if (d > 0) m += d * w[i]; }
    if (m < best) best = m;
  }
  const r = solve(highs, { targets, must, cls, subclass, slots, suggest: true, fragments: lockedF ? { [lockedF.id]: 'on' } : {}, pieces: 2 });
  const got = r.miss.must * 1300 + r.miss.rest;
  if (got !== best || !r.proven) { bad++; console.log('MISMATCH', { targets, must, cls, subclass, slots, best, got, proven: r.proven }); }
}
console.log(`shard ${process.argv[2] ?? 0}: ${CASES - bad}/${CASES} match a full search of ${two.size} builds, ${Date.now() - started} ms`);
process.exit(bad ? 1 : 0);
