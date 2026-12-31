// Finds the best five Tier 5 armor pieces, mods, tuning and fragments for a set of stat targets.
// It is an integer program, so the answer is proven optimal rather than a guess.
import { ARCHETYPES, FRAGMENTS } from './data.js';

export const STATS = ['weapons', 'health', 'class', 'grenade', 'super', 'melee'];
export const STAT_CAP = 200;
export const FONT_BONUS = [0, 20, 40, 50];
export const SLOT_NAMES = ['Helmet', 'Arms', 'Chest', 'Legs', 'Class item'];
const PIECES = 5, PRIMARY = 30, SECONDARY = 25, TERTIARY = 20, MASTERWORK = 5, TUNE = 5, MOD = 10;

// Every possible Tier 5 roll: 12 archetypes x 4 tertiary stats.
export const FRAMES = ARCHETYPES.flatMap(a =>
  STATS.filter(s => s !== a.primary && s !== a.secondary).map(tertiary => {
    const stats = Object.fromEntries(STATS.map(s => [s, MASTERWORK]));
    stats[a.primary] = PRIMARY; stats[a.secondary] = SECONDARY; stats[tertiary] = TERTIARY;
    const off = STATS.filter(s => stats[s] === MASTERWORK);
    return { archetype: a.name, primary: a.primary, secondary: a.secondary, tertiary, stats, off };
  }));

export const fragmentStats = (f, cls) => f.byClass ? f.byClass[cls] : f.stats;

const zero = () => Object.fromEntries(STATS.map(s => [s, 0]));

/** Masterworked stats of a piece from its rolled stats: +5 in the three lowest. */
export function masterworked(rolled) {
  const off = [...STATS].sort((a, b) => rolled[a] - rolled[b] || STATS.indexOf(a) - STATS.indexOf(b)).slice(0, 3);
  return { off, stats: Object.fromEntries(STATS.map(s => [s, rolled[s] + (off.includes(s) ? MASTERWORK : 0)])) };
}

/**
 * input: {
 *   targets: {stat: number}, must: {stat: bool}, extra: stat|null,
 *   cls, subclass, slots, fragments: {id: 'on'|'off'}, suggest: bool,
 *   balancedOnly: bool             - farmed pieces only get Balanced Tuning, so any tuned stat will do
 *   boosts: {stat: number}         - already counted towards the targets
 *   exotic: 'none' | 'any' | {name, hashes, slot, ownedOnly}
 *   sets: [{set, count}]           - set bonuses the build must have
 *   owned: [{id, hash, slot, exotic, set, stats, off, tuned: stat|'any'|null}], ownedOnly: bool
 *   balancedCount?: number - only look at builds with exactly this many Balanced Tuning pieces
 *   beat?: {must, rest}    - only look for builds with a smaller shortfall; returns {none: true} if there are none
 *   check?: bool           - only answer {shortfall, missing, proven}
 *   limit?: seconds for each shortfall goal, pieces?: number (tests only)
 * }
 */
