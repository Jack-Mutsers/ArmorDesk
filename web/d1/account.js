// Turns Bungie's Destiny 1 answers into the armor and characters ArmorDesk works with.
import { ITEMS, GRIDS } from './data.js';
import { MIN_LIGHT, nodeBonus } from './rules.js';

export const CLASSES = ['titan', 'hunter', 'warlock'], PLATFORM = { 1: 'Xbox', 2: 'PlayStation' };
const STAT_HASH = [144602215, 1735777505, 4244567218], DEFENSE = 3897883278, POSTMASTER = 215593132;
const FELWINTER = 2672107540; // Memory of Felwinter takes your super away, so its high stats aren't worth it
const ROOT = '/D1/Platform/Destiny/';

/** The PlayStation and Xbox profiles that may have a Destiny 1 account, from LinkedProfiles. Also those only used through cross save. */
export function legacyProfiles(r) {
  const all = [...(r.profiles ?? []), ...(r.profilesWithErrors ?? []).map(p => p.infoCard)], seen = new Set();
  return all.filter(p => p && PLATFORM[p.membershipType] && !seen.has(p.membershipId) && seen.add(p.membershipId))
    .map(p => ({ type: p.membershipType, id: p.membershipId, name: p.displayName ?? '' }));
}

/** Looks up everything. get(path) -> Bungie's Response. platform: the membership type to prefer when there are several. */
export async function fetchAccount(get, platform) {
  const user = await get('/User/GetMembershipsForCurrentUser/'), bungieId = user.bungieNetUser?.membershipId;
  if (!bungieId) throw new Error('Bungie didn\'t say which account this is.');
  const found = (await Promise.all(legacyProfiles(await get(`/Destiny2/254/Profile/${bungieId}/LinkedProfiles/?getAllMemberships=true`)).map(async p => {
    try { return { ...p, data: (await get(`${ROOT}${p.type}/Account/${p.id}/`)).data }; }
    catch (e) { if (NO_ACCOUNT.has(e.code)) return null; throw e; }
  }))).filter(p => p?.data?.characters?.length);
  if (!found.length) throw new Error('No Destiny 1 account is linked to this Bungie account. Destiny 1 was only on PlayStation and Xbox: link that account on bungie.net if you have one.');
  found.sort((a, b) => String(b.data.dateLastPlayed).localeCompare(String(a.data.dateLastPlayed)));
  const pick = found.find(p => p.type === platform) ?? found[0], at = `${ROOT}${pick.type}/`;
  const ids = pick.data.characters.map(c => c.characterBase.characterId);
  const [vault, ...bags] = await Promise.all([get(`${at}MyAccount/Vault/`), ...ids.map(id => get(`${at}Account/${pick.id}/Character/${id}/Inventory/`))]);
  return { type: pick.type, name: pick.name, platforms: found.map(p => p.type), ...readAccount(pick.data, vault.data, Object.fromEntries(ids.map((id, n) => [id, bags[n].data]))) };
}
const NO_ACCOUNT = new Set([1601, 1670]); // no Destiny 1 account, or only on a console Bungie can't reach any more

export function readAccount(data, vault, bags) {
  const characters = data.characters.map(c => ({ id: c.characterBase.characterId, cls: CLASSES[c.characterBase.classType], light: c.characterBase.powerLevel,
    level: c.characterLevel, played: c.characterBase.dateLastPlayed, stats: ['INTELLECT', 'DISCIPLINE', 'STRENGTH'].map(s => c.characterBase.stats?.['STAT_' + s]?.value ?? 0) }))
    .sort((a, b) => String(b.played).localeCompare(String(a.played)));
  const armor = [], carried = {}; let older = 0;
  const add = (items, owner, bucket) => {
    for (const i of items ?? []) {
      if (i.primaryStat?.statHash !== DEFENSE && !ITEMS[i.itemHash]) continue;
      const known = ITEMS[i.itemHash]; if (!known || bucket === POSTMASTER) continue;
      const [name, slot, cls, exotic] = known;
      if (owner !== 'vault') ((carried[owner] ??= {})[slot] ??= []).push({ id: i.itemInstanceId, hash: i.itemHash, name, exotic: !!exotic, equipped: !!i.isEquipped });
      const item = readArmor(i, known, owner); if (item) armor.push(item); else older++;
    }
  };
  for (const b of vault?.buckets ?? []) add(b.items, 'vault');
  for (const [id, bag] of Object.entries(bags)) for (const kind of Object.values(bag?.buckets ?? {})) for (const b of kind) add(b.items, id, b.bucketHash);
  return { characters, armor, carried, older };
}

function readArmor(i, [name, slot, cls, exotic, , grid], owner) {
  const light = i.primaryStat?.value ?? 0; if (light < MIN_LIGHT || i.itemHash === FELWINTER) return null;
  const now = STAT_HASH.map(h => i.stats?.find(s => s.statHash === h)?.value ?? 0); if (!now.some(Boolean)) return null;
  const [stats, infuse] = GRIDS[grid], bonus = nodeBonus(slot, light), ready = {}; let active = null;
  for (const n of i.nodes ?? []) {
    const s = stats[`${n.nodeHash}.${n.stepIndex}`]; if (s === undefined || n.hidden) continue;
    if (n.isActivated) active = s;
    // In the vault Bungie always says 0, so there it is unknown whether a node is unlocked.
    ready[s] = n.isActivated || n.state === 9 || n.state === 10 ? true : n.state === 0 ? null : false;
  }
  // What the game shows includes the active node.
  const base = now.map((v, s) => s === active ? Math.max(0, v - bonus) : v);
  return { id: i.itemInstanceId, hash: i.itemHash, name, slot, cls: CLASSES[cls] ?? null, exotic: !!exotic, light, base, bonus, active,
    nodes: Object.keys(ready).map(Number), ready, infuse: !!infuse, level: i.equipRequiredLevel ?? 0, owner, equipped: !!i.isEquipped };
}
