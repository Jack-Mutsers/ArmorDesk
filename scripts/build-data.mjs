// Regenerates web/data.js from Bungie's public game database (the Destiny 2 manifest).
// Run after a game update:  node scripts/build-data.mjs
import fs from 'node:fs';

const STATS = {
  2996146975: 'weapons', 392767087: 'health', 1943323491: 'class',
  1735777505: 'grenade', 144602215: 'super', 4244567218: 'melee',
};
const NAME_TO_STAT = { Weapons: 'weapons', Health: 'health', Class: 'class', Grenade: 'grenade', Super: 'super', Melee: 'melee' };
const FRAGMENT_CATS = {
  'shared.prism.fragments': 'prismatic', 'shared.arc.fragments': 'arc', 'shared.solar.fragments': 'solar',
  'shared.void.fragments': 'void', 'shared.stasis.trinkets': 'stasis', 'shared.strand.fragments': 'strand',
};
const ELEMENTS = { prism: 'prismatic', arc: 'arc', solar: 'solar', void: 'void', stasis: 'stasis', strand: 'strand' };
// These two take 10 from a different stat depending on your class. The game data lists all three
// stats as conditional; Destiny Item Manager applies the same rule.
const PER_CLASS = new Set([1727069360, 2272984671]); // Spark of Focus, Echo of Persistence
const CLASS_STAT = { hunter: 'weapons', titan: 'health', warlock: 'class' };

const base = 'https://www.bungie.net';
const manifest = (await (await fetch(base + '/Platform/Destiny2/Manifest/')).json()).Response;
const load = async name => (await fetch(base + manifest.jsonWorldComponentContentPaths.en[name])).json();
const [defs, plugSets, setDefs, perkDefs, collectibles, activities, activityTypes] = await Promise.all([
  'DestinyInventoryItemDefinition', 'DestinyPlugSetDefinition', 'DestinyEquipableItemSetDefinition', 'DestinySandboxPerkDefinition', 'DestinyCollectibleDefinition', 'DestinyActivityDefinition', 'DestinyActivityTypeDefinition'].map(load));
const items = Object.values(defs);

const fragments = {}, archetypes = [], aspects = {};
for (const it of items) {
  const cat = it.plug?.plugCategoryIdentifier, name = it.displayProperties?.name;
  if (!cat || !name || name.startsWith('Empty') || it.redacted) continue;

  if (FRAGMENT_CATS[cat]) {
    let stats = {};
    for (const s of it.investmentStats ?? []) if (STATS[s.statTypeHash] && s.value) stats[STATS[s.statTypeHash]] = s.value;
    const f = { id: it.hash, name, stats };
    if (PER_CLASS.has(it.hash)) {
      f.stats = {};
      f.byClass = Object.fromEntries(Object.entries(CLASS_STAT).map(([c, s]) => [c, { [s]: stats[s] }]));
    }
    (fragments[FRAGMENT_CATS[cat]] ??= []).push(f);
  } else if (cat === 'armor_archetypes') {
    const m = /Primary Stat:\s*(\w+)\s+Secondary Stat:\s*(\w+)/.exec(it.displayProperties.description);
    if (m && !archetypes.some(a => a.name === name))
      archetypes.push({ name, primary: NAME_TO_STAT[m[1]], secondary: NAME_TO_STAT[m[2]] });
  } else {
    const m = /^(hunter|titan|warlock)\.(\w+)\.(aspects|totems)$/.exec(cat);
    if (m && ELEMENTS[m[2]] && it.plug.energyCapacity)
      ((aspects[m[1]] ??= {})[ELEMENTS[m[2]]] ??= []).push({ id: it.hash, name, slots: it.plug.energyCapacity.capacityValue });
  }
}
for (const list of Object.values(fragments)) list.sort((a, b) => a.name.localeCompare(b.name));
archetypes.sort((a, b) => a.name.localeCompare(b.name));
if (archetypes.length < 12 || archetypes.some(a => !a.primary || !a.secondary)) throw new Error('Archetypes look incomplete');

