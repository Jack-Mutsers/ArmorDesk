// Checks where every armor set comes from and what the set search finds. Usage: node tests/sources.mjs [query]
import assert from 'node:assert/strict';
import { SETS } from '../web/data.js'; import { setSearch, sourceText } from '../web/sources.js';
const find = q => SETS.filter(setSearch(q)), from = q => [...new Set(find(q).map(s => s.source[0]))].sort();
if (process.argv[2]) { for (const s of find(process.argv[2])) console.log(s.name, '|', sourceText(s)); process.exit(); }
const by = {}; for (const s of SETS) { assert(s.source, s.name + ' has no source'); ((by[s.source[1]] ??= {})[s.source[0]] ??= []).push(s.name); }
console.log(by);
const names = kind => Object.keys(by[kind]).sort();
assert.deepEqual(from('trials'), ['Trials of Osiris']); assert.deepEqual(from('Vault of Glass'), ['Vault of Glass']); assert.deepEqual(from('vog'), ['Vault of Glass']);
assert.deepEqual(from('raids'), names('Raid')); assert.deepEqual(from('raid'), names('Raid')); assert.deepEqual(from('dungeons'), names('Dungeon'));
assert.deepEqual(from('pvp'), ['Competitive', 'Crucible', 'Iron Banner', 'Trials of Osiris']);
assert.deepEqual(from('PvE'), ['Ops', 'Destination', 'Gambit', 'Event'].flatMap(names).sort());
assert.deepEqual(['raids', 'dungeons', 'pvp', 'pve'].flatMap(find).length, SETS.length); // every set is in exactly one
assert.equal(new Set(['raids', 'dungeons', 'pvp', 'pve'].flatMap(find)).size, SETS.length);
for (const n of ['Crucible', 'Competitive', 'Iron Banner']) assert.deepEqual(from(n), [n]);
for (const s of SETS) assert(find(sourceText(s)).includes(s) && find(s.name).includes(s) && find(sourceText(s)).every(x => x.source[0].startsWith(s.source[0]) || s.source[0].startsWith(x.source[0])), s.name);
assert.deepEqual(from("king's fall"), from('kings fall')); assert.deepEqual(from('raids vault of glass'), ['Vault of Glass']); assert.deepEqual(from('trials iron banner'), ['Iron Banner', 'Trials of Osiris']);
assert(find('raids grenade').length < find('raids').length && find('raids grenade').length); assert.equal(find('').length, SETS.length); assert.equal(find('pvp raids').length, find('pvp').length + find('raids').length); assert.deepEqual(from('pve europa'), ['Europa']);
for (let i = 1; i <= 14; i++) assert(find('vault of glass'.slice(0, i)).some(s => s.source[0] === 'Vault of Glass'), 'while typing'); assert.equal(find('desert perpetual').length, 2); assert.equal(find('epic').length, 1);
console.log('ok', SETS.length, 'sets;', ['trials', 'raids', 'dungeons', 'ops', 'destinations', 'events', 'pvp', 'pve'].map(q => q + ' ' + find(q).length).join(', '));
