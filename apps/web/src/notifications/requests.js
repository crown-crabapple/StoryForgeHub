// The notification inbox requests: GET /api/me/notifications, POST /api/me/notifications/read (ADR 0013).
import { postJson } from '../api.js';

/**
 * Read the inbox. `status` tells the bell what to do: 403 hides it (a share link or no user), 503 shows "cannot be read".
 * @param {{ limit?: number, signal?: AbortSignal }} [opts]
 * @returns {Promise<{ status: number, items: any[], unread: number }>} status 0 when the server cannot be reached.
 */
export async function fetchNotifications({ limit = 30, signal } = {}) {
  try {
    const res = await fetch(`/api/me/notifications?limit=${limit}`, { signal, headers: { accept: 'application/json' } });
    if (!res.ok) return { status: res.status, items: [], unread: 0 };
    const j = await res.json();
    return { status: 200, items: Array.isArray(j?.items) ? j.items : [], unread: Number.isFinite(j?.unread) ? j.unread : 0 };
  } catch {
    return { status: 0, items: [], unread: 0 };
  }
}

/** Mark some notifications read. @param {string[]} ids */
export const markRead = (ids) => postJson('/api/me/notifications/read', { ids });

/** Mark every notification read. */
export const markAllRead = () => postJson('/api/me/notifications/read', { all: true });