for (const els of Object.values(aspects)) for (const list of Object.values(els)) list.sort((a, b) => a.name.localeCompare(b.name));

// ---- armor, sets, mods and subclasses: what the account features need ----
const SLOT_BY_BUCKET = { 3448274439: 0, 3551918588: 1, 14239492: 2, 20886954: 3, 1585787867: 4 };
const SLOT_CAT = ['head', 'arms', 'chest', 'legs', 'class_item'].map(s => 'enhancements.v2_' + s);
const TUNING = 'core.gear_systems.armor_tiering.plugs.tuning.mods';
const CLASSES = ['titan', 'hunter', 'warlock']; // the game's own order
const cat = h => defs[h]?.plug?.plugCategoryIdentifier;
const setPlugs = s => (plugSets[s.reusablePlugSetHash || s.randomizedPlugSetHash]?.reusablePlugItems ?? s.reusablePlugItems ?? []).map(p => p.plugItemHash);
const socketCat = s => cat(s.singleInitialItemHash) || cat(setPlugs(s)[0]);
const must = (ok, what) => { if (!ok) throw new Error('Unexpected game data: ' + what); };

const ICON_PATH = '/common/destiny2_content/icons/'; // view.js puts this back in front
const icon = d => { const i = d.displayProperties.icon ?? ''; must(i.startsWith(ICON_PATH), 'icon of ' + d.displayProperties.name); return i.slice(ICON_PATH.length); };

