import loadHighs from './vendor/highs.mjs';
import { solve } from './solver.js';

const ready = loadHighs();
self.onmessage = async ({ data: { id, input } }) => {
  try { self.postMessage({ id, result: solve(await ready, input) }); }
  catch (e) { self.postMessage({ id, error: e.message || String(e) }); }
};
