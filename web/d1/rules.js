// Destiny 1's armor rules, after Destiny Item Manager's Destiny 1 code (MIT).
export const STATS = ['Intellect', 'Discipline', 'Strength'], ABILITY = ['Super', 'Grenade', 'Melee'];
export const SLOTS = ['Helmet', 'Gauntlets', 'Chest', 'Legs', 'Class item', 'Artifact', 'Ghost'];
export const TIER = 60, STAT_CAP = 300, MIN_LIGHT = 280; // below 280 is armor from the first year
/** The most a perfect roll gives in each of its two stats, without the stat node. */
export const SPLIT = [46, 41, 61, 56, 25, 38, 25];
export const tier = v => Math.floor(Math.min(STAT_CAP, v) / TIER);
export const tiers = v => v.map(tier);

/** Seconds, at tier 0 to 5. The super and melee depend on the subclass. */
export const COOLDOWN = [
  [[300, 286, 271, 255, 238, 220], [330, 314, 297, 279, 260, 240]],
  [[60, 55, 49, 42, 34, 25]],
  [[60, 55, 49, 42, 34, 25], [70, 64, 57, 49, 40, 29]],
];

const BONUS = [ // per slot: [below this light, points from the active stat node]
  [[292, 15], [307, 16], [319, 17], [332, 18], [Infinity, 19]], [[287, 13], [305, 14], [319, 15], [333, 16], [Infinity, 17]],
  [[287, 20], [300, 21], [310, 22], [319, 23], [328, 24], [Infinity, 25]], [[284, 18], [298, 19], [309, 20], [319, 21], [329, 22], [Infinity, 23]],
  [[295, 8], [319, 9], [Infinity, 10]],
  [[287, 34], [295, 35], [302, 36], [308, 37], [314, 38], [319, 39], [325, 40], [330, 41], [336, 42], [Infinity, 43]],
  [[295, 8], [319, 9], [Infinity, 10]],
];
export const nodeBonus = (slot, light) => BONUS[slot].find(([below]) => light < below)[1];

const FULL = 335, fit = l => l > 300 ? 0.2546 * l - 23.825 : 0.1801 * l - 1.4612; // stats stop growing at 335 light
const grown = (v, light) => light >= FULL ? v : Math.floor(v * fit(FULL) / fit(light));
/** A piece as it is, or as it will be after infusing it. */
export const rolled = (item, infused) => infused && item.infuse && item.light < FULL
  ? { base: item.base.map(v => grown(v, item.light)), bonus: nodeBonus(item.slot, 400) } : { base: item.base, bonus: item.bonus };
/** How close the roll is to perfect, in percent, at full light. */
export const quality = item => Math.min(100, Math.round(item.base.reduce((t, v) => t + grown(v, item.light), 0) / (2 * SPLIT[item.slot]) * 100));
