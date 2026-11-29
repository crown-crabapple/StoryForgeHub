// The built-in commands of the command palette. Pure: no React, no DOM. `coreCommands(env)` returns command objects for the
// command registry (it does not register them); they close over `env`, which the caller rebuilds when the state changes.
import { formatRef, parseRef } from '@storyforge/format/story-ref';
import { settingsHref } from '../routes.js';
import { basketMarkdown, copyText } from './connections-model.js';
import { extraModeHref, modeHref, viewHref, visibleModes, visibleViews } from './mode-registry.js';
import { kindLabel } from './ref-preview-model.js';
import { addToBasket, basketOf, clearBasket, closeTab, LIMITS, pinRef, pinsOf, setBookMode, setDensity, setExplorerShown, setShell, unpinRef } from './workspace-state.js';

/**
 * @typedef {{
 *   navigate: (to: string, opts?: { replace?: boolean }) => void,
 *   bookId: string | null,
 *   inSeries?: boolean,
 *   extraModes?: import('./mode-registry.js').Mode[],
 *   moduleOn: (id: string) => boolean,
 *   focus: { active: boolean, toggle: () => void },
 *   workspace: import('./workspace-state.js').Workspace,
 *   update: (updater: (s: import('./workspace-state.js').Workspace) => import('./workspace-state.js').Workspace) => void,
 *   showCheatSheet: () => void,
 *   currentUrl: string,
 *   selection?: { kind: string, bookId: string, id: string } | null,
 *   refTitle?: (ref: { kind: string, bookId: string, id: string }) => string | undefined,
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

  const extra = env.extraModes ?? [];
  const ctx = { inSeries: env.inSeries === true };
  const taken = new Set();
  for (const mode of visibleModes(moduleOn, extra, ctx)) {
    const own = extra.some((x) => x.id === mode.id);
    // a custom or extension id may hold characters a command id cannot (ext:slug:id): keep letters, digits and hyphens
    const slug = mode.id.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    if (taken.has(slug)) continue;
    taken.add(slug);
    out.push({
      id: `core.mode.${slug}`,
      label: own ? `Open ${mode.label}` : `Go to ${mode.label}`,
      group: 'Navigate',
      order: 10 + mode.order,
      isEnabled: () => (hasBook ? true : NEEDS_BOOK),
      run: () => {
        if (!hasBook) return;
        const last = book?.lastByMode?.[mode.id];
        if (own) {
          const to = extraModeHref(bookId, mode, moduleOn, ctx);
          if (to !== null) {
            update((s) => setBookMode(s, bookId, mode.id));
            navigate(to);
          }
          return;
        }
        update((s) => setBookMode(s, bookId, mode.id));
        navigate(typeof last === 'string' ? last : modeHref(bookId, mode.id));
      },
    });
  }

  if (hasBook) {
    for (const mode of visibleModes(moduleOn)) {
      for (const view of visibleViews(mode.id, moduleOn, { inSeries: env.inSeries === true })) {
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

  // pins and the context basket (per book, per user; they live in the workspace document)
  const selection = hasBook && env.selection && env.selection.bookId === bookId ? env.selection : null;
  const selectionText = selection ? formatRef(selection) : null;
  const pins = hasBook ? pinsOf(workspace, bookId) : [];
  const basket = hasBook ? basketOf(workspace, bookId) : [];
  const NO_SELECTION = { ok: false, reason: 'Select an item first' };
  const labelOf = () => (selection ? (env.refTitle?.(selection) ?? kindLabel(selection.kind)) : '');
  const pinned = selectionText !== null && pins.some((p) => p.ref === selectionText);
  const inBasket = selectionText !== null && basket.some((p) => p.ref === selectionText);
  const NO_BASKET = { ok: false, reason: 'The basket is empty' };

  out.push({
    id: 'core.ref.pin',
    label: 'Pin this item',
    group: 'Item',
    isEnabled: () => (!selection ? NO_SELECTION : pinned ? { ok: false, reason: 'Already pinned' } : pins.length >= LIMITS.pins ? { ok: false, reason: `You can pin up to ${LIMITS.pins} items` } : true),
    run: () => selection && update((s) => pinRef(s, bookId, selection, labelOf())),
  });
  out.push({
    id: 'core.ref.unpin',
    label: 'Unpin this item',
    group: 'Item',
    isEnabled: () => (!selection ? NO_SELECTION : pinned ? true : { ok: false, reason: 'Not pinned' }),
    run: () => selection && update((s) => unpinRef(s, bookId, selection)),
  });
  out.push({
    id: 'core.basket.add',
    label: 'Add this item to the basket',
    group: 'Item',
    isEnabled: () => (!selection ? NO_SELECTION : inBasket ? { ok: false, reason: 'Already in the basket' } : basket.length >= LIMITS.basket ? { ok: false, reason: `The basket holds up to ${LIMITS.basket} items` } : true),
    run: () => selection && update((s) => addToBasket(s, bookId, selection, labelOf())),
  });
  out.push({
    id: 'core.basket.copy',
    label: 'Copy the basket as a list',
    group: 'Item',
    isEnabled: () => (!hasBook ? NEEDS_BOOK : basket.length === 0 ? NO_BASKET : true),
    run: () => {
      const titles = new Map();
      for (const item of basket) {
        const ref = parseRef(item.ref, bookId ?? '');
        const title = ref ? env.refTitle?.(ref) : undefined;
        if (title) titles.set(item.ref, title);
      }
      const text = basketMarkdown(basket, bookId ?? '', globalThis.location?.origin ?? '', titles);
      void copyText(text, basket.length, globalThis.navigator);
    },
  });
  out.push({
    id: 'core.basket.clear',
    label: 'Clear the basket',
    group: 'Item',
    isEnabled: () => (!hasBook ? NEEDS_BOOK : basket.length === 0 ? NO_BASKET : true),
    run: () => update((s) => clearBasket(s, bookId)),
  });

  return out;
}
