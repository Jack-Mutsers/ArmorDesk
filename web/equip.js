// Works out every step to put a build on a character, and runs those steps through Bungie's API.
import { ASPECTS, FRAGMENTS, SUBCLASSES, MODS, STAT_MODS, TUNING_MODS, BALANCED_TUNING, EMPTY } from './data.js';
import { PLUG_COST } from './data-account.js';
import { SLOT_NAMES, fragmentStats } from './solver.js';
import { layout } from './account.js';

const ACTIONS = '/Destiny2/Actions/Items/', PER_SLOT = 10; // nine carried plus one equipped
const NAME = { weapons: 'Weapons', health: 'Health', class: 'Class', grenade: 'Grenade', super: 'Super', melee: 'Melee' };
const tuningHash = t => t.type === 'balanced' ? BALANCED_TUNING
  : +Object.keys(TUNING_MODS).find(h => TUNING_MODS[h][0] === t.plus && TUNING_MODS[h][1] === t.minus);
const MOD_NAME = Object.fromEntries(MODS.flat().flatMap(m => m.options.map(o => [o[0], m.name])));

/** The cheapest version of a mod the account has unlocked. */
export function modVersion(slot, name, enabled) {
  const options = MODS[slot].find(m => m.name === name)?.options ?? [];
  const open = options.filter(o => enabled?.has(o[0]));
  return { hash: (open.at(-1) ?? options[0])?.[0], cost: (open.at(-1) ?? options[0])?.[1] ?? 0, unlocked: !enabled?.size || open.length > 0 };
}

/**
 * account: from readProfile. build: {
 *   characterId, membershipType,
 *   pieces: [{item, mod: stat, tuning, mods: [mod name]}],   item = an entry of account.armor
 *   subclass: {cls, element, aspects: [id], fragments: [id]} | null }
 * Returns {steps, warnings}. No steps means the character already has the build.
 */
export function planEquip(account, build) {
  const steps = [], warnings = [], me = build.characterId, membershipType = build.membershipType;
  const act = (text, action, body, extra) => steps.push({ text, path: ACTIONS + action + '/', body: { ...body, characterId: extra?.on ?? me, membershipType }, wait: 100, ...extra }); // on = another character
  const plug = (text, itemId, socketIndex, plugItemHash) => act(text, 'InsertSocketPlugFree',
    { itemId, plug: { socketIndex, socketArrayType: 0, plugItemHash } }, { wait: 500, item: itemId });
  const carried = structuredClone(account.carried), bag = (c, slot) => ((carried[c] ??= {})[slot] ??= []);
  const wanted = new Set(build.pieces.map(p => p.item.id));

  // 1. Bring every piece to the character.
  for (const { item } of build.pieces) {
    const { id, hash, slot, name, owner } = item, move = { itemReferenceHash: hash, stackSize: 1, itemId: id };
    if (owner === me && !item.postmaster) continue;
    if (owner !== me && owner !== 'vault') {
      if (item.postmaster) act(`Collect ${name} from the postmaster`, 'PullFromPostmaster', move, { on: owner, item: id });
      else if (item.equipped) {
        const spare = bag(owner, slot).find(o => !o.equipped && o.known && !o.exotic && !wanted.has(o.id));
        if (!spare) { warnings.push(`${name} is worn by another character with nothing to swap it for. Take it off there first.`); wanted.delete(id); continue; }
        act(`Wear ${spare.name} on the other character instead of ${name}`, 'EquipItems', { itemIds: [spare.id] }, { on: owner, item: id });
        spare.equipped = true;
      }
      act(`Move ${name} to the vault`, 'TransferItem', { ...move, transferToVault: true }, { on: owner, item: id });
      carried[owner][slot] = bag(owner, slot).filter(o => o.id !== id);
    }
    if (bag(me, slot).length >= PER_SLOT) {
      const out = bag(me, slot).find(o => !o.equipped && !wanted.has(o.id));
      if (out) {
        act(`Make room: move ${out.name} to the vault`, 'TransferItem', { itemReferenceHash: out.hash, stackSize: 1, itemId: out.id, transferToVault: true }, { item: id });
        carried[me][slot] = bag(me, slot).filter(o => o !== out);
      }
    }
    if (owner === me) act(`Collect ${name} from the postmaster`, 'PullFromPostmaster', move, { item: id });
    else act(`Take ${name} from the vault`, 'TransferItem', { ...move, transferToVault: false }, { item: id });
    bag(me, slot).push({ id, hash, name, known: true, exotic: item.exotic });
  }
  const pieces = build.pieces.filter(p => wanted.has(p.item.id));

  // 2. Wear it. The exotic goes last, once the slot of the old exotic has been filled.
  const toWear = pieces.filter(p => !(p.item.owner === me && p.item.equipped)).map(p => p.item);
  const wear = list => list.length && act(`Equip ${list.map(i => i.name).join(', ')}`, 'EquipItems', { itemIds: list.map(i => i.id) }, { items: list.map(i => i.id) });
  wear(toWear.filter(i => !i.exotic)); wear(toWear.filter(i => i.exotic));
  if (toWear.some(i => i.exotic)) {
    const old = Object.entries(carried[me] ?? {}).flatMap(([slot, l]) => l.filter(o => o.equipped && o.exotic).map(o => [+slot, o]))
      .find(([slot]) => !pieces.some(p => p.item.slot === slot));
    if (old) warnings.push(`You're wearing ${old[1].name} in a slot this build leaves open. Swap it for a legendary first, or the new exotic can't be equipped.`);
  }

  // 3. Subclass: aspects first, because they decide how many fragment slots are open.
  if (build.subclass) planSubclass(account, build.subclass, me, { act, plug, warnings });

  // 4. Mods.
  for (const p of pieces) planMods(account, p, { plug, warnings });
  return { steps, warnings };
}

