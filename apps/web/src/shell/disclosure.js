// Whether a disclosure in the side panels (the scene plan, file details) was left open, remembered in localStorage. Closed by default;
// every access is wrapped, so the panels work without storage.

const key = (id) => `storyforge.disclosure.${id}`;

/** @param {string} id @returns {boolean} */
export function readOpen(id) {
  try {
    return window.localStorage.getItem(key(id)) === 'open';
  } catch {
    return false;
  }
}

/** @param {string} id @param {boolean} open */
export function writeOpen(id, open) {
  try {
    window.localStorage.setItem(key(id), open ? 'open' : 'closed');
  } catch {
    // storage is unavailable; the choice lasts for this page
  }
}
