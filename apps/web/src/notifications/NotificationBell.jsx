import { useEffect, useRef, useState } from 'react';
import { Link } from '../router.jsx';
import { BellIcon } from '../shell/icons.jsx';
import { useSession } from '../shared/session.jsx';
import { badgeText, bellLabel, hideBell, notificationHref, notificationText, notificationTime } from './model.js';
import { useNotifications } from './useNotifications.js';

/**
 * The bell and its inbox panel. Escape or a click outside closes the panel (Escape gives focus back to the button); a click on an item marks it read and goes to it.
 * @param {{ items: any[], unread: number, status: string, onMarkRead?: (ids: string[]) => void, onMarkAll?: () => void, defaultOpen?: boolean, now?: number }} props
 */
export function NotificationBellView({ items, unread, status, onMarkRead = () => {}, onMarkAll = () => {}, defaultOpen = false, now }) {
  const [open, setOpen] = useState(defaultOpen);
  const root = useRef(/** @type {HTMLDivElement | null} */ (null));
  const button = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => {
      if (root.current && !root.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  const badge = badgeText(unread);
  return (
    <div
      ref={root}
      className="notif"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <button ref={button} type="button" className="btn btn-small notif-button" aria-label={bellLabel(unread)} aria-expanded={open} aria-controls="notif-panel" onClick={() => setOpen((o) => !o)}>
        <BellIcon width={16} height={16} />
        {badge && <span className="notif-badge">{badge}</span>}
      </button>
      {open && (
        <div id="notif-panel" className="notif-panel" role="group" aria-label="Notifications">
          {status === 'unavailable' && items.length === 0 ? (
            <p className="notif-empty">Notifications cannot be read</p>
          ) : items.length === 0 ? (
            <p className="notif-empty">Nothing new</p>
          ) : (
            <>
              <div className="notif-head">
                <button type="button" className="btn btn-small" disabled={unread === 0} onClick={onMarkAll}>
                  Mark all read
                </button>
              </div>
              <ul className="notif-list">
                {items.map((n) => (
                  <li key={n.id} className={n.read ? 'notif-item' : 'notif-item is-unread'}>
                    <Link
                      to={notificationHref(n)}
                      onClick={() => {
                        if (!n.read) onMarkRead([n.id]);
                        setOpen(false);
                      }}
                    >
                      {!n.read && <span className="notif-dot" role="img" aria-label="Unread" />}
                      <span className="notif-text">{notificationText(n)}</span>
                      <span className="notif-time">{notificationTime(n.at, now)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** The bell of the top bar: hidden after a 403 (a share link, or nobody signed in) and, in personal mode, while the inbox is empty. */
export function NotificationBell() {
  const { mode } = useSession();
  const n = useNotifications();
  if (n.status === 'hidden' || hideBell(mode, n.items.length)) return null;
  return <NotificationBellView items={n.items} unread={n.unread} status={n.status} onMarkRead={n.markRead} onMarkAll={n.markAll} />;
}