export function solve(highs, input) {
  const N = input.pieces ?? PIECES;
  const exotic = input.exotic ?? 'none', chosen = typeof exotic === 'object' ? exotic : null;
  const owned = (input.owned ?? []).filter(o => o.slot < N &&
    (!o.exotic || (exotic !== 'none' && (!chosen || chosen.hashes.includes(o.hash)))) && !(chosen && !o.exotic && o.slot === chosen.slot));
  const sets = input.sets ?? [];
  const all = FRAGMENTS[input.subclass] ?? [];
  const locked = all.filter(f => input.fragments?.[f.id] === 'on');
  const free = Math.max(0, input.slots - locked.length);
  const optional = input.suggest && free > 0
    ? all.filter(f => !input.fragments?.[f.id] && Object.values(fragmentStats(f, input.cls)).some(v => v > 0)) : [];
  const fixed = zero();
  for (const f of locked) for (const [s, v] of Object.entries(fragmentStats(f, input.cls))) fixed[s] += v;
  for (const s of STATS) fixed[s] += input.boosts?.[s] ?? 0;

  // Linear expressions are Maps of variable -> coefficient.
  // b = to farm with Balanced Tuning, t = to farm with +5/-5, p/q = the same for an owned piece.
  const lin = STATS.map(() => new Map());
  const frames = input.ownedOnly ? [] : FRAMES;
  frames.forEach((f, k) => STATS.forEach((s, i) => {
    lin[i].set('b' + k, f.stats[s] + (f.off.includes(s) ? 1 : 0));
    lin[i].set('t' + k, f.stats[s]);
  }));
  const canSwap = owned.map(o => !!o.tuned);
  owned.forEach((o, k) => STATS.forEach((s, i) => {
    lin[i].set('p' + k, o.stats[s] + (o.off.includes(s) ? 1 : 0));
    if (canSwap[k]) lin[i].set('q' + k, o.stats[s] + (o.tuned === s ? TUNE : 0));
  }));
  // u = +5 in a stat that isn't fixed by an owned piece, d = -5
  STATS.forEach((_, i) => { lin[i].set('u' + i, TUNE); lin[i].set('d' + i, -TUNE); lin[i].set('m' + i, MOD); });
  optional.forEach((f, j) => {
    for (const [s, v] of Object.entries(fragmentStats(f, input.cls))) lin[STATS.indexOf(s)].set('f' + j, v);
  });

  const rows = [], ints = [], bins = [], bounds = [];
  const row = (map, op, rhs) => { if ([...map].some(([, c]) => c)) rows.push(`${expr(map)} ${op} ${rhs}`); else check(op, rhs); };
  let impossible = false;
  const check = (op, rhs) => { if ((op !== '<=' && rhs > 0) || (op !== '>=' && rhs < 0)) impossible = true; };
  const sum = (names, c = 1) => names.map(n => [n, c]);
  const B = frames.map((_, k) => 'b' + k), T = frames.map((_, k) => 't' + k);
  const P = owned.map((_, k) => 'p' + k), Q = owned.flatMap((_, k) => canSwap[k] ? ['q' + k] : []);
  const usesOwned = test => owned.flatMap((o, k) => test(o) ? (canSwap[k] ? ['p' + k, 'q' + k] : ['p' + k]) : []);
  const I = STATS.map((_, i) => i), U = I.map(i => 'u' + i), D = I.map(i => 'd' + i), M = I.map(i => 'm' + i);
  const F = optional.map((_, j) => 'f' + j), Z = frames.map((_, k) => 'z' + k), farm = [...B, ...T];
  ints.push(...B, ...T, ...U, ...D, ...M); bins.push(...F, ...(input.check === 'fit' ? [] : Z), ...P, ...Q);

  row(sum([...farm, ...P, ...Q]), '=', N);
  for (let s = 0; s < N; s++) row(sum(usesOwned(o => o.slot === s)), '<=', 1);
  row(sum(M), '=', N);
  const fixedUp = i => owned.flatMap((o, k) => o.tuned === STATS[i] ? ['q' + k] : []);
  const anyUp = owned.flatMap((o, k) => o.tuned === 'any' ? ['q' + k] : []);
  row([...sum(U), ...sum(T, -1), ...sum(anyUp, -1)], '=', 0);
  row([...sum(D), ...sum(T, -1), ...sum(Q, -1)], '=', 0);
  // A tuning mod never adds and removes the same stat; this makes a valid pairing always possible.
  I.forEach(i => {
    const own = new Set(fixedUp(i));
    row([['u' + i, 1], ['d' + i, 1], ...sum(T, -1), ...sum(Q.filter(q => !own.has(q)), -1)], '<=', 0);
  });

  // x = one farmed piece is the exotic. At most one exotic is worn; a chosen exotic is always worn.
  const canFarmExotic = !input.ownedOnly && exotic !== 'none' && !chosen?.ownedOnly;
  const X = canFarmExotic ? ['x'] : []; bins.push(...X);
  const ownExotic = usesOwned(o => o.exotic);
  row(sum([...ownExotic, ...X]), chosen ? '=' : '<=', 1);
  if (X.length) row([['x', 1], ...sum(farm, -1)], '<=', 0);

  // g = farmed pieces that come from a set. Exotics never belong to one.
  const G = input.ownedOnly ? [] : sets.map((_, n) => 'g' + n); ints.push(...G);
  sets.forEach((s, n) => row(sum([...usesOwned(o => !o.exotic && o.set === s.set), ...(G[n] ? [G[n]] : [])]), '>=', s.count));
  if (G.length) row([...sum(G), ...sum(X), ...sum(farm, -1)], '<=', 0);

  if (input.balancedOnly) row([...sum(T), ...sum(X, -1)], '<=', 0);
  if (input.balancedCount !== undefined) row(sum([...B, ...P]), '=', input.balancedCount);
  if (F.length) row(sum(F), '<=', free);
  const fit = input.check === 'fit';
  if (!fit) frames.forEach((_, k) => row([['b' + k, 1], ['t' + k, 1], ['z' + k, -N]], '<=', 0));

  const wanted = I.filter(i => input.targets[STATS[i]] > 0);
  if (fit) for (const i of wanted) {
    // Everything comes in steps of 5, except the +1 of Balanced Tuning. So a target needs enough steps of 5, where
    // the balanced pieces together can stand in for one step (w). Same answer as adding up points, much faster to rule out.
    const goal = input.targets[STATS[i]] - fixed[STATS[i]], steps = [], ones = [];
    for (const [n, c] of lin[i]) { const one = c % 5 === 1 || c % 5 === -4 ? 1 : 0; steps.push([n, (c - one) / 5]); if (one) ones.push([n, 1]); }
    if (steps.some(([, c]) => !Number.isInteger(c))) { row(lin[i], '>=', goal); continue; }
    const up = Math.ceil(goal / 5), rest = goal - 5 * (up - 1); // rest = 1..5
    row([...steps, ['w' + i, 1]], '>=', up); row([...ones, ['w' + i, -rest]], '>=', 0); bins.push('w' + i);
  } else {
    for (const i of wanted) row([...lin[i], ['s' + i, 1]], '>=', input.targets[STATS[i]] - fixed[STATS[i]]);
    for (const i of wanted) row([['worst', 1], ['s' + i, -1]], '>=', 0);
  }
  if (input.check && !fit) for (const i of wanted) { row([['s' + i, 1], ['y' + i, -400]], '<=', 0); bins.push('y' + i); }
  if (input.extra) {
    const i = STATS.indexOf(input.extra);
    row([['extra', 1], ...[...lin[i]].map(([n, c]) => [n, -c])], '<=', fixed[input.extra]);
    bounds.push(`extra <= ${STAT_CAP}`, 'extra >= -100');
  }
  // Pieces to farm that need a specific tuned stat. An exotic can use every tuning mod, so it doesn't count.
  if (!fit) row([['hunt', 1], ...sum(T, -1), ...sum(X)], '>=', 0);

  // Solve the goals one after another, each time keeping what the earlier goals reached.
  let result = null;
  let proven = true, timedOut = false;
  const times = [];
  // Goals with a limit only choose between equally good builds, so there the best one found in time will do.
  const goal = (sense, map, limit) => {
    if (![...map].length) return 0;
    const lp = `${sense}\n obj: ${expr(map)}\nSubject To\n` + rows.map((r, n) => ` c${n}: ${r}`).join('\n') +
      `\nBounds\n${bounds.map(b => ' ' + b).join('\n')}\nGeneral\n ${ints.join('\n ')}\nBinary\n ${bins.join('\n ')}\nEnd`;
    const started = performance.now();
    const next = highs.solve(lp, { mip_rel_gap: 0, mip_abs_gap: 0.5, output_flag: false, time_limit: limit ?? input.limit ?? 20 });
    times.push(Math.round(performance.now() - started));
    const usable = next.Status === 'Optimal' ||
      (/time limit/i.test(next.Status) && Number.isFinite(next.ObjectiveValue) && isWhole(next));
    if (next.Status !== 'Optimal') {
      if (!result && next.Status === 'Infeasible') return undefined;
      if (!limit) proven = false;
      if (!usable) {
        if (!result) { timedOut = true; return undefined; }
        return 0; // keep the build found by the earlier goals
      }
    }
    result = next;
    const v = Math.round([...map].reduce((t, [n, c]) => t + c * val(n), 0));
    row(map, sense === 'Minimize' ? '<=' : '>=', v);
    return v;
  };
  const isWhole = r => [...ints, ...bins].every(n => {
    const v = r.Columns[n]?.Primal ?? 0;
    return Number.isFinite(v) && Math.abs(v - Math.round(v)) < 1e-5;
  });
  const val = n => result.Columns[n]?.Primal ?? 0;

  const must = wanted.filter(i => input.must?.[STATS[i]]), rest = wanted.filter(i => !input.must?.[STATS[i]]);
  const none = () => ({ none: true, proven: !timedOut });
  if (impossible) return none();
  if (input.beat && input.balancedCount !== undefined && !Object.values(input.must ?? {}).some(Boolean)) {
    // Points a build can hand out at most. If even that leaves a shortfall as big as the current one, skip it.
    const gain = optional.map(f => Object.values(fragmentStats(f, input.cls)).reduce((t, v) => t + Math.max(0, v), 0))
      .sort((a, b) => b - a).slice(0, free).reduce((t, v) => t + v, 0);
    const piece = Math.max(90, ...owned.map(o => STATS.reduce((t, s) => t + o.stats[s], 0)));
    const most = (piece + MOD) * N + 3 * input.balancedCount + gain + STATS.reduce((t, s) => t + fixed[s], 0);
    const needed = STATS.reduce((t, s) => t + (input.targets[s] || 0), 0);
    if (needed - most >= input.beat.rest) return { none: true, proven: true };
  }
  if (fit) { // only: can every target be met?
    row([['any', 1]], '>=', 0);
    return goal('Minimize', [['any', 1]]) === undefined ? none() : { shortfall: 0, missing: {}, proven: true };
  }
  const missMust = goal('Minimize', sum(must.map(i => 's' + i)));
  if (missMust === undefined) return none();
  const missRest = goal('Minimize', sum(rest.map(i => 's' + i)));
  if (missRest === undefined) return none();
  if (input.beat && (missMust > input.beat.must || (missMust === input.beat.must && missRest >= input.beat.rest)))
    return { none: true, proven };
  if (input.check) { // only: what is missing, in as few stats as possible
    if (missRest > 0) goal('Minimize', sum(wanted.map(i => 'y' + i)), 1);
    const missing = Object.fromEntries(wanted.map(i => [STATS[i], Math.round(val('s' + i))]));
    return { shortfall: missMust + missRest, missing, proven, miss: { must: missMust, rest: missRest } };
  }
  if (input.extra) goal('Maximize', [['extra', 1]]);
  // Use what is owned first. Then spread a shortfall evenly, and keep farming easy: few pieces with a specific tuned stat, few different rolls, few extra fragments.
  if (owned.length && farm.length && goal('Minimize', sum(farm), 3) === undefined) return none();
  if (missMust + missRest > 0) goal('Minimize', [['worst', 1]], 1);
  if (goal('Minimize', [['hunt', 3], ...sum(Z, 2), ...sum(F)], 1.5) === undefined) return none();

  return assemble(input, n => Math.round(val(n)), { N, frames, owned, sets, chosen, locked, optional, proven, times });
}

