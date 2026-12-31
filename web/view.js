// Shows a calculated build.
import { STATS, STAT_CAP, SLOT_NAMES, fragmentStats } from './solver.js';
import { SETS } from './data.js';
import { ARMOR, ICONS } from './data-account.js';

const ICON_PATH = 'https://www.bungie.net/common/destiny2_content/icons/', CLASSES = ['titan', 'hunter', 'warlock'];
export const picture = icon => `<span class="pic">${icon ? `<img src="${ICON_PATH}${icon}" alt="" loading="lazy">` : ''}</span>`;
export const armorPicture = hash => picture(ICONS[hash]);
/** The game item behind a piece that is still to farm, when the set or exotic says which one it is. */
export const itemFor = (p, cls) => Object.keys(ARMOR).find(h => { const a = ARMOR[h];
  return a[1] === p.slot && CLASSES[a[2]] === cls && (p.name ? a[0] === p.name : p.set >= 0 && a[4] === p.set && !a[3]); });

export const NAME = { weapons: 'Weapons', health: 'Health', class: 'Class', grenade: 'Grenade', super: 'Super', melee: 'Melee' };
export const cap = s => s[0].toUpperCase() + s.slice(1);
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const signed = v => (v > 0 ? '+' : '−') + Math.abs(v);
export const effects = (f, cls) => Object.entries(fragmentStats(f, cls))
  .map(([s, v]) => `<span class="${v > 0 ? 'up' : 'down'}">${signed(v)} ${NAME[s]}</span>`).join(', ') || 'No stat change';
export const tuningText = t => t.type === 'balanced' ? 'Balanced Tuning' : `+${NAME[t.plus]} / −${NAME[t.minus]}`;

export function whereIs(item, characters, me) {
  const who = characters.find(c => c.id === item.owner);
  if (item.postmaster) return item.owner === me ? 'In the postmaster' : `In your ${cap(who?.cls ?? 'other')}'s postmaster`;
  if (item.owner === 'vault') return 'In the vault';
  return item.owner === me ? (item.equipped ? 'Wearing it' : 'Carrying it') : `On your other ${cap(who?.cls ?? 'character')}`;
}

const PIECE_MAX = 45; // 30 rolled, +10 mod, +5 tuning
/** What one piece gives for a stat: from the masterworked armor, and with tuning and stat mod. */
export function pieceStat(p, s) {
  const total = p.stats[s], t = p.tuning; // the solver already counted tuning and mod
  const tune = t.type === 'balanced' ? (p.off.includes(s) ? 1 : 0) : s === t.plus ? 5 : s === t.minus ? -5 : 0;
  return { base: total - tune - (p.mod === s ? 10 : 0), total };
}

/** What the fragments of a build add to a stat and what they take off it, apart, so they don't hide each other. */
export function fragmentShare(r, s, cls) {
  const all = [...r.locked, ...r.suggested].map(f => fragmentStats(f, cls)[s] ?? 0);
  return { gain: all.reduce((t, v) => t + Math.max(0, v), 0), lost: all.reduce((t, v) => t + Math.max(0, -v), 0) };
}

