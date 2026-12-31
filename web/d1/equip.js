// Works out the steps to put a Destiny 1 set on a character. Bungie offers no way to switch a stat node, so that stays with the player.
import { STATS } from './rules.js';
const ACTIONS = '/D1/Platform/Destiny/', PER_SLOT = 10; // nine carried plus one equipped

/** pieces: [{item, node}]. Returns {steps, warnings, nodes}; steps are for runSteps() in equip.js. */
export function planEquip(account, { characterId: me, pieces }) {
  const steps = [], warnings = [], wanted = new Set(pieces.map(p => p.item.id)), carried = structuredClone(account.carried);
  const bag = (c, slot) => ((carried[c] ??= {})[slot] ??= []);
  const act = (text, action, body, { on = me, ...extra } = {}) => steps.push({ text, path: `${ACTIONS}${action}/`, body: { ...body, characterId: on, membershipType: account.type }, wait: 1000, ...extra });
  const move = (i, toVault) => ({ itemReferenceHash: i.hash, itemId: i.id, stackSize: 1, transferToVault: toVault });
  for (const { item } of pieces) {
    const { id, slot, name, owner } = item; if (owner === me) continue;
    if (owner !== 'vault') {
      if (item.equipped) {
        const spare = bag(owner, slot).find(o => !o.equipped && !o.exotic && !wanted.has(o.id));
        if (!spare) { warnings.push(`${name} is worn by another character with nothing to swap it for. Take it off there first.`); wanted.delete(id); continue; }
        act(`Wear ${spare.name} on the other character instead of ${name}`, 'EquipItems', { itemIds: [spare.id] }, { on: owner, item: id });
        spare.equipped = true;
      }
      act(`Move ${name} to the vault`, 'TransferItem', move(item, true), { on: owner, item: id });
      carried[owner][slot] = bag(owner, slot).filter(o => o.id !== id);
    }
    if (bag(me, slot).length >= PER_SLOT) {
      const out = bag(me, slot).find(o => !o.equipped && !wanted.has(o.id));
      if (out) { act(`Make room: move ${out.name} to the vault`, 'TransferItem', move(out, true), { item: id }); carried[me][slot] = bag(me, slot).filter(o => o !== out); }
    }
    act(`Take ${name} from the vault`, 'TransferItem', move(item, false), { item: id });
    bag(me, slot).push({ id, hash: item.hash, name, exotic: item.exotic });
  }
  const left = pieces.filter(p => wanted.has(p.item.id)), toWear = left.map(p => p.item).filter(i => !(i.owner === me && i.equipped));
  // The exotic goes last, once the slot of the old exotic has been filled.
  for (const list of [toWear.filter(i => !i.exotic), toWear.filter(i => i.exotic)])
    if (list.length) act(`Equip ${list.map(i => i.name).join(', ')}`, 'EquipItems', { itemIds: list.map(i => i.id) }, { items: list.map(i => i.id) });
  if (toWear.some(i => i.exotic)) {
    const old = Object.entries(carried[me] ?? {}).flatMap(([slot, l]) => l.filter(o => o.equipped && o.exotic).map(o => [+slot, o])).find(([slot]) => !left.some(p => p.item.slot === slot));
    if (old) warnings.push(`You're wearing ${old[1].name} in a slot this set leaves open. Swap it for a legendary first, or the new exotic can't be equipped.`);
  }
  const nodes = left.filter(p => p.node !== null && p.item.active !== p.node).map(p => `${p.item.name}: ${STATS[p.node]}`);
  return { steps, warnings, nodes };
}