function planSubclass(account, { cls, element, aspects, fragments }, me, { act, plug, warnings }) {
  const def = SUBCLASSES[cls][element], own = account.subclasses[me]?.[element];
  if (!own) { warnings.push(`${def.name} isn't unlocked on this character, so the subclass stays as it is.`); return; }
  if (!own.equipped) act(`Equip ${def.name}`, 'EquipItems', { itemIds: [own.id] }, { items: [own.id] });
  const label = Object.fromEntries([...ASPECTS[cls][element], ...FRAGMENTS[element]].map(x => [x.id, x.name]));
  const now = [...own.plugs];
  const put = (index, id, empty) => { plug(id === empty ? `Remove ${label[now[index]] ?? 'a fragment'}` : `Add ${label[id]}`, own.id, index, id); now[index] = id; };

  const missingAspects = aspects.filter(a => !def.aspects.some(i => now[i] === a));
  for (const i of def.aspects) if (missingAspects.length && !aspects.includes(now[i])) put(i, missingAspects.shift(), def.emptyAspect);
  const capacity = def.aspects.reduce((t, i) => t + (ASPECTS[cls][element].find(a => a.id === now[i])?.slots ?? 0), 0);
  const open = def.fragments.slice(0, capacity), closed = def.fragments.slice(capacity);
  if (fragments.length > open.length)
    warnings.push(`Only ${open.length} fragment slots are open with these aspects, so ${fragments.slice(open.length).map(f => label[f]).join(', ')} won't fit.`);

  const want = fragments.slice(0, open.length), missing = want.filter(f => !open.some(i => now[i] === f));
  const lowers = id => Object.values(fragmentStats(FRAGMENTS[element].find(f => f.id === id) ?? { stats: {} }, cls)).some(v => v < 0);
  for (const i of closed) if (missing.includes(now[i])) put(i, def.emptyFragment, def.emptyFragment);
  // Fill empty slots first, then replace fragments that lower a stat, then the others.
  const rank = i => !label[now[i]] ? 0 : lowers(now[i]) ? 1 : 2;
  const spots = open.filter(i => !want.includes(now[i])).sort((a, b) => rank(a) - rank(b) || a - b);
  for (const f of missing) put(spots.shift(), f, def.emptyFragment);
  for (const i of spots) if (label[now[i]] && lowers(now[i])) put(i, def.emptyFragment, def.emptyFragment);
}

