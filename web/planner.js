// Runs the solver: a quick answer first, then, only if that is not proven best yet, the same question
// split by the number of Balanced Tuning pieces. Each part is much smaller, so together they finish the proof.
const QUICK_SECONDS = 2, SPLIT_SECONDS = 30, PIECES = 5;

/** run(input) -> Promise<result>; onUpdate(result) is called with every better answer. */
export async function plan(run, input, onUpdate = () => {}) {
  let best = await run({ ...input, limit: QUICK_SECONDS });
  if (best.proven) { if (!best.none) onUpdate(best); return best; }
  if (!best.none) onUpdate({ ...best, checking: true });
  const beat = best.none ? undefined : best.miss;
  const better = (a, b) => b.none || a.miss.must < b.miss.must || (a.miss.must === b.miss.must && a.miss.rest < b.miss.rest);
  let proven = true;
  await Promise.all(Array.from({ length: PIECES + 1 }, (_, n) => PIECES - n).map(async balancedCount => {
    const r = await run({ ...input, balancedCount, beat, limit: SPLIT_SECONDS });
    if (!r.proven) proven = false;
    if (!r.none && better(r, best)) { best = r; onUpdate({ ...best, checking: true }); }
  }));
  if (best.none) return { none: true, proven };
  best = { ...best, proven };
  onUpdate(best);
  return best;
}
