// Searching set bonuses by name, effect and source: "vault of glass", "raids", "pvp grenade".
import { SETS } from './data.js';

// Words for a group of sources -> the kinds in it. PvE is everything that isn't PvP, a raid or a dungeon.
const GROUPS = [
  [['raid', 'raids'], ['Raid']], [['dungeon', 'dungeons'], ['Dungeon']], [['pvp'], ['PvP']], [['pve'], ['Destination', 'Ops', 'Gambit', 'Event']],
  [['ops', 'vanguard', 'vanguard ops', 'strike', 'strikes'], ['Ops']], [['destination', 'destinations', 'planet', 'planets', 'patrol'], ['Destination']], [['event', 'events'], ['Event']],
];
// Other words for one source.
const ALSO = { 'Vault of Glass': ['vog'], 'Deep Stone Crypt': ['dsc'], 'Garden of Salvation': ['gos'], "King's Fall": ['kf'], 'Last Wish': ['lw'], 'Root of Nightmares': ['ron'],
  'Vow of the Disciple': ['votd', 'vow'], 'Desert Perpetual': ['desert perpetual'], 'Desert Perpetual (Epic)': ['desert perpetual', 'epic', 'epic desert perpetual'],
  'Trials of Osiris': ['trials', 'osiris'], 'Iron Banner': ['ib'], Competitive: ['comp', 'glory'], 'Sparrow Racing League': ['srl'], 'Lawless Frontier': ['renegades'],
  'Pinnacle & Arena Ops': ['pinnacle', 'pinnacle ops', 'arena', 'arena ops'], 'Fireteam & Solo Ops': ['fireteam', 'fireteam ops', 'solo', 'solo ops'] };

export const plain = s => s.toLowerCase().replace(/['\u2019]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const sourceText = s => s.source ? s.source[0] + ({ Raid: ' raid', Dungeon: ' dungeon' }[s.source[1]] ?? '') : '';

const phrases = new Map(); // what people type -> names of the sources it stands for
for (const { source } of SETS) if (source) {
  const [name, kind] = source, own = plain(name);
  for (const p of [own, 'the ' + own, ...(ALSO[name] ?? []), ...GROUPS.filter(g => g[1].includes(kind)).flatMap(g => g[0])])
    phrases.set(p, (phrases.get(p) ?? new Set()).add(name));
}
const LONGEST = Math.max(...[...phrases.keys()].map(p => p.split(' ').length));
// The words of its sources belong to a set as well, so results already fit while someone is still typing.
const textOf = new Map(SETS.map(s => [s, plain([s.name, ...s.bonuses.flatMap(b => [b.name, b.text]), ...[...phrases].filter(([, names]) => names.has(s.source?.[0])).map(([p]) => p)].join(' '))]));

/** query -> test for a set. A source or group that is typed in full only shows sets from there; all other words must appear somewhere. */
export function setSearch(query) {
  const words = plain(query).split(' ').filter(Boolean), asked = [], rest = [];
  for (let i = 0; i < words.length;) {
    let n = Math.min(LONGEST, words.length - i); while (n && !phrases.has(words.slice(i, i + n).join(' '))) n--;
    if (!n) { rest.push(words[i++]); continue; }
    asked.push(phrases.get(words.slice(i, i + n).join(' '))); i += n;
  }
  // "raids vault of glass" means that one raid, "trials iron banner" means both.
  const wide = a => asked.some(b => b.size < a.size && [...b].every(n => a.has(n)));
  const names = new Set(asked.filter(a => !wide(a)).flatMap(a => [...a]));
  return s => (!asked.length || names.has(s.source?.[0])) && rest.every(w => textOf.get(s).includes(w));
}