function planMods(account, { item, mod, tuning, mods = [] }, { plug, warnings }) {
  const [statSocket, ...own] = layout(item.hash), now = item.plugs, slot = item.slot, on = ` on ${item.name}`;
  const target = new Map([[statSocket, STAT_MODS[mod]]]), names = new Map([[STAT_MODS[mod], `+10 ${NAME[mod]}`]]);
  const picks = mods.filter(Boolean).map(name => ({ name, ...modVersion(slot, name, account.enabled) }));
  for (const p of picks.filter(p => !p.unlocked)) warnings.push(`${p.name} doesn't look unlocked on your account.`);

  const free = new Set(own), todo = [];
  for (const p of picks) {
    const at = [...free].find(i => MOD_NAME[now[i]] === p.name);
    if (at !== undefined) { free.delete(at); target.set(at, now[at]); } else todo.push(p);
  }
  const isEmpty = i => !PLUG_COST[now[i]] && !MOD_NAME[now[i]];
  for (const p of todo) {
    const at = [...free].find(isEmpty) ?? [...free].at(-1);
    if (at === undefined) { warnings.push(`There is no room for ${p.name}${on}.`); continue; }
    free.delete(at); target.set(at, p.hash); names.set(p.hash, p.name);
  }
  // Mods you didn't choose stay, unless they no longer fit in the energy of the piece.
  const cost = h => PLUG_COST[h] ?? 0, total = () => [...target.values()].reduce((t, h) => t + cost(h), 0);
  for (const i of free) target.set(i, now[i]);
  for (const i of [...free].reverse()) if (total() > item.energy && cost(target.get(i))) target.set(i, EMPTY.mods[slot]);
  if (total() > item.energy) warnings.push(`The mods for ${item.name} need ${total()} energy and it has ${item.energy}. Masterwork it or choose cheaper mods.`);

  // Cheaper changes first, so the piece never goes over its energy halfway.
  [...target].filter(([i, h]) => now[i] !== h).sort((a, b) => (cost(a[1]) - cost(now[a[0]])) - (cost(b[1]) - cost(now[b[0]])))
    .forEach(([i, h]) => plug(h === EMPTY.mods[slot] ? `Remove ${MOD_NAME[now[i]] ?? 'a mod'}${on}` : `Add ${names.get(h)}${on}`, item.id, i, h));
  const t = tuningHash(tuning);
  if (now[item.tune] !== t) plug((tuning.type === 'balanced' ? 'Set Balanced Tuning' : `Tune +${NAME[tuning.plus]} / −${NAME[tuning.minus]}`) + on, item.id, item.tune, t);
}

const STOP = { 5: 'Destiny is down for maintenance.', 99: 'Sign in again to continue.',
  1671: 'The game doesn\'t allow this here. Go to orbit or a social space such as the Tower, or close the game, and try again.',
  1634: 'The game doesn\'t allow this here. Go to orbit or the Tower, or close the game, and try again.',
  1640: 'The game locked your equipment during your last activity. Log in to that character once and try again.' };
const THROTTLED = new Set([31, 35, 36, 37, 51, 54, 56, 57, 1672]);

/** Runs the steps in order. call(path, body) -> Bungie response. Returns {done, failed: [{step, message}], stopped}. */
export async function runSteps(steps, call, onStep = () => {}, sleep = ms => new Promise(r => setTimeout(r, ms))) {
  const failed = [], lost = new Set(); let done = 0;
  for (const [n, step] of steps.entries()) {
    if (step.items) { // leave out pieces that could not be moved
      const ids = step.body.itemIds.filter(i => !lost.has(i)); if (!ids.length) continue;
      step.body.itemIds = ids;
    } else if (lost.has(step.item)) continue;
    onStep(n, 'busy');
    let r;
    for (let attempt = 0; attempt < 4; attempt++) {
      try { r = await call(step.path, step.body); } catch (e) { r = { ErrorCode: 0, Message: e.message }; }
      if (!THROTTLED.has(r.ErrorCode)) break;
      await sleep(Math.max(1, r.ThrottleSeconds || 0) * 1000);
    }
    const refused = (r.Response?.equipResults ?? []).filter(e => e.equipStatus !== 1);
    if ((r.ErrorCode === 1 && !refused.length) || r.ErrorCode === 1679) { done++; onStep(n, 'done'); }
    else {
      const message = STOP[r.ErrorCode] ?? (refused.some(e => e.equipStatus === 1671) ? STOP[1671] : null)
        ?? (refused.length ? 'The game refused to equip this.' : r.Message || 'Bungie gave no reason.');
      failed.push({ step, message }); onStep(n, 'failed', message);
      if (STOP[r.ErrorCode] || refused.some(e => e.equipStatus === 1671)) return { done, failed, stopped: message };
      if (step.item && !step.body.plug) lost.add(step.item);
      for (const e of refused) lost.add(e.itemInstanceId);
    }
    if (n < steps.length - 1) await sleep(step.wait);
  }
  return { done, failed, stopped: null };
}
