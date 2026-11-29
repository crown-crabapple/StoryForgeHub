// The built-in commands of the command palette. Pure: no React, no DOM. `coreCommands(env)` returns command objects for the
// command registry (it does not register them); they close over `env`, which the caller rebuilds when the state changes.
import { settingsHref } from '../routes.js';
import { modeHref, viewHref, visibleModes, visibleViews } from './mode-registry.js';
import { closeTab, setDensity, setExplorerShown, setShell } from './workspace-state.js';

/**
 * @typedef {{
 *   navigate: (to: string, opts?: { replace?: boolean }) => void,
 *   bookId: string | null,
 *   moduleOn: (id: string) => boolean,
 *   focus: { active: boolean, toggle: () => void },
 *   workspace: import('./workspace-state.js').Workspace,
 *   update: (updater: (s: import('./workspace-state.js').Workspace) => import('./workspace-state.js').Workspace) => void,
 *   showCheatSheet: () => void,
 *   currentUrl: string,
 * }} CoreEnv
 */

const NEEDS_BOOK = { ok: false, reason: 'Open a book first' };
const ALREADY_ON = { ok: false, reason: 'Already on' };

/** @param {CoreEnv} env @returns {import('./command-registry.js').Command[]} */
export function coreCommands(env) {
  const { navigate, bookId, moduleOn, focus, workspace, update, showCheatSheet } = env;
  const hasBook = typeof bookId === 'string' && bookId !== '';
  const book = hasBook && Object.hasOwn(workspace.books ?? {}, bookId) ? workspace.books[bookId] : null;

  /** @type {import('./command-registry.js').Command[]} */
  const out = [{ id: 'core.library', label: 'Go to Library', group: 'Navigate', order: 0, run: () => navigate('/') }];

  for (const mode of visibleModes(moduleOn)) {
    out.push({
      id: `core.mode.${mode.id}`,
      label: `Go to ${mode.label}`,
      group: 'Navigate',
      order: 10 + mode.order,
      isEnabled: () => (hasBook ? true : NEEDS_BOOK),
      run: () => {
        if (!hasBook) return;
        const last = book?.lastByMode?.[mode.id];
        navigate(typeof last === 'string' ? last : modeHref(bookId, mode.id));
      },
    });
  }

  if (hasBook) {
    for (const mode of visibleModes(moduleOn)) {
      for (const view of visibleViews(mode.id, moduleOn)) {
        out.push({
          id: `core.view.${view.key}`,
          label: `Open ${view.label}`,
          group: 'Navigate',
          keywords: [mode.label],
          order: 100 + mode.order,
          run: () => navigate(viewHref(bookId, view.key)),
        });
      }
    }
  }

  out.push({ id: 'core.settings', label: 'Open Settings', group: 'Navigate', order: 200, run: () => navigate(settingsHref()) });
  out.push({ id: 'core.focus.toggle', label: 'Toggle focus mode', group: 'View', shortcut: 'focus.toggle', run: () => focus.toggle() });
  out.push({ id: 'core.shortcuts', label: 'Show keyboard shortcuts', group: 'Help', shortcut: 'help.shortcuts', run: () => showCheatSheet() });

  for (const [value, label] of [['standard', 'Standard layout'], ['advanced', 'Advanced layout']]) {
    out.push({
      id: `core.density.${value}`,
      label,
      group: 'View',
      isEnabled: () => (workspace.density === value ? ALREADY_ON : true),
      run: () => update((s) => setDensity(s, value)),
    });
  }

  const shown = workspace.explorer?.shown !== false;
  out.push({ id: 'core.explorer.toggle', label: shown ? 'Hide explorer' : 'Show explorer', group: 'View', run: () => update((s) => setExplorerShown(s, !shown)) });

  const active = book?.active;
  if (hasBook && typeof active === 'string') {
    out.push({ id: 'core.tab.close', label: 'Close current tab', group: 'View', run: () => update((s) => closeTab(s, bookId, active)) });
  }

  const classic = workspace.shell === 'classic';
  out.push(
    classic
      ? { id: 'core.shell.studio', label: 'Switch to the new workspace', group: 'View', run: () => update((s) => setShell(s, 'studio')) }
      : { id: 'core.shell.classic', label: 'Switch to the classic layout', group: 'View', run: () => update((s) => setShell(s, 'classic')) },
  );

  out.push({
    id: 'core.layout.reset',
    label: 'Reset workspace layout',
    group: 'View',
    keywords: ['density', 'explorer'],
    run: () => update((s) => setExplorerShown(setDensity(s, 'standard'), true)),
  });

  return out;
}
