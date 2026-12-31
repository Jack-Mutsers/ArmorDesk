// Turns Bungie's profile response into the armor, characters and subclasses ArmorDesk works with.
import { STATS, masterworked } from './solver.js';
import { ARCHETYPES, SUBCLASSES, TUNING_MODS, BALANCED_TUNING } from './data.js';
import { ARMOR, PLUG_STATS, MASTERWORK } from './data-account.js';

export const PROFILE_COMPONENTS = '100,102,200,201,205,300,304,305,310';
export const CLASSES = ['titan', 'hunter', 'warlock'];
const BUCKET_SLOT = { 3448274439: 0, 3551918588: 1, 14239492: 2, 20886954: 3, 1585787867: 4 };
const POSTMASTER = 215593132, SUBCLASS_BUCKET = 3284755031;
export const STAT_HASH = { weapons: 2996146975, health: 392767087, class: 1943323491, grenade: 1735777505, super: 144602215, melee: 4244567218 };
const SUBCLASS_BY_ID = Object.fromEntries(Object.values(SUBCLASSES).flatMap(els => Object.entries(els).map(([element, s]) => [s.id, element])));

export const layout = hash => ARMOR[hash]?.[6] ?? [0, 1, 2, 3]; // [stat mod socket, mod sockets...]

/** Picks the Destiny account to use from GetMembershipsForCurrentUser. */
export function pickMembership(r) {
  const list = r.destinyMemberships ?? [];
  return list.find(m => m.membershipId === r.primaryMembershipId)
    ?? list.find(m => m.crossSaveOverride === 0 || m.crossSaveOverride === m.membershipType) ?? list[0] ?? null;
}

export function readProfile(r) {
  const comp = r.itemComponents ?? {};
  const characters = Object.values(r.characters?.data ?? {})
    .sort((a, b) => String(b.dateLastPlayed).localeCompare(String(a.dateLastPlayed)))
    .map(c => ({ id: c.characterId, cls: CLASSES[c.classType], light: c.light }));
  const raw = [];
  const add = (items, owner, equipped) => { for (const i of items ?? []) raw.push({ ...i, owner, equipped }); };
  add(r.profileInventory?.data?.items, 'vault', false);
  for (const [id, v] of Object.entries(r.characterInventories?.data ?? {})) add(v.items, id, false);
  for (const [id, v] of Object.entries(r.characterEquipment?.data ?? {})) add(v.items, id, true);

  const enabled = new Set(); // mods the account has unlocked
  const collect = sets => { for (const plugs of Object.values(sets ?? {})) for (const p of plugs) if (p.enabled && p.canInsert) enabled.add(p.plugItemHash); };
  collect(r.profilePlugSets?.data?.plugs);
  for (const c of Object.values(r.characterPlugSets?.data ?? {})) collect(c.plugs);

  const armor = [], subclasses = {}, carried = {};
  let older = 0, differs = 0;
  for (const i of raw) {
    const known = ARMOR[i.itemHash], id = i.itemInstanceId;
    if (i.bucketHash === SUBCLASS_BUCKET && SUBCLASS_BY_ID[i.itemHash]) {
      (subclasses[i.owner] ??= {})[SUBCLASS_BY_ID[i.itemHash]] = { id, hash: i.itemHash, equipped: i.equipped,
        plugs: (comp.sockets?.data?.[id]?.sockets ?? []).map(s => s.plugHash ?? 0) };
      continue;
    }
    const slot = known ? known[1] : BUCKET_SLOT[i.bucketHash];
    if (slot === undefined) continue;
    const postmaster = i.bucketHash === POSTMASTER;
    if (i.owner !== 'vault' && !postmaster)
      ((carried[i.owner] ??= {})[slot] ??= []).push({ id, hash: i.itemHash, equipped: i.equipped, known: !!known, exotic: !!known?.[3], cls: known ? CLASSES[known[2]] : null, name: known?.[0] ?? 'Older armor' });
    if (!known) { older++; continue; }
    const item = readArmor(i, known, comp, postmaster);
    if (!item) { older++; continue; }
    if (item.differs) differs++;
    armor.push(item);
  }
  return { characters, armor, subclasses, carried, enabled, older, differs };
}

function readArmor(i, [name, slot, cls, exotic, set, tune], comp, postmaster) {
  const id = i.itemInstanceId, inst = comp.instances?.data?.[id] ?? {}, sockets = comp.sockets?.data?.[id]?.sockets ?? [];
  const tuning = sockets[tune];
  // Tier 5 is what unlocks the tuning socket; exotics got it whatever tier they show.
  if (!tuning?.plugHash || tuning.isVisible === false || (!exotic && inst.gearTier !== 5)) return null;
  const plugs = sockets.map(s => s.plugHash ?? 0), statSocket = layout(i.itemHash)[0];
  const zero = Object.fromEntries(STATS.map(s => [s, 0])), rolled = { ...zero }, now = { ...zero };
  let level = 0;
  plugs.forEach((h, n) => {
    if (MASTERWORK[h]) level = MASTERWORK[h][0];
    for (const [s, v] of PLUG_STATS[h] ?? []) { now[s] += v; if (n !== statSocket) rolled[s] += v; }
  });
  if (!STATS.some(s => rolled[s] > 0)) return null;
  const { off, stats } = masterworked(rolled);

  const options = (comp.reusablePlugs?.data?.[id]?.plugs?.[tune] ?? []).map(p => TUNING_MODS[p.plugItemHash]?.[0]).filter(Boolean);
  const kinds = [...new Set(options)];
  const tuned = kinds.length > 1 ? 'any' : kinds[0] ?? TUNING_MODS[tuning.plugHash]?.[0] ?? null;

  // Add up what is on the piece now and compare it with what the game reports, as a check on the reading above.
  for (const s of off) now[s] += level + (tuning.plugHash === BALANCED_TUNING ? 1 : 0);
  if (TUNING_MODS[tuning.plugHash]) { now[TUNING_MODS[tuning.plugHash][0]] += 5; now[TUNING_MODS[tuning.plugHash][1]] -= 5; }
  const shown = comp.stats?.data?.[id]?.stats;
  const differs = !!shown && STATS.some(s => (shown[STAT_HASH[s]]?.value ?? 0) !== now[s]);

  const top = [...STATS].sort((a, b) => rolled[b] - rolled[a]);
  const archetype = ARCHETYPES.find(a => a.primary === top[0] && a.secondary === top[1])?.name ?? 'Mixed';
  return { id, hash: i.itemHash, name, slot, cls: CLASSES[cls], exotic: !!exotic, set, tuned, off, stats, level, differs,
    archetype, tertiary: top[2], owner: i.owner, equipped: i.equipped, postmaster, plugs, tune, energy: inst.energy?.energyCapacity ?? 11 };
}
