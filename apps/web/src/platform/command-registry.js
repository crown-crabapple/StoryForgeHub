// A registry of commands for the command palette and shortcuts. Pure: no React, no DOM.

/**
 * @typedef {{ ok: false, reason: string }} Refusal
 * @typedef {{
 *   id: string, label: string, group: string, keywords?: string[], shortcut?: string, order?: number,
 *   isEnabled?: (ctx: any) => boolean | Refusal, run: (ctx: any) => void,
 * }} Command
 * @typedef {{ cmd: Command, enabled: boolean, reason?: string }} CommandEntry
 */

const ID_RE = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/;
const MAX_LABEL = 80;

/** @param {Command} cmd @param {any} ctx @returns {{ enabled: boolean, reason?: string }} */
function availability(cmd, ctx) {
  if (typeof cmd.isEnabled !== 'function') return { enabled: true };
  try {
    const r = cmd.isEnabled(ctx);
    if (r === false) return { enabled: false, reason: 'unavailable' };
    if (r && typeof r === 'object' && r.ok === false) return { enabled: false, reason: typeof r.reason === 'string' && r.reason ? r.reason : 'unavailable' };
    return { enabled: true };
  } catch {
    return { enabled: false, reason: 'unavailable' };
  }
}

const cmpText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function createCommandRegistry() {
  /** @type {Map<string, Command>} */
  const commands = new Map();

  /** @param {Command} cmd @returns {() => void} unregister */
  function register(cmd) {
    if (!cmd || typeof cmd !== 'object') throw new Error('command must be an object');
    if (typeof cmd.id !== 'string' || !ID_RE.test(cmd.id)) throw new Error(`invalid command id: ${String(cmd.id)}`);
    if (typeof cmd.label !== 'string' || cmd.label.trim() === '' || cmd.label.length > MAX_LABEL) throw new Error(`invalid command label for ${cmd.id}`);
    if (typeof cmd.run !== 'function') throw new Error(`command ${cmd.id} needs a run function`);
    if (commands.has(cmd.id)) throw new Error(`duplicate command id: ${cmd.id}`);
    commands.set(cmd.id, cmd);
    return () => {
      if (commands.get(cmd.id) === cmd) commands.delete(cmd.id);
    };
  }

  /** @param {string} id @returns {Command | null} */
  const get = (id) => commands.get(id) ?? null;

  /** @param {any} ctx @returns {CommandEntry[]} */
  function list(ctx) {
    const sorted = [...commands.values()].sort(
      (a, b) => cmpText(a.group ?? '', b.group ?? '') || (a.order ?? 0) - (b.order ?? 0) || cmpText(a.label, b.label),
    );
    return sorted.map((cmd) => {
      const a = availability(cmd, ctx);
      return a.enabled ? { cmd, enabled: true } : { cmd, enabled: false, reason: a.reason };
    });
  }

  /** Score one term against a command: higher is better, 0 = no match. */
  function termScore(cmd, term) {
    const label = cmd.label.toLowerCase();
    if (label.startsWith(term)) return 4;
    if (label.split(/\s+/).some((w) => w.startsWith(term))) return 3;
    if (label.includes(term)) return 2;
    if ((cmd.keywords ?? []).some((k) => typeof k === 'string' && k.toLowerCase().includes(term))) return 1;
    return 0;
  }

  /** @param {string} query @param {any} ctx @param {number} [limit] @returns {CommandEntry[]} */
  function search(query, ctx, limit = 50) {
    const all = list(ctx);
    const terms = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return all.slice(0, limit);
    const scored = [];
    all.forEach((entry, index) => {
      let total = 0;
      for (const t of terms) {
        const s = termScore(entry.cmd, t);
        if (s === 0) return;
        total += s;
      }
      scored.push({ entry, index, score: total });
    });
    scored.sort((a, b) => b.score - a.score || a.index - b.index);
    return scored.slice(0, limit).map((x) => x.entry);
  }

  /** @param {string} id @param {any} ctx @returns {{ ok: true } | Refusal} */
  function run(id, ctx) {
    const cmd = commands.get(id);
    if (!cmd) return { ok: false, reason: 'unknown command' };
    const a = availability(cmd, ctx);
    if (!a.enabled) return { ok: false, reason: a.reason ?? 'unavailable' };
    try {
      cmd.run(ctx);
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: e instanceof Error && e.message ? e.message : 'command failed' };
    }
  }

  return { register, get, list, search, run };
}
