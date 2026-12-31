// Turns a build into a Destiny Item Manager loadout link. DIM opens it as an unsaved loadout, to save or share there.
import { STATS, SLOT_NAMES } from './solver.js';
import { SETS, SUBCLASSES, STAT_MODS, TUNING_MODS, BALANCED_TUNING } from './data.js';
import { CLASSES, STAT_HASH } from './account.js';
import { modVersion } from './equip.js';
import { NAME, cap, itemFor, tuningText } from './view.js';

export const DIM_LOADOUTS = 'https://app.destinyitemmanager.com/loadouts?loadout=';
const MAX_LINK = 2000; // Windows refuses to open much longer links

const tuningHash = t => t.type === 'balanced' ? BALANCED_TUNING
  : +Object.keys(TUNING_MODS).find(h => TUNING_MODS[h][0] === t.plus && TUNING_MODS[h][1] === t.minus);

/** r = a solved build, state = the choices on the left, sets = [{set, count}], enabled = unlocked mods or undefined */
export function dimLoadout(r, state, sets, enabled) {
  const sub = SUBCLASSES[state.cls][state.subclass], plugs = {};
  (r.aspects ?? state.aspects).forEach((id, n) => { plugs[sub.aspects[n]] = id; });
  [...r.locked, ...r.suggested].forEach((f, n) => { if (n < sub.fragments.length) plugs[sub.fragments[n]] = f.id; });

  const equipped = [{ hash: sub.id, ...(Object.keys(plugs).length ? { socketOverrides: plugs } : {}) }], farm = [];
  for (const p of r.pieces) {
    if (p.owned) { equipped.push({ id: p.owned.id, hash: p.owned.hash }); continue; }
    const hash = itemFor(p, state.cls); if (hash) equipped.push({ hash: +hash }); // DIM shows it as missing
    farm.push(`${SLOT_NAMES[p.slot]}: ${p.frame.archetype}${p.exotic ? ' (exotic)' : ''}, third stat ${NAME[p.frame.tertiary]}, ${tuningText(p.tuning).replace('−', '-')}`);
  }
  const mods = [
    ...r.pieces.map(p => STAT_MODS[p.mod]),
    ...state.mods.flatMap((list, slot) => list.filter(Boolean).map(m => modVersion(slot, m, enabled).hash)),
    // DIM hands these out in slot order, so only for pieces that are there; the rest would push them to the wrong piece.
    ...r.pieces.filter(p => p.owned).map(p => tuningHash(p.tuning)),
  ];
  const goals = STATS.filter(s => state.targets[s] > 0).sort((a, b) => state.must[b] - state.must[a] || state.targets[b] - state.targets[a]);
  const exotic = r.pieces.find(p => p.exotic), exoticHash = exotic && (exotic.owned?.hash ?? itemFor(exotic, state.cls));
  return {
    id: 'armordesk', name: `ArmorDesk ${cap(state.subclass)} ${goals.slice(0, 2).map(s => NAME[s]).join(' ')}`.trim(), classType: CLASSES.indexOf(state.cls),
    ...(farm.length ? { notes: ['To farm:', ...farm].join('\n') } : {}),
    equipped, unequipped: [],
    parameters: {
      mods, assumeArmorMasterwork: 3,
      statConstraints: goals.map(s => ({ statHash: STAT_HASH[s], minStat: state.targets[s] })),
      ...(sets.length ? { setBonuses: Object.fromEntries(sets.map(s => [SETS[s.set].id, s.count])) } : {}),
      ...(exoticHash ? { exoticArmorHash: +exoticHash } : {}),
    },
  };
}
export function dimLink(...build) {
  const l = dimLoadout(...build), link = () => DIM_LOADOUTS + encodeURIComponent(JSON.stringify(l)).replace(/%3A/g, ':').replace(/%2C/g, ',').replace(/%20/g, '+');
  if (link().length > MAX_LINK) delete l.notes;
  return link();
}
