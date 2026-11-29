// The in-app navigation event (router.jsx dispatches it; shell/focus-restore.js listens). Plain JS so node tests can import it.
export const NAV_EVENT = 'storyforge:navigate';

/** Push a new history entry, or replace the current one. @param {{ pushState: Function, replaceState: Function }} history @param {string} to @param {boolean} [replace] */
export function applyNavigation(history, to, replace = false) {
  if (replace) history.replaceState(null, '', to);
  else history.pushState(null, '', to);
}
