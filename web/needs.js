// Works out which aspects and fragments a build can't do without, and what to lower to get rid of them.
import { ASPECTS, FRAGMENTS } from './data.js';
import { STATS, fragmentStats } from './solver.js';

const CHECK_SECONDS = 1.5, SPLIT_SECONDS = 6, PIECES = 5;
const raises = (f, cls) => Object.values(fragmentStats(f, cls)).some(v => v > 0);

/** Most fragment slots two aspects can give when these are among them; without = an aspect that can't be used. */
export function capacity(list, ids, without) {
  const rest = list.filter(a => !ids.includes(a.id) && a.id !== without).map(a => a.slots).sort((a, b) => b - a);
  return list.filter(a => ids.includes(a.id)).reduce((t, a) => t + a.slots, 0) + rest.slice(0, 2 - ids.length).reduce((t, v) => t + v, 0);
}

/** Can the targets be met? {reach: true | false | null when unknown, missing: {stat: points}} */
async function check(run, input) {
  const q = { ...input, must: {}, extra: null };
  const fit = await run({ ...q, check: 'fit', limit: CHECK_SECONDS });
  if (!fit.none) return { reach: true, missing: {} };
  if (!fit.proven) {
    const parts = await Promise.all(Array.from({ length: PIECES + 1 }, (_, balancedCount) =>
      run({ ...q, check: 'fit', balancedCount, beat: { must: 0, rest: 1 }, limit: SPLIT_SECONDS })));
    if (parts.some(p => !p.none)) return { reach: true, missing: {} };
    if (!parts.every(p => p.proven)) return { reach: null, missing: {} };
  }
  const r = await run({ ...q, check: true, limit: CHECK_SECONDS });
  return { reach: false, missing: r.missing ?? {} };
}

/** The same question with this many slots. Fragments the user chose give way when they don't fit: only the targets count here. */
function withSlots(input, slots) {
  const all = FRAGMENTS[input.subclass], on = all.filter(f => input.fragments[f.id] === 'on');
  if (on.length <= slots) return { ...input, slots };
  const fragments = { ...input.fragments };
  for (const f of all) { if (fragments[f.id] === 'on') delete fragments[f.id]; else if (!input.suggest) fragments[f.id] = 'off'; }
  return { ...input, slots, fragments, suggest: true };
}

/**
 * run(input) -> Promise<result>, input = solver input without slots, picks = the aspects the user chose.
 * Returns null when the targets can't be met anyway; then nothing is required. Otherwise {
 *   slots,                      the fewest fragment slots that will do
 *   aspects: [id],              the user's picks that still fit, plus the required ones
 *   dropped: [id],              picks that leave too few slots
 *   required: {id: missing},    aspects that can't go; lowering the targets by `missing` frees them
 *   blocked: {id: missing} }    aspects that would leave too few slots
 */
export async function aspectNeeds(run, input, picks) {
  const list = ASPECTS[input.cls][input.subclass], known = new Map();
  const at = slots => { if (!known.has(slots)) known.set(slots, check(run, withSlots(input, slots))); return known.get(slots); };
  const sizes = [...new Set(list.flatMap(a => list.filter(b => b !== a).map(b => a.slots + b.slots)))].sort((a, b) => b - a);
  if ((await at(sizes[0])).reach !== true) return null;
  let slots = sizes[0]; // stop at the first size that is proven to be too small
  for (const s of sizes.slice(1)) { if ((await at(s)).reach === false) break; slots = s; }

  const fits = ids => capacity(list, ids) >= slots;
  const kept = [picks, picks.slice(0, 1), picks.slice(1), []].find(fits), aspects = [...kept], required = {}, blocked = {};
  for (let again = true; again;) {
    again = false;
    for (const a of list) {
      const others = aspects.filter(id => id !== a.id); if (required[a.id] || others.length > 1) continue;
      const left = capacity(list, others, a.id); if (left >= slots) continue;
      required[a.id] = (await at(left)).missing; again = true;
      if (!aspects.includes(a.id)) aspects.push(a.id);
    }
  }
  if (aspects.length < 2) for (const a of list) if (!aspects.includes(a.id) && !fits([...aspects, a.id])) blocked[a.id] = (await at(capacity(list, [...aspects, a.id]))).missing;
  return { slots, aspects, dropped: picks.filter(id => !aspects.includes(id)), required, blocked };
}

/**
 * For a build that meets the targets. Returns { fragments: {id: missing}, full: missing | null }:
 * the fragments it can't do without, and whether the targets need every slot that is still free.
 */
export async function fragmentNeeds(run, input, build) {
  // Something counts as required only when no other fragment can take its place, also when the user picks them all by hand.
  const inUse = [...build.locked, ...build.suggested].filter(f => raises(f, input.cls)), fragments = {};
  const [free] = await Promise.all([
    input.suggest && input.slots > build.locked.length ? check(run, { ...input, slots: input.slots - 1 }) : null,
    ...inUse.map(async f => {
      const c = await check(run, { ...input, suggest: true, fragments: { ...input.fragments, [f.id]: 'off' } });
      if (c.reach === false) fragments[f.id] = c.missing;
    })]);
  return { fragments, full: free?.reach === false ? free.missing : null };
}

/** What to change to get rid of something required: "lower Health to 90". */
export const lowerText = (missing, targets, names) => {
  const l = STATS.filter(s => missing[s] > 0).map(s => `${names[s]} to ${targets[s] - missing[s]}`);
  return l.length ? 'lower ' + (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l.at(-1) : l[0]) : '';
};
