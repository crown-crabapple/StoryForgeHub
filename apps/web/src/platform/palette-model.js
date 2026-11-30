// The pure logic of the command palette: the rows to show and the arrow-key movement. No React, no DOM.

/**
 * @typedef {{ optionId: string, id: string, label: string, group: string, enabled: boolean, reason?: string, shortcut?: string, detail?: string, href?: string }} PaletteRow
 */

export const LISTBOX_ID = 'cmdk-listbox';
export const INPUT_ID = 'cmdk-input';

/** @param {string} commandId */
export const optionIdFor = (commandId) => `cmdk-opt-${String(commandId).replace(/[^A-Za-z0-9_-]/g, '-')}`;

/**
 * The rows for a query, in display order: results grouped by `group` (groups in order of first appearance, so the best match's group is first).
 * @param {{ search: (q: string, ctx: any, limit?: number) => Array<{ cmd: any, enabled: boolean, reason?: string }> }} registry
 * Object rows (search hits, group "In this book") go after the command groups when the query matches commands, and first when it matches none.
 * @param {string} query @param {any} ctx @param {PaletteRow[]} [objects] @returns {PaletteRow[]}
 */
export function paletteRows(registry, query, ctx, objects = []) {
  const entries = registry.search(query, ctx);
  /** @type {Map<string, PaletteRow[]>} */
  const groups = new Map();
  const seen = new Set();
  for (const { cmd, enabled, reason } of entries) {
    const group = typeof cmd.group === 'string' && cmd.group !== '' ? cmd.group : 'Commands';
    let optionId = optionIdFor(cmd.id);
    while (seen.has(optionId)) optionId += '-x';
    seen.add(optionId);
    /** @type {PaletteRow} */
    const row = { optionId, id: cmd.id, label: cmd.label, group, enabled };
    if (!enabled) row.reason = reason ?? 'unavailable';
    if (typeof cmd.shortcut === 'string' && cmd.shortcut !== '') row.shortcut = cmd.shortcut;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(row);
  }
  const commandRows = [...groups.values()].flat();
  const extra = objects.filter((o) => !seen.has(o.optionId));
  return commandRows.length === 0 ? extra : [...commandRows, ...extra];
}

/** Split display-ordered rows into consecutive groups. @param {PaletteRow[]} rows @returns {Array<{ group: string, rows: PaletteRow[] }>} */
export function groupRows(rows) {
  /** @type {Array<{ group: string, rows: PaletteRow[] }>} */
  const out = [];
  for (const row of rows) {
    const last = out[out.length - 1];
    if (last && last.group === row.group) last.rows.push(row);
    else out.push({ group: row.group, rows: [row] });
  }
  return out;
}

/**
 * The next active index for ArrowDown, ArrowUp (both wrap), Home and End. Any other key leaves it. -1 when there are no rows.
 * @param {PaletteRow[]} rows @param {number} activeIndex @param {string} key
 */
export function moveActive(rows, activeIndex, key) {
  const n = rows.length;
  if (n === 0) return -1;
  const cur = Number.isInteger(activeIndex) && activeIndex >= 0 && activeIndex < n ? activeIndex : 0;
  if (key === 'ArrowDown') return (cur + 1) % n;
  if (key === 'ArrowUp') return (cur - 1 + n) % n;
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  return cur;
}