// Where a set comes from: [name, kind]. Bungie names it for most sets, in a sentence such as: Source: "Vault of Glass" Raid.
const places = {}; // raids and dungeons, by name
for (const a of Object.values(activities)) {
  const kind = activityTypes[a.activityTypeHash]?.displayProperties?.name, name = (a.originalDisplayProperties?.name || a.displayProperties?.name || '').replace(/^The |:.*| \(.*/g, '');
  if (name.length > 3 && (kind === 'Raid' || kind === 'Dungeon')) places[name] = kind;
}
const KNOWN = [[/Trials of Osiris/, 'Trials of Osiris', 'PvP'], [/Iron Banner/, 'Iron Banner', 'PvP'], [/Glory/, 'Competitive', 'PvP'], [/Crucible/, 'Crucible', 'PvP'], [/Gambit/, 'Gambit', 'Gambit'],
  [/Solstice/, 'Solstice', 'Event'], [/Sparrow Racing/, 'Sparrow Racing League', 'Event'], [/Kepler/, 'Kepler', 'Destination'], [/Renegades/, 'Lawless Frontier', 'Destination']];
// Bungie leaves these out. From Destiny Item Manager's source list and blueberries.gg/armor/armor-set-bonus (July 2026), which agree.
const BY_HAND = { 'Pinnacle & Arena Ops': ['Bushido', 'Eutechnology', 'Swordmaster'], 'Fireteam & Solo Ops': ['Ferropotent', 'Luminopotent', 'Smoke Jumper Set', 'Techsec'],
  Crucible: ['Disaster Corps Set', 'Last Discipline', 'Triumphal Anthem', 'Wild Anthem'], Cosmodrome: ['Seventh Seraph'], 'Dreaming City': ['Reverie Dawn'], EDZ: ['Wildwood'], Europa: ['Crystocrene'],
  Moon: ['Dreambane'], Neomuna: ['Thunderhead'], Nessus: ['Exodus Down'], 'Pale Heart': ['First Ascent'], 'Throne World': ['Veritas'] };
function sourceOf(d) {
  const said = items.filter(i => i.equippingBlock?.equipableItemSetHash === d.hash).map(i => collectibles[i.collectibleHash]?.sourceString).find(s => s && !/^Random Perks/.test(s)) ?? '';
  const place = Object.keys(places).filter(n => said.includes(n)).sort((a, b) => b.length - a.length)[0];
  if (place) return [place + (/Epic/.test(said) ? ' (Epic)' : ''), places[place]];
  const known = KNOWN.find(k => k[0].test(said)); if (known) return known.slice(1);
  const name = Object.keys(BY_HAND).find(n => BY_HAND[n].includes(d.displayProperties.name));
  if (!name) { console.log('NO SOURCE for', d.displayProperties.name, said); return null; }
  return [name, / Ops$/.test(name) ? 'Ops' : name === 'Crucible' ? 'PvP' : 'Destination'];
}

const sets = [], setIndex = {};
for (const d of Object.values(setDefs).sort((a, b) => a.displayProperties.name.localeCompare(b.displayProperties.name))) {
  if (!d.displayProperties.name || d.redacted) continue;
  setIndex[d.hash] = sets.length;
  sets.push({ id: d.hash, name: d.displayProperties.name, source: sourceOf(d), bonuses: d.setPerks.map(p => ({
    count: p.requiredSetCount, name: perkDefs[p.sandboxPerkHash].displayProperties.name,
    text: perkDefs[p.sandboxPerkHash].displayProperties.description.replace(/\s+/g, ' ').trim(),
    icon: icon(perkDefs[p.sandboxPerkHash]) })) });
}

const armor = {}, icons = {}, modOptions = SLOT_CAT.map(() => new Map()), empty = { mods: [], stat: 0, tuning: 0 };
for (const it of items) {
  const slot = SLOT_BY_BUCKET[it.inventory?.bucketTypeHash], sockets = it.sockets?.socketEntries;
  if (slot === undefined || !sockets || it.redacted || !(it.classType in CLASSES)) continue;
  const cats = sockets.map(socketCat), tune = cats.indexOf(TUNING);
  if (tune < 0) continue;
  const general = sockets.findIndex(s => cat(s.singleInitialItemHash) === 'enhancements.v2_general' || setPlugs(s).some(h => cat(h) === 'enhancements.v2_general')), own = cats.flatMap((c, i) => c === SLOT_CAT[slot] ? [i] : []);
  if (general < 0 || !own.length) { console.log('skipped', it.displayProperties.name, it.hash, cats.map(c => c ?? '-').join(' ')); continue; }
  icons[it.hash] = icon(it);
  armor[it.hash] = [it.displayProperties.name, slot, it.classType, it.inventory.tierType === 6 ? 1 : 0, setIndex[it.equippingBlock?.equipableItemSetHash] ?? -1, tune,
    ...([general, ...own].join() === '0,1,2,3' ? [] : [[general, ...own]])];
  if (cats[general] === 'enhancements.v2_general') empty.stat = sockets[general].singleInitialItemHash; empty.mods[slot] = sockets[own[0]].singleInitialItemHash; empty.tuning = sockets[tune].singleInitialItemHash;
  for (const h of setPlugs(sockets[own[0]])) {
    const m = defs[h];
    if (cat(h) !== SLOT_CAT[slot] || !m.plug.energyCost || !/^(Helmet|Arms|Chest|Leg|Class Item) Armor Mod$/.test(m.itemTypeDisplayName)) continue;
    const list = modOptions[slot].get(m.displayProperties.name) ?? []; modOptions[slot].set(m.displayProperties.name, list);
    if (!list.some(o => o[0] === h)) list.push([h, m.plug.energyCost.energyCost]);
  }
}
const mods = modOptions.map(m => [...m].map(([name, options]) => ({ name, options: options.sort((a, b) => b[1] - a[1]) }))
  .sort((a, b) => a.name.localeCompare(b.name)));

const statMods = {}, tuning = {}, plugStats = {}, plugCost = {}, masterwork = {};
let balanced = 0;
for (const it of items) {
  const c = it.plug?.plugCategoryIdentifier; if (!c) continue;
  const st = (it.investmentStats ?? []).filter(s => STATS[s.statTypeHash] && s.value);
  if (/^enhancements\./.test(c) && it.plug.energyCost?.energyCost) plugCost[it.hash] = it.plug.energyCost.energyCost;
  if (c === 'enhancements.v2_general' && st.length === 1 && [5, 10].includes(st[0].value) && it.plug.energyCost) {
    plugStats[it.hash] = [[STATS[st[0].statTypeHash], st[0].value]];
    if (st[0].value === 10) statMods[STATS[st[0].statTypeHash]] = it.hash;
  } else if (c === TUNING && st.length) {
    if (st.length === 6) balanced = it.hash;
    else tuning[it.hash] = [STATS[st.find(s => s.value > 0).statTypeHash], STATS[st.find(s => s.value < 0).statTypeHash]];
  } else if ((c === 'armor_stats' || c === 'intrinsics' || c === 'enhancements.artifice') && st.length && st.every(s => !s.isConditionallyActive))
    plugStats[it.hash] = st.map(s => [STATS[s.statTypeHash], s.value]);
  else if (c === 'v460.plugs.armor.masterworks' && st.length === 6) masterwork[it.hash] = [st[0].value, it.plug.energyCapacity?.capacityValue ?? 0];
}
must(Object.keys(statMods).length === 6 && Object.keys(tuning).length === 30 && balanced, 'stat or tuning mods');

const subclasses = {};
for (const it of items) {
  if (it.inventory?.bucketTypeHash !== 3284755031 || !(it.classType in CLASSES)) continue;
  const cats = (it.sockets?.socketEntries ?? []).map(s => socketCat(s) ?? '');
  const at = re => cats.flatMap((c, i) => re.test(c) ? [i] : []);
  const frag = at(/fragments$|trinkets$/); if (!frag.length) continue;
  const plugs = at(/(aspects|totems)$/), first = i => it.sockets.socketEntries[i].singleInitialItemHash;
  const element = setPlugs(it.sockets.socketEntries[frag[0]]).map(h => FRAGMENT_CATS[cat(h)]).find(Boolean);
  must(plugs.length === 2 && element, 'subclass ' + it.displayProperties.name);
  (subclasses[CLASSES[it.classType]] ??= {})[element] = { id: it.hash, name: it.displayProperties.name, icon: icon(it),
    aspects: plugs, fragments: frag, emptyAspect: first(plugs[0]), emptyFragment: first(frag[0]) };
}
must(CLASSES.every(c => Object.keys(subclasses[c]).length === 6), 'subclasses');

const line = (name, v) => `export const ${name} = ${JSON.stringify(v)};\n`;
fs.writeFileSync(new URL('../web/data.js', import.meta.url),
  '// Generated by scripts/build-data.mjs - do not edit by hand.\n' + line('GAME_VERSION', manifest.version) +
  line('ARCHETYPES', archetypes) + line('FRAGMENTS', fragments) + line('ASPECTS', aspects) + line('SUBCLASSES', subclasses) + line('SETS', sets) +
  '// Per slot (helmet, arms, chest, legs, class item): mods with [plug, energy cost] versions, dearest first.\n' + line('MODS', mods) +
  line('STAT_MODS', statMods) + '// Tuning mod -> [raised stat, lowered stat]\n' + line('TUNING_MODS', tuning) + line('BALANCED_TUNING', balanced) + line('EMPTY', empty));
fs.writeFileSync(new URL('../web/data-account.js', import.meta.url),
  '// Generated by scripts/build-data.mjs - do not edit by hand.\n// item -> [name, slot, class, exotic, set, tuning socket, [stat mod socket, mod sockets...] if not 0,1,2,3]\n' + line('ARMOR', armor) + '// item -> picture\n' + line('ICONS', icons) +
  line('PLUG_STATS', plugStats) + line('PLUG_COST', plugCost) + '// masterwork plug -> [level, energy]\n' + line('MASTERWORK', masterwork));
console.log(manifest.version, archetypes.length, 'archetypes', sets.length, 'sets', Object.keys(armor).length, 'armor,',
  Object.values(armor).filter(a => a[3]).length, 'exotic; mods', mods.map(m => m.length).join('/'), 'multi', mods.flat().filter(m => m.options.length > 1).length,
  '\nempty', JSON.stringify(empty), '\nmasterwork', JSON.stringify([...new Set(Object.values(masterwork).map(String))]));
