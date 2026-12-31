// Runs the tests of the calculations side by side. Usage: node tests/all.mjs
import { spawn } from 'node:child_process'; import path from 'node:path';
const tests = ['sources', 'fit 0', 'needs 0', 'dim 0', 'owned 0', 'equip 0', 'brute 0', 'builds 0', 'd1'];
const results = await Promise.all(tests.map(t => new Promise(done => {
  const [name, ...args] = t.split(' '), started = Date.now(); let out = '';
  const p = spawn(process.execPath, [path.join(import.meta.dirname, name + '.mjs'), ...args]);
  p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
  p.on('exit', code => { console.log(code === 0 ? 'ok' : 'FAILED', t, Math.round((Date.now() - started) / 1000) + ' s'); if (code) console.log(out.slice(-3000)); done(code === 0); });
})));
process.exitCode = results.every(Boolean) ? 0 : 1;