function expr(map) {
  let out = '', n = 0;
  for (const [name, c] of map) {
    if (!c) continue;
    out += `${c < 0 ? ' -' : n ? ' +' : ''} ${Math.abs(c)} ${name}`;
    if (++n % 12 === 0) out += '\n  ';
  }
  return out.trim();
}

function assemble(input, val, { N, frames, owned, sets, chosen, locked, optional, proven, times }) {
  const pieces = [];
  owned.forEach((o, k) => {
    if (val('p' + k)) pieces.push({ slot: o.slot, owned: o, stats: { ...o.stats }, off: o.off, exotic: !!o.exotic, set: o.set, tuning: { type: 'balanced' } });
    else if (o.tuned && val('q' + k)) pieces.push({ slot: o.slot, owned: o, stats: { ...o.stats }, off: o.off, exotic: !!o.exotic, set: o.set, tuning: { type: 'swap' } });
  });
  const farmed = [];
  frames.forEach((f, k) => {
    for (const [v, type] of [['t', 'swap'], ['b', 'balanced']]) for (let n = val(v + k); n > 0; n--)
      farmed.push({ frame: f, stats: { ...f.stats }, off: f.off, exotic: false, set: -1, tuning: { type } });
  });
  pieces.push(...farmed);

  // Pair every +5 with a -5 on a different stat; take the busiest stat first so it always works out.
  const swaps = pieces.filter(p => p.tuning.type === 'swap');
  const fixedStat = p => p.owned && p.owned.tuned !== 'any' ? p.owned.tuned : null;
  const up = STATS.map((s, i) => val('u' + i) + swaps.filter(p => fixedStat(p) === s).length), down = STATS.map((_, i) => val('d' + i));
  const pairs = [];
  for (let left = up.reduce((a, b) => a + b, 0); left > 0; left--) {
    const order = STATS.map((_, i) => i).sort((a, b) => (up[b] + down[b]) - (up[a] + down[a]));
    let i, j;
    if (up[order[0]] > 0) { i = order[0]; j = order.find(x => x !== i && down[x] > 0); }
    else { j = order[0]; i = order.find(x => x !== j && up[x] > 0); }
    up[i]--; down[j]--; pairs.push({ plus: STATS[i], minus: STATS[j] });
  }
  pairs.sort((a, b) => STATS.indexOf(a.plus) - STATS.indexOf(b.plus) || STATS.indexOf(a.minus) - STATS.indexOf(b.minus));
  for (const p of [...swaps.filter(fixedStat), ...swaps.filter(p => !fixedStat(p))]) {
    const n = fixedStat(p) ? pairs.findIndex(x => x.plus === fixedStat(p)) : 0;
    Object.assign(p.tuning, pairs.splice(n, 1)[0]);
  }

  // The farmed exotic is the piece that would be hardest to get as a legendary.
  if (val('x') && farmed.length) {
    const p = farmed.find(p => p.tuning.type === 'swap') ?? farmed[0];
    p.exotic = true; if (chosen) { p.slot = chosen.slot; p.name = chosen.name; }
  }
  // Farmed pieces take the slots that are left, and the set pieces that are still missing.
  const need = sets.flatMap(s => Array(Math.max(0, s.count - pieces.filter(p => p.owned && !p.exotic && p.set === s.set).length)).fill(s.set));
  const openSlots = Array.from({ length: N }, (_, s) => s).filter(s => !pieces.some(p => p.slot === s));
  for (const p of farmed) {
    if (p.slot === undefined) p.slot = openSlots.shift();
    if (!p.exotic && need.length) p.set = need.shift();
  }
  pieces.sort((a, b) => a.slot - b.slot);
  const mods = STATS.flatMap((s, i) => Array(val('m' + i)).fill(s));
  pieces.forEach((p, n) => { p.mod = mods[n]; });

  const suggested = optional.filter((_, j) => val('f' + j));
  const parts = { armor: zero(), tuning: zero(), mods: zero(), fragments: zero(), boosts: { ...zero(), ...input.boosts } };
  for (const p of pieces) {
    for (const s of STATS) parts.armor[s] += p.stats[s];
    const change = p.tuning.type === 'swap'
      ? { [p.tuning.plus]: TUNE, [p.tuning.minus]: -TUNE } : Object.fromEntries(p.off.map(s => [s, 1]));
    for (const [s, v] of Object.entries(change)) { p.stats[s] += v; parts.tuning[s] += v; }
    p.stats[p.mod] += MOD; parts.mods[p.mod] += MOD;
  }
  for (const f of [...locked, ...suggested])
    for (const [s, v] of Object.entries(fragmentStats(f, input.cls))) parts.fragments[s] += v;
  const totals = {}, missing = {}, miss = { must: 0, rest: 0 };
  for (const s of STATS) {
    totals[s] = Object.values(parts).reduce((t, p) => t + p[s], 0);
    missing[s] = Math.max(0, (input.targets[s] || 0) - totals[s]);
    miss[input.must?.[s] ? 'must' : 'rest'] += missing[s];
  }
  return {
    pieces, locked, suggested, parts, totals, missing, miss, proven, times,
    shortfall: STATS.reduce((t, s) => t + missing[s], 0),
    farm: farmed.length,
    tuned: farmed.filter(p => p.tuning.type === 'swap' && !p.exotic).length,
  };
}
