// Finds the best Destiny 1 set. It is exact: per slot it keeps every sum of stats that nothing else beats in all three at once.
import { SLOTS, SPLIT, STAT_CAP, rolled, nodeBonus, tier } from './rules.js';

const PAIRS = [[0, 1], [0, 2], [1, 2]], best = new Int16Array(STAT_CAP + 2);

/** Keeps the sums that no other sum beats. Equal sums: the one with the higher preference. */
function front(list) {
  list.sort((a, b) => b.i - a.i || b.d - a.d || b.s - a.s || b.like - a.like);
  best.fill(-1); const out = [];
  for (const x of list) {
    let top = -1; // the highest strength so far with at least this discipline
    for (let k = STAT_CAP - x.d + 1; k > 0; k -= k & -k) if (best[k] > top) top = best[k];
    if (top >= x.s) continue;
    for (let k = STAT_CAP - x.d + 1; k <= STAT_CAP + 1; k += k & -k) if (best[k] < x.s) best[k] = x.s;
    out.push(x);
  }
  return out;
}

/** Every way to use a piece: one per stat node. */
function ways(item, infused, like) {
  const { base, bonus } = rolled(item, infused);
  return (item.nodes.length ? item.nodes : [null]).map(node => {
    const v = base.map((b, s) => b + (s === node ? bonus : 0));
    return { v, exotic: item.exotic ? 1 : 0, farm: 0, item, node, like: like(item, node) };
  });
}
/** Pieces still to find: every pair of stats, with a roll of this quality. */
const newPieces = (slot, q, exotic) => PAIRS.flatMap(pair => pair.map(node => {
  const each = Math.floor(SPLIT[slot] * q);
  return { v: [0, 1, 2].map(s => (pair.includes(s) ? each : 0) + (s === node ? nodeBonus(slot, 400) : 0)), exotic, farm: 1, item: null, node, pair, like: 0 };
}));

/**
 * All unbeaten sets. input: {owned: [item], exotic: 'any' | 'none' | {slot, name}, infused, me: character id, farm: quality of new pieces or 0}
 * Returns [{i, d, s, farm, list}] where list() gives the seven choices.
 */
export function sets({ owned, exotic, infused, me, farm }) {
  const must = typeof exotic === 'object' ? exotic : null;
  const like = (item, node) => (item.equipped && item.owner === me ? 4 : item.owner === me ? 2 : 0) + (item.active === node ? 3 : 0) + item.light / 1000;
  let states = new Map([['0.0', [{ i: 0, d: 0, s: 0, like: 0, from: null, way: null }]]]);
  for (let slot = 0; slot < SLOTS.length; slot++) {
    const here = must?.slot === slot;
    let options = owned.filter(o => o.slot === slot && (here ? o.name === must.name : !o.exotic || (!must && exotic !== 'none'))).flatMap(o => ways(o, infused, like));
    if (farm) options.push(...newPieces(slot, farm, here ? 1 : 0));
    const kinds = new Map(); // the same rule for single pieces: drop those another one beats
    for (const o of options) { const k = `${o.exotic}.${o.farm}`; if (!kinds.has(k)) kinds.set(k, []); kinds.get(k).push({ i: o.v[0], d: o.v[1], s: o.v[2], like: o.like, way: o }); }
    options = [...kinds.values()].flatMap(front).map(x => x.way);
    const next = new Map();
    for (const [key, list] of states) {
      const [e, f] = key.split('.').map(Number);
      for (const o of options) {
        if (e + o.exotic > 1) continue;
        const k = `${e + o.exotic}.${f + o.farm}`; if (!next.has(k)) next.set(k, []);
        const to = next.get(k), [a, b, c] = o.v;
        for (const x of list) to.push({ i: Math.min(STAT_CAP, x.i + a), d: Math.min(STAT_CAP, x.d + b), s: Math.min(STAT_CAP, x.s + c), like: x.like + o.like, from: x, way: o });
      }
    }
    states = new Map([...next].map(([k, l]) => [k, front(l)]));
    if (!states.size) return { none: true, slot };
  }
  return { list: [...states].flatMap(([k, l]) => l.map(x => ({ ...x, farm: +k.split('.')[1] }))) };
}
const chain = x => { const out = []; for (let n = x; n.way; n = n.from) out.unshift(n.way); return out; };
const t3 = x => [tier(x.i), tier(x.d), tier(x.s)];
const short = (x, targets) => t3(x).reduce((n, t, k) => n + Math.max(0, targets[k] - t), 0);
const sum = v => v.reduce((a, b) => a + b, 0);

function choose(list, targets) {
  let top = null, score = null;
  for (const x of list) {
    // Close to the targets first, then few new pieces, then as many tiers as possible, then what you wear already.
    const p = [short(x, targets), x.farm, -sum(t3(x)), -x.like], c = score ? p.findIndex((v, k) => v !== score[k]) : 0;
    if (!score || (c >= 0 && p[c] < score[c])) { top = x; score = p; }
  }
  return { x: top, missing: score[0], farm: score[1] };
}
const result = ({ x, missing, farm }, extra) => {
  const pieces = chain(x).map((w, slot) => ({ slot, v: w.v, node: w.node, item: w.item, pair: w.pair, exotic: !!w.exotic }));
  return { totals: [0, 1, 2].map(s => sum(pieces.map(p => p.v[s]))), missing, farm, pieces, ...extra };
};

/** The best set from the armor someone owns, and every combination of tiers it can reach. */
export function solveMine(input, targets) {
  const all = sets({ ...input, farm: 0 }); if (all.none) return all;
  const seen = new Map(all.list.map(x => [t3(x).join('/'), t3(x)])), combos = [...seen.values()];
  const reach = combos.filter(a => !combos.some(b => b !== a && b.every((v, k) => v >= a[k])));
  return result(choose(all.list, targets), { reach: reach.sort((a, b) => sum(b) - sum(a) || b[0] - a[0] || b[1] - a[1]) });
}

/** The set with the fewest new pieces, and how good the rolls of those must be at least. */
export function solveIdeal(input, targets) {
  const at = q => choose(sets({ ...input, farm: q }).list, targets);
  let pick = at(1), q = 100;
  if (!pick.missing && pick.farm) {
    let lo = 40, hi = 100; // steps of 5
    while (hi - lo > 5) { const mid = Math.round((lo + hi) / 10) * 5, r = at(mid / 100); if (!r.missing && r.farm === pick.farm) { hi = mid; pick = r; } else lo = mid; }
    q = hi;
  }
  return result(pick, { quality: q });
}
