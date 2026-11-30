// Notifications in words: the sentence, the link, the badge. Pure: no DOM, no fetch. (ADR 0013)
import { ago } from '../library/recent.js';
import { settingsHref } from '../routes.js';

const enc = encodeURIComponent;

const titleOf = (n) => (typeof n?.book_title === 'string' && n.book_title.trim() !== '' ? n.book_title : 'a book');

/** One line per notification. @param {{ kind: string, book_title?: string | null }} n */
export function notificationText(n) {
  const t = titleOf(n);
  switch (n?.kind) {
    case 'comment':
      return `New comment on ${t}`;
    case 'suggestion':
      return `New suggestion on ${t}`;
    case 'ai-run':
      return `Your AI run finished in ${t}`;
    case 'share-opened':
      return `A share link to ${t} was opened`;
    default:
      return `New activity in ${t}`;
  }
}

/** Where a notification leads. @param {{ kind: string, book: string }} n */
export function notificationHref(n) {
  const b = `/books/${enc(n.book)}`;
  if (n.kind === 'comment' || n.kind === 'suggestion') return `${b}/queue`;
  if (n.kind === 'share-opened') return settingsHref('members');
  return b;
}

/** The badge on the bell: nothing for none, "9+" above 9. @param {number} unread */
export function badgeText(unread) {
  if (!(unread > 0)) return '';
  return unread > 9 ? '9+' : String(unread);
}

/** The accessible name of the bell. @param {number} unread */
export const bellLabel = (unread) => `Notifications, ${unread > 0 ? unread : 0} unread`;

/** "5 min ago" and the like. @param {string} at @param {number} [now] */
export const notificationTime = (at, now = Date.now()) => ago(at, now);

/** The bell is hidden outside shared mode (personal, or the mode is still loading) when nothing is in the inbox. @param {'loading' | 'personal' | 'shared'} mode @param {number} count */
export const hideBell = (mode, count) => mode !== 'shared' && count === 0;
