// A registry of panel contributions for the explorer and inspector regions. Pure: no React, no DOM.

/**
 * @typedef {{
 *   id: string, region: 'explorer' | 'inspector', title: string, priority?: number,
 *   when?: (selection: any, ctx: any) => boolean, render: (ctx: any) => any,
 * }} Contribution
 */

const REGIONS = ['explorer', 'inspector'];

/** @param {{ onError?: (id: string, error: unknown) => void }} [options] */
export function createPanelRegistry({ onError } = {}) {
  /** @type {Map<string, Contribution>} */
  const items = new Map();

  /** @param {Contribution} c @returns {() => void} unregister */
  function register(c) {
    if (!c || typeof c !== 'object') throw new Error('contribution must be an object');
    if (typeof c.id !== 'string' || c.id === '') throw new Error('contribution needs an id');
    if (!REGIONS.includes(c.region)) throw new Error(`unknown region: ${String(c.region)}`);
    if (typeof c.render !== 'function') throw new Error(`contribution ${c.id} needs a render function`);
    if (items.has(c.id)) throw new Error(`duplicate contribution id: ${c.id}`);
    items.set(c.id, c);
    return () => {
      if (items.get(c.id) === c) items.delete(c.id);
    };
  }

  /** @param {string} region @param {any} selection @param {any} ctx @returns {Contribution[]} */
  function contributionsFor(region, selection, ctx) {
    const out = [];
    for (const c of items.values()) {
      if (c.region !== region) continue;
      if (typeof c.when === 'function') {
        try {
          if (!c.when(selection, ctx)) continue;
        } catch (e) {
          if (typeof onError === 'function') onError(c.id, e);
          continue;
        }
      }
      out.push(c);
    }
    return out.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  return { register, contributionsFor };
}
