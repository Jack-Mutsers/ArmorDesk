// A simulated Destiny account that answers like Bungie's API and refuses what the game would refuse.
import { ASPECTS, FRAGMENTS, SUBCLASSES, STAT_MODS, TUNING_MODS, BALANCED_TUNING, EMPTY, MODS } from '../web/data.js';
import { ARMOR, PLUG_STATS, PLUG_COST, MASTERWORK } from '../web/data-account.js';
import { FRAMES, STATS } from '../web/solver.js';
const BUCKET = [3448274439, 3551918588, 14239492, 20886954, 1585787867], CLS = ['titan', 'hunter', 'warlock'], VAULT = 138197802, POST = 215593132, SUB = 3284755031;
const HASH = { weapons: 2996146975, health: 392767087, class: 1943323491, grenade: 1735777505, super: 144602215, melee: 4244567218 };
const statPlug = {}; for (const [h, st] of Object.entries(PLUG_STATS)) if (st.length === 1) statPlug[st[0].join()] ??= +h;
const mw = l => +Object.keys(MASTERWORK).find(h => MASTERWORK[h][0] === l && MASTERWORK[h][1] === 11);
const modCat = MODS.map(m => new Set(m.flatMap(x => x.options.map(o => o[0])))), general = new Set([...Object.values(STAT_MODS), EMPTY.stat]);

