// Makes web/d1/data.js: the Destiny 1 armor, ghosts and artifacts and their stat nodes. Destiny 1 no longer changes, so this rarely has to run.
// Usage: node scripts/build-data-d1.mjs [folder with base.json and strings.json]. Without a folder it downloads them (50 MB).
// Source: Bungie's Destiny 1 database, as Destiny Item Manager keeps it (Bungie's own copy needs an API key).
import fs from 'node:fs'; import path from 'node:path';
const FROM = 'https://raw.githubusercontent.com/DestinyItemManager/DIM/master/src/data/d1/manifests/d1-manifest-', dir = process.argv[2];
const load = async (file, url) => dir ? JSON.parse(fs.readFileSync(path.join(dir, file))) : (await fetch(FROM + url)).json();
const [base, strings] = await Promise.all([load('base.json', 'base.json'), load('strings.json', 'strings-en.json')]);

const BUCKETS = [3448274439, 3551918588, 14239492, 20886954, 1585787867, 434908299, 4023194814]; // helmet, arms, chest, legs, class item, artifact, ghost
const STEP = { 1034209669: 0, 1263323987: 1, 193091484: 2 }, INFUSE = 1270552711, LIFE_EXOTIC = 4044819214; // Intellect, Discipline, Strength
const EXOTIC = 6, ICONS = '/common/destiny_content/icons/';

const names = strings.DestinyInventoryItemDefinition, grids = {}, items = {};
const readGrid = hash => {
  if (grids[hash]) return grids[hash];
  const g = { stats: {}, infuse: false, life: false };
  (base.DestinyTalentGridDefinition[hash]?.nodes ?? []).forEach((n, i) => (n.steps ?? []).forEach((s, k) => {
    if (s.nodeStepHash in STEP) g.stats[`${n.nodeHash ?? i}.${s.stepIndex ?? k}`] = STEP[s.nodeStepHash];
    if (s.nodeStepHash === INFUSE) g.infuse = true;
    if (s.nodeStepHash === LIFE_EXOTIC) g.life = true;
  }));
  return grids[hash] = g;
};
for (const [hash, i] of Object.entries(base.DestinyInventoryItemDefinition)) {
  const slot = BUCKETS.indexOf(i.bucketTypeHash), name = names[hash]?.itemName ?? i.itemName;
  if (slot < 0 || !name || !i.talentGridHash) continue; // engrams have no talent grid
  const g = readGrid(i.talentGridHash);
  if (!Object.keys(g.stats).length && i.tierType < 5) continue; // greens and blues without a stat to choose are never the best
  const icon = i.icon?.startsWith(ICONS) ? i.icon.slice(ICONS.length) : '';
  // Exotic class items don't count towards the one exotic you may wear.
  items[hash] = [name, slot, i.classType ?? 3, i.tierType === EXOTIC && slot < 4 && !g.life ? 1 : 0, icon, i.talentGridHash];
}
// Many grids are the same for our purpose: keep each kind once.
const kinds = [], at = new Map(), kindOf = h => {
  const g = grids[h], k = JSON.stringify([g.stats, g.infuse]);
  if (!at.has(k)) { at.set(k, kinds.length); kinds.push([g.stats, g.infuse ? 1 : 0]); }
  return at.get(k);
};
for (const i of Object.values(items)) i[5] = kindOf(i[5]);
const out = path.join(import.meta.dirname, '../web/d1/data.js');
fs.writeFileSync(out, `// Made by scripts/build-data-d1.mjs from Bungie's Destiny 1 database.
// hash: [name, slot, class (0 Titan, 1 Hunter, 2 Warlock, 3 any), counts as the exotic, icon, grid]
export const ITEMS = ${JSON.stringify(items)};
// grid: [{'node.step': 0 Intellect, 1 Discipline, 2 Strength}, can be infused]
export const GRIDS = ${JSON.stringify(kinds)};
`);
const all = Object.values(items);
console.log(`${all.length} items, ${kinds.length} grids, ${Math.round(fs.statSync(out).size / 1024)} KB; per slot ${BUCKETS.map((_, s) => all.filter(i => i[1] === s).length)}; exotics ${all.filter(i => i[3]).length}`);
