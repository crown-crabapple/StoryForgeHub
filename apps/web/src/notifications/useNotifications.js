// The inbox state of the bell: polled every 30 seconds while the tab is visible and when the window regains focus; a 403 stops it and hides the bell.
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchNotifications, markAllRead, markRead } from './requests.js';

export const NOTIFICATIONS_POLL_MS = 30000;

/** @returns {{ items: any[], unread: number, status: 'loading' | 'ok' | 'hidden' | 'unavailable', markRead: (ids: string[]) => Promise<void>, markAll: () => Promise<void>, reload: () => Promise<void> }} */
export function useNotifications() {
  const [state, setState] = useState({ items: /** @type {any[]} */ ([]), unread: 0, status: /** @type {'loading' | 'ok' | 'hidden' | 'unavailable'} */ ('loading') });
  const stopped = useRef(false);

  const load = useCallback(async () => {
    if (stopped.current) return;
    const r = await fetchNotifications();
    if (stopped.current) return;
    if (r.status === 403) {
      stopped.current = true;
      setState({ items: [], unread: 0, status: 'hidden' });
    } else if (r.status === 200) setState({ items: r.items, unread: r.unread, status: 'ok' });
    else setState((s) => ({ ...s, status: 'unavailable' }));
  }, []);

  useEffect(() => {
    stopped.current = false;
    let timer;
    const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const schedule = () => {
      clearTimeout(timer);
      if (!stopped.current) timer = setTimeout(tick, NOTIFICATIONS_POLL_MS);
    };
    const tick = async () => {
      if (visible()) await load();
      schedule();
    };
    const wake = async () => {
      if (!visible()) return;
      await load();
      schedule();
    };
    wake();
    window.addEventListener('focus', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      stopped.current = true;
      clearTimeout(timer);
      window.removeEventListener('focus', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [load]);

  const mark = useCallback(
    async (ids) => {
      setState((s) => {
        const hit = s.items.filter((i) => ids.includes(i.id) && !i.read).length;
        return { ...s, items: s.items.map((i) => (ids.includes(i.id) ? { ...i, read: true } : i)), unread: Math.max(0, s.unread - hit) };
      });
      try {
        await markRead(ids);
      } finally {
        await load();
      }
    },
    [load],
  );
  const markAll = useCallback(async () => {
    setState((s) => ({ ...s, items: s.items.map((i) => ({ ...i, read: true })), unread: 0 }));
    try {
      await markAllRead();
    } finally {
      await load();
    }
  }, [load]);

  return { ...state, markRead: mark, markAll, reload: load };
}