export class FakeBungie {
  constructor(seed = 1, perClass = 45, classes = [1, 0, 2]) {
    this.s = seed; this.items = []; this.calls = []; this.offline = true; this.next = 6917529000000000000n;
    this.chars = classes.map((c, n) => ({ characterId: '230584300000000000' + n, classType: c, light: 550, dateLastPlayed: `2026-12-${30 - n}T10:00:00Z` }));
    const byKind = {}; for (const [h, a] of Object.entries(ARMOR)) (byKind[[a[2], a[1], a[3]]] ??= []).push(+h);
    for (const c of this.chars) {
      for (let slot = 0; slot < 5; slot++) {
        for (let n = 0; n < perClass / 5; n++) {
          const exotic = n % 5 === 4 && slot < 4 ? 1 : 0, pool = byKind[[c.classType, slot, exotic]];
          const where = n === 0 ? 'equipped' : n < 3 ? 'carried' : 'vault';
          this.addArmor(pool[this.rnd(pool.length)], c.characterId, where, n === 1 && slot === 0 ? 4 : 5);
        }
      }
      for (const [e, d] of Object.entries(SUBCLASSES[CLS[c.classType]])) {
        const plugs = Array(16).fill(0), as = ASPECTS[CLS[c.classType]][e], fr = FRAGMENTS[e];
        d.aspects.forEach((i, n) => plugs[i] = as[n].id);
        d.fragments.forEach((i, n) => plugs[i] = n < as[0].slots + as[1].slots ? fr[(this.rnd(3) + n * 3) % fr.length].id : d.emptyFragment);
        const seen = new Set(); d.fragments.forEach(i => { if (seen.has(plugs[i])) plugs[i] = d.emptyFragment; else seen.add(plugs[i]); });
        this.items.push({ id: String(this.next++), hash: d.id, sub: e, owner: c.characterId, equipped: e === 'void', plugs });
      }
    }
  }
  rnd(n) { return (this.s = (this.s * 48271) % 2147483647) % n; }
  addArmor(hash, owner, where, tier = 5, frame = FRAMES[this.rnd(48)], tuned = STATS[this.rnd(6)]) {
    const [, slot, , exotic, , tune, lay] = ARMOR[hash], [g, ...own] = lay ?? [0, 1, 2, 3], plugs = Array(tune + 4).fill(0);
    plugs[g] = this.rnd(2) ? STAT_MODS[STATS[this.rnd(6)]] : EMPTY.stat;
    let left = 11 - 3; for (const i of own) { const m = MODS[slot][this.rnd(MODS[slot].length)].options[0]; if (m[1] <= left && this.rnd(3)) { plugs[i] = m[0]; left -= m[1]; } else plugs[i] = EMPTY.mods[slot]; }
    const level = this.rnd(3) ? 5 : 1 + this.rnd(4); 
    const spots = [7, 8, 9, 12, 13].filter(i => i !== tune && !own.includes(i)).slice(0, 3);
    [[frame.primary, 30], [frame.secondary, 25], [frame.tertiary, 20]].forEach((p, k) => plugs[spots[k]] = statPlug[p.join()]);
    plugs[5] = mw(level); plugs[tune] = EMPTY.tuning;
    const it = { id: String(this.next++), hash, slot, exotic: !!exotic, owner: where === 'vault' ? 'vault' : owner, equipped: where === 'equipped', post: where === 'postmaster', plugs, tune, lay: [g, ...own], tier, tuned: exotic ? null : tuned };
    this.items.push(it); return it;
  }
  options(it) { return it.tier < 5 ? [] : [BALANCED_TUNING, EMPTY.tuning, ...Object.keys(TUNING_MODS).map(Number).filter(h => it.exotic || TUNING_MODS[h][0] === it.tuned)]; }
  stats(it) {
    const t = Object.fromEntries(STATS.map(s => [s, 0])), base = { ...t };
    it.plugs.forEach((h, n) => { if (n !== it.lay[0]) for (const [s, v] of PLUG_STATS[h] ?? []) base[s] += v; });
    const low = STATS.filter(s => base[s] === 0);
    for (const s of STATS) t[s] = base[s];
    for (const s of low) t[s] += MASTERWORK[it.plugs[5]][0] + (it.plugs[it.tune] === BALANCED_TUNING ? 1 : 0);
    for (const [s, v] of PLUG_STATS[it.plugs[it.lay[0]]] ?? []) t[s] += v;
    const m = TUNING_MODS[it.plugs[it.tune]]; if (m) { t[m[0]] += 5; t[m[1]] -= 5; }
    return t;
  }
  /** What the character screen would show, with every piece masterworked. */
  characterStats(cid) {
    const cls = CLS[this.chars.find(c => c.characterId === cid).classType], t = Object.fromEntries(STATS.map(s => [s, 0]));
    for (const it of this.items.filter(i => i.owner === cid && i.equipped && !i.sub)) { const old = it.plugs[5]; it.plugs[5] = mw(5); const s = this.stats(it); it.plugs[5] = old; for (const k of STATS) t[k] += s[k]; }
    const sub = this.items.find(i => i.owner === cid && i.equipped && i.sub), d = SUBCLASSES[cls][sub.sub];
    for (const i of d.fragments.slice(0, this.capacity(sub, cls))) { const f = FRAGMENTS[sub.sub].find(f => f.id === sub.plugs[i]); for (const [s, v] of Object.entries(f ? (f.byClass ? f.byClass[cls] : f.stats) : {})) t[s] += v; }
    return t;
  }
  capacity(sub, cls) { return SUBCLASSES[cls][sub.sub].aspects.reduce((t, i) => t + (ASPECTS[cls][sub.sub].find(a => a.id === sub.plugs[i])?.slots ?? 0), 0); }
  profile() {
    const inv = {}, eq = {}, vault = [], inst = {}, sockets = {}, stats = {}, reusable = {};
    for (const c of this.chars) { inv[c.characterId] = { items: [] }; eq[c.characterId] = { items: [] }; }
    for (const it of this.items) {
      const o = { itemHash: it.hash, itemInstanceId: it.id, bucketHash: it.sub ? SUB : it.post ? POST : it.owner === 'vault' ? VAULT : BUCKET[it.slot] };
      (it.owner === 'vault' ? vault : it.equipped ? eq[it.owner].items : inv[it.owner].items).push(o);
      sockets[it.id] = { sockets: it.plugs.map((h, n) => n === it.tune && it.tier < 5 ? { plugHash: h, isVisible: false, isEnabled: false } : h ? { plugHash: h, isVisible: true, isEnabled: true } : {}) };
      if (it.sub) continue;
      inst[it.id] = { gearTier: it.exotic ? 2 : it.tier, energy: { energyCapacity: 11 } };
      stats[it.id] = { stats: Object.fromEntries(Object.entries(this.stats(it)).map(([s, value]) => [HASH[s], { statHash: HASH[s], value }])) };
      reusable[it.id] = { plugs: { [it.tune]: this.options(it).map(h => ({ plugItemHash: h, canInsert: true, enabled: true })) } };
    }
    vault.push({ itemHash: 3853748946, quantity: 900, bucketHash: VAULT });
    return { characters: { data: Object.fromEntries(this.chars.map(c => [c.characterId, c])) }, profileInventory: { data: { items: vault } }, characterInventories: { data: inv }, characterEquipment: { data: eq },
      profilePlugSets: { data: { plugs: { 1: MODS.flat().flatMap(m => m.options.slice(0, 1).map(o => ({ plugItemHash: o[0], canInsert: true, enabled: true }))) } } }, characterPlugSets: { data: {} },
      itemComponents: { instances: { data: inst }, sockets: { data: sockets }, stats: { data: stats }, reusablePlugs: { data: reusable } } };
  }
  async call(path, body) {
    const ok = Response => ({ ErrorCode: 1, Message: 'Ok', ErrorStatus: 'Success', Response }), no = (ErrorCode, Message) => ({ ErrorCode, Message, ErrorStatus: Message });
    if (!body) return /Memberships/.test(path) ? ok({ primaryMembershipId: '4611686018400000001', destinyMemberships: [{ membershipType: 3, membershipId: '4611686018400000001', bungieGlobalDisplayName: 'Test Guardian', crossSaveOverride: 3 }] }) : ok(structuredClone(this.profile()));
    this.calls.push([path, body]);
    if (!this.offline) return no(1671, 'DestinyCannotPerformActionAtThisLocation');
    const act = path.split('/').filter(Boolean).pop(), find = id => this.items.find(i => i.id === id), cid = body.characterId, c = this.chars.find(c => c.characterId === cid);
    if (!c || body.membershipType !== 3) return no(1620, 'DestinyCharacterNotFound');
    const count = (o, s) => this.items.filter(i => i.owner === o && i.slot === s && !i.post && !i.sub).length;
    if (act === 'TransferItem' || act === 'PullFromPostmaster') {
      const it = find(body.itemId); if (!it || it.hash !== body.itemReferenceHash) return no(1623, 'DestinyItemNotFound');
      if (act === 'PullFromPostmaster') { if (!it.post || it.owner !== cid) return no(1623, 'DestinyItemNotFound'); if (count(cid, it.slot) >= 10) return no(1642, 'DestinyNoRoomInDestination'); it.post = false; return ok(0); }
      if (it.equipped || it.post) return no(1600, 'Equipped items cannot be moved');
      if (body.transferToVault) { if (it.owner !== cid) return no(1623, 'DestinyItemNotFound'); it.owner = 'vault'; return ok(0); }
      if (it.owner !== 'vault') return no(1623, 'DestinyItemNotFound'); if (count(cid, it.slot) >= 10) return no(1642, 'DestinyNoRoomInDestination');
      it.owner = cid; return ok(0);
    }
    if (act === 'EquipItems') return ok({ equipResults: body.itemIds.map(id => {
      const it = find(id), res = equipStatus => ({ itemInstanceId: id, equipStatus });
      if (!it || it.owner !== cid || it.post) return res(1623);
      if (!it.sub && ARMOR[it.hash][2] !== c.classType) return res(1640);
      const same = i => i.owner === cid && i.equipped && i !== it && (it.sub ? i.sub : !i.sub && i.slot === it.slot);
      if (it.exotic && this.items.some(i => i.owner === cid && i.equipped && i.exotic && i !== it && !same(i))) return res(1641);
      this.items.filter(same).forEach(i => i.equipped = false); it.equipped = true; return res(1);
    }) });
    if (act === 'InsertSocketPlugFree') {
      const it = find(body.itemId), { socketIndex: n, plugItemHash: h, socketArrayType } = body.plug;
      if (!it || (it.owner !== cid && it.owner !== 'vault')) return no(1623, 'DestinyItemNotFound');
      if (socketArrayType !== 0) return no(1677, 'DestinySocketNotFound'); if (it.plugs[n] === h) return no(1679, 'DestinySocketAlreadyHasPlug');
      if (it.sub) {
        const cls = CLS[c.classType], d = SUBCLASSES[cls][it.sub], empty = [d.emptyAspect, d.emptyFragment].includes(h);
        const list = d.aspects.includes(n) ? ASPECTS[cls][it.sub] : d.fragments.includes(n) ? FRAGMENTS[it.sub] : null;
        if (!list) return no(1677, 'DestinySocketNotFound'); if (!empty && !list.some(x => x.id === h)) return no(1676, 'DestinyFailedPlugInsertionRules');
        if (!empty && it.plugs.includes(h)) return no(1676, 'Already in another socket');
        if (!empty && d.fragments.includes(n) && d.fragments.indexOf(n) >= this.capacity(it, cls)) return no(1678, 'DestinySocketActionNotAllowed');
      } else if (n === it.tune) { if (!this.options(it).includes(h)) return no(1680, 'DestinyPlugItemNotAvailable'); }
      else {
        const own = it.lay.indexOf(n); if (own < 0) return no(1677, 'DestinySocketNotFound');
        if (own === 0 ? !general.has(h) : !modCat[it.slot].has(h) && h !== EMPTY.mods[it.slot]) return no(1680, 'DestinyPlugItemNotAvailable');
        const used = it.lay.reduce((t, i) => t + (PLUG_COST[i === n ? h : it.plugs[i]] ?? 0), 0); if (used > 11) return no(1676, 'Not enough energy');
      }
      it.plugs[n] = h; return ok({});
    }
    return no(1601, 'Unknown action ' + act);
  }
}