export function buildHtml(r, { state, view, boostOf, easy, required, signedIn, characters, me, openDetails }) {
  const missed = STATS.filter(s => r.missing[s] > 0), ideal = view === 'ideal';
  const title = !missed.length ? '<h1 class="ok">All targets reached</h1>' : `<h1 class="short">${plural(r.shortfall, 'point')} short of your targets</h1>`;
  const what = !missed.length ? (ideal ? (r.farm ? `You need to farm ${plural(r.farm, 'piece')}.` : 'You already own everything for this build.') : 'You can wear this right now.')
    : r.proven ? (ideal ? 'No Tier 5 set with these settings gets closer. Lower a target or change your fragments to close the gap.' : 'This is the closest your own armor gets with these settings.')
    : 'Best build found in the time available. A slightly better one may exist.';
  const sub = r.checking ? 'Best build so far. Checking whether a better one exists…' : what;
  const boosts = !state.countBoosts && STATS.some(s => boostOf(s) !== 0);

  const bars = STATS.map(s => {
    const total = r.totals[s], t = state.targets[s], pct = v => Math.max(0, Math.min(100, v / STAT_CAP * 100));
    // Fragments get their own part of the bar: added at the end, or taken off it.
    const { gain, lost } = fragmentShare(r, s, state.cls), from = pct(total - gain), to = pct(total);
    const temp = boosts ? Math.max(0, boostOf(s)) : 0;
    const note = r.missing[s] ? `<span class="note miss">${r.missing[s]} below ${t}</span>`
      : `<span class="note">${t ? `Target ${t}` : 'No target'}${total > STAT_CAP ? `, stops at ${STAT_CAP}` : temp ? `, ${Math.min(STAT_CAP, total + temp)} with bonuses` : ''}</span>`;
    const share = [gain && `+${gain}`, lost && `<span class="down">−${lost}</span>`].filter(Boolean).join(' and ');
    const fragNote = share ? `<span class="note">${share} from fragments</span>` : '';
    return `<div class="stat" title="${NAME[s]}: ${total}${gain ? `, +${gain} from fragments` : ''}${lost ? `, −${lost} from fragments` : ''}${t ? `, target ${t}` : ''}"><span>${NAME[s]}</span>
      <div class="track"><div class="bar" style="width:${from}%"></div>
      ${to > from ? `<div class="fromfrag" style="left:calc(${from}% + 2px);width:calc(${to - from}% - 2px)"></div>` : ''}
      ${lost ? `<div class="lost" style="left:calc(${to}% + 2px);width:calc(${pct(total + lost) - to}% - 2px)"></div>` : ''}
      ${temp && total < STAT_CAP ? `<div class="temp" style="left:calc(${pct(total)}% + 2px);width:${pct(Math.min(temp, STAT_CAP - total))}%"></div>` : ''}
      ${t ? `<div class="goal" style="left:${pct(t)}%"></div>` : ''}</div><b>${total}</b><span>${note}${fragNote}</span></div>`;
  }).join('');

  // Mods that could go anywhere else without dropping a stat below its target.
  const spare = Object.fromEntries(STATS.map(s => [s, s === state.extra || r.missing[s] ? 0 : Math.floor((r.totals[s] - state.targets[s]) / 10)]));
  const setName = n => n >= 0 ? SETS[n].name : '';
  const pieces = r.pieces.map(p => {
    const o = p.owned, hash = o ? o.hash : itemFor(p, state.cls);
    const name = hash ? ARMOR[hash][0] : p.exotic ? 'Any exotic' : p.frame.archetype;
    const info = [o ? o.archetype : hash || p.exotic ? p.frame.archetype : '', setName(o ? o.set : p.set)].filter(Boolean).join(' · ');
    const tuned = o ? (o.tuned === 'any' ? 'any (exotic)' : o.tuned ? NAME[o.tuned] : 'unknown') : p.exotic && p.tuning.type === 'swap' ? 'any (exotic)' : p.tuning.type === 'balanced' ? 'any' : NAME[p.tuning.plus];
    const stats = STATS.map(s => {
      const { base, total } = pieceStat(p, s), solid = Math.min(base, total);
      return `<li title="${NAME[s]}: ${base} from the armor${total !== base ? `, ${signed(total - base)} from tuning and stat mod` : ''}"><span>${NAME[s]}</span>
        <span class="mini"><i style="width:${solid / PIECE_MAX * 100}%"></i>${total > base ? `<i class="plus" style="width:${(total - base) / PIECE_MAX * 100}%"></i>` : ''}</span><b>${total}</b></li>`;
    }).join('');
    const where = !signedIn ? '' : o ? `<span class="have">${whereIs(o, characters, me)}</span>${o.level < 5 ? `<small>Masterwork ${o.level} of 5</small>` : ''}` : '<span>To farm</span>';
    return `<li class="piece">${armorPicture(hash)}
      <div><small>${SLOT_NAMES[p.slot]}</small><strong>${name}</strong>${p.exotic ? '<span class="tag">Exotic</span>' : ''}<small>${info}</small>${where}</div>
      <ul class="stats">${stats}</ul>
      <dl><dt>Stat mod</dt><dd>+10 ${NAME[p.mod]}${spare[p.mod]-- > 0 ? '<small>or any other stat</small>' : ''}</dd><dt>Tuning</dt><dd>${tuningText(p.tuning)}<small>Tuned stat: ${tuned}</small></dd></dl></li>`;
  }).join('');
  const raise = r.pieces.filter(p => p.owned && p.owned.level < 5).length;

  const used = [...r.locked.map(f => [f, 'your pick']), ...r.suggested.map(f => [f, 'suggested'])].map(([f, why]) => [f, required?.[f.id] ? 'required' : why]), open = r.slots - used.length;
  const rows = [['Armor, masterworked', 'armor'], ['Tuning', 'tuning'], ['Stat mods', 'mods'], ['Fragments', 'fragments'],
    ...(STATS.some(s => r.parts.boosts[s]) ? [['Temporary bonuses', 'boosts']] : [])]
    .map(([label, k]) => `<tr><td>${label}</td>${STATS.map(s => `<td class="n">${r.parts[k][s] || '–'}</td>`).join('')}</tr>`).join('');
  const alt = easy ? `<div class="alt"><p>${easy.shortfall === r.shortfall
      ? 'You can get just as close when new pieces only use Balanced Tuning, so their tuned stat doesn\'t matter.'
      : `If new pieces only use Balanced Tuning, their tuned stat doesn't matter and you end up ${plural(easy.shortfall, 'point')} short.`}</p>
      <button type="button" id="useEasy">Show that build</button></div>` : '';

  return `<div class="head"><div>${title}<p>${sub}</p></div><div class="btns"><button type="button" id="dim">Open in DIM</button><button type="button" id="copy">Copy build</button></div></div>
    <div class="fade">${bars}<div class="scale"><div><span>0</span><span>50</span><span>100</span><span>150</span><span>200</span></div></div>
    <div class="key"><span><i></i>Armor, tuning and mods</span>${STATS.some(s => fragmentShare(r, s, state.cls).gain) ? '<span><i class="f"></i>From fragments</span>' : ''}${STATS.some(s => fragmentShare(r, s, state.cls).lost) ? '<span><i class="l"></i>Lost to fragments</span>' : ''}<span><i class="g"></i>Target</span>${boosts ? '<span><i class="t"></i>Temporary bonus</span>' : ''}</div>${alt}
    <section class="result-block"><h2>Armor</h2>
      <p class="hint">Stats count with full masterwork.${raise ? ` ${plural(raise, 'piece')} you own still ${raise === 1 ? 'needs' : 'need'} that; you do it in the game.` : ''}${r.farm > 1 ? ' New pieces can swap slots with each other.' : ''}</p>
      <div class="key"><span><i></i>From the armor</span><span><i class="p"></i>From tuning and stat mod</span></div>
      <ul class="pieces">${pieces}</ul></section>
    <section class="result-block"><h2>Fragments</h2>
      ${used.length ? `<ul class="picks">${used.map(([f, why]) => `<li><span>${f.name} <small style="display:inline">${why}</small></span><span class="fx">${effects(f, state.cls)}</span></li>`).join('')}</ul>` : ''}
      ${open > 0 ? `<p class="hint" style="margin-top:8px">${plural(open, 'slot')} free for any fragment without a stat penalty.</p>` : ''}</section>
    <details ${openDetails ? 'open' : ''}><summary>Where the points come from</summary><div class="scroll"><table>
      <thead><tr><th></th>${STATS.map(s => `<th class="n">${NAME[s]}</th>`).join('')}</tr></thead>
      <tbody>${rows}<tr><td><strong>Total</strong></td>${STATS.map(s => `<td class="n">${r.totals[s]}</td>`).join('')}</tr></tbody></table></div></details></div>`;
}

export const buildText = (r, state) => [
  `${cap(state.cls)} ${cap(state.subclass)}`, STATS.map(s => `${NAME[s]} ${r.totals[s]}`).join(' | '), '',
  ...r.pieces.map(p => `${SLOT_NAMES[p.slot]}: ${p.owned ? p.owned.name : `${p.name ? p.name + ', ' : ''}${p.frame.archetype}${p.exotic ? ' (exotic)' : ''}, third stat ${NAME[p.frame.tertiary]}${p.set >= 0 ? `, ${SETS[p.set].name}` : ''}`}, ` +
    `${tuningText(p.tuning).replace('−', '-')}, mod +10 ${NAME[p.mod]}`),
  '', 'Fragments: ' + ([...r.locked, ...r.suggested].map(f => f.name).join(', ') || 'any without a stat penalty'),
].join('\n');
