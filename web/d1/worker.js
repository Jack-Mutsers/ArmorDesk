import { solveMine, solveIdeal } from './solver.js';
self.onmessage = ({ data: { id, view, input, targets } }) => {
  try { self.postMessage({ id, result: (view === 'mine' ? solveMine : solveIdeal)(input, targets) }); }
  catch (e) { self.postMessage({ id, error: e.message || String(e) }); }
};
