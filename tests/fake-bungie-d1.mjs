// A simulated Destiny 1 account that answers like Bungie's API and refuses what the game would refuse.
import { ITEMS, GRIDS } from '../web/d1/data.js';
import { SPLIT, nodeBonus } from '../web/d1/rules.js';
const BUCKET = [3448274439, 3551918588, 14239492, 20886954, 1585787867, 434908299, 4023194814], ARMOR_VAULT = 3003523923, GENERAL_VAULT = 138197802;
const STAT_HASH = [144602215, 1735777505, 4244567218], NAME = ['STAT_INTELLECT', 'STAT_DISCIPLINE', 'STAT_STRENGTH'];
const FELWINTER = 2672107540; // ArmorDesk leaves this one out
const real = Object.entries(ITEMS).filter(([h, i]) => +h !== FELWINTER && Object.values(GRIDS[i[5]][0]).length >= 3);
const pools = {}; for (const [h, i] of real) (pools[[i[1], i[3]]] ??= []).push([+h, i]);

export class FakeD1 {
  /** profiles: what LinkedProfiles says, such as [2] for only PlayStation. */
  constructor(seed = 1, { classes = [1, 0, 2, 1], perSlot = 12, profiles = [2] } = {}) {
    Object.assign(this, { s: seed, items: [], calls: [], offline: true, next: 6917529000000000000n, profiles });
    this.chars = classes.map((c, n) => ({ characterId: '230584300900000000' + n, classType: c, level: 40, played: `2017-09-0${9 - n}T10:00:00Z` }));
    for (const c of this.chars) for (let slot = 0; slot < 7; slot++) for (let n = 0; n < perSlot; n++)
      this.add(slot, slot < 4 && n % 4 === 1 ? 1 : 0, c, n === 0 ? 'equipped' : n < 4 ? 'carried' : 'vault');
  }
  rnd(n) { return (this.s = (this.s * 48271) % 2147483647) % n; }
  add(slot, exotic, c, where, light = [400, 390, 335, 320, 300, 285][this.rnd(6)]) {
    const fits = pools[[slot, exotic]].filter(([, i]) => i[2] === c.classType || i[2] === 3), [hash, i] = fits[this.rnd(fits.length)];
    const pair = [[0, 1], [0, 2], [1, 2]][this.rnd(3)], grid = Object.entries(GRIDS[i[5]][0]), q = 0.7 + this.rnd(31) / 100, scale = light >= 335 ? 1 : light / 400 + 0.1;
    const nodes = pair.map(s => { const k = grid.find(([, v]) => v === s); return k && { at: k[0].split('.').map(Number), stat: s }; }).filter(Boolean);
    const roll = this.rnd(4), it = { id: String(this.next++), hash, slot, exotic: !!i[3], cls: i[2], light, nodes, active: roll < 2 && nodes[roll] ? nodes[roll].stat : null, ready: roll < 3,
      base: [0, 1, 2].map(s => pair.includes(s) ? Math.floor((SPLIT[slot] - this.rnd(5)) * q * scale) : 0), owner: where === 'vault' ? 'vault' : c.characterId, equipped: where === 'equipped' };
    this.items.push(it); return it;
  }
  stats(it) { return it.base.map((v, s) => v + (it.active === s ? nodeBonus(it.slot, it.light) : 0)); }
  characterStats(cid) { return this.items.filter(i => i.owner === cid && i.equipped).reduce((t, i) => this.stats(i).map((v, s) => v + t[s]), [0, 0, 0]); }
  json(it) {
    const v = this.stats(it), vault = it.owner === 'vault';
    return { itemHash: it.hash, itemInstanceId: it.id, isEquipped: it.equipped, primaryStat: { statHash: 3897883278, value: it.light }, equipRequiredLevel: 40, isEquipment: true,
      stats: STAT_HASH.map((statHash, s) => ({ statHash, value: v[s], maximumValue: 0 })).filter(s => s.value),
      nodes: it.nodes.map(n => ({ nodeHash: n.at[0], stepIndex: n.at[1], hidden: false, isActivated: it.active === n.stat, state: vault ? 0 : it.active === n.stat ? 10 : it.ready ? 9 : 7 })) };
  }
  async call(path, body) {
    const ok = Response => ({ ErrorCode: 1, Message: 'Ok', Response }), no = (ErrorCode, Message) => ({ ErrorCode, Message, Response: 0 });
    if (path.includes('GetMemberships')) return ok({ bungieNetUser: { membershipId: '1' }, destinyMemberships: [] });
    if (path.includes('LinkedProfiles')) return ok({ profiles: [{ membershipType: 3, membershipId: '30', displayName: 'Steam' }],
      profilesWithErrors: this.profiles.map(t => ({ errorCode: 1601, infoCard: { membershipType: t, membershipId: `${t}0`, displayName: `Old Guardian ${t}` } })) });
    const [, , , type] = path.split('/').filter(Boolean), last = path.split('/').filter(Boolean).pop();
    if (!body) {
      const c = path.match(/Character\/(\d+)/)?.[1], group = (list, bucket) => { const m = new Map(); for (const i of list) { const b = bucket(i); m.set(b, [...(m.get(b) ?? []), this.json(i)]); } return [...m].map(([bucketHash, items]) => ({ bucketHash, items })); };
      if (c) return ok({ data: { buckets: { Invisible: [], Item: [], Equippable: group(this.items.filter(i => i.owner === c), i => BUCKET[i.slot]) } } });
      if (last === 'Vault') return ok({ data: { buckets: group(this.items.filter(i => i.owner === 'vault'), i => i.slot < 5 ? ARMOR_VAULT : GENERAL_VAULT) } });
      if (+type === 1) return no(1670, 'DestinyLegacyPlatformInaccessible');
      return ok({ data: { dateLastPlayed: '2017-09-09T10:00:00Z', characters: this.chars.map(c => ({ characterLevel: c.level, characterBase: { characterId: c.characterId, classType: c.classType, powerLevel: 390, dateLastPlayed: c.played,
        stats: Object.fromEntries(this.characterStats(c.characterId).map((value, s) => [NAME[s], { value }])) } })) } });
    }
    this.calls.push([path, body]);
    if (!this.offline) return no(1671, 'DestinyCannotPerformActionAtThisLocation');
    const cid = body.characterId, c = this.chars.find(c => c.characterId === cid), find = id => this.items.find(i => i.id === id);
    if (!c || body.membershipType !== 2) return no(1620, 'DestinyCharacterNotFound');
    if (last === 'TransferItem') {
      const it = find(body.itemId); if (!it || it.hash !== body.itemReferenceHash) return no(1623, 'DestinyItemNotFound');
      if (it.equipped) return no(1656, 'DestinyCannotPerformActionOnEquippedItem');
      if (body.transferToVault) { if (it.owner !== cid) return no(1623, 'DestinyItemNotFound'); it.owner = 'vault'; return ok(0); }
      if (it.owner !== 'vault') return no(1623, 'DestinyItemNotFound');
      if (this.items.filter(i => i.owner === cid && i.slot === it.slot).length >= 10) return no(1642, 'DestinyNoRoomInDestination');
      it.owner = cid; return ok(0);
    }
    if (last !== 'EquipItems') return no(21, 'Unknown');
    return ok({ equipResults: body.itemIds.map(id => {
      const it = find(id); let equipStatus = 1;
      if (!it || it.owner !== cid) equipStatus = 1623;
      else if (it.cls !== 3 && it.cls !== c.classType) equipStatus = 1639;
      else if (it.exotic && this.items.some(i => i.owner === cid && i.equipped && i.exotic && i.slot !== it.slot)) equipStatus = 1641;
      else { for (const i of this.items) if (i.owner === cid && i.slot === it.slot) i.equipped = false; it.equipped = true; }
      return { itemInstanceId: id, equipStatus };
    }) });
  }
}
