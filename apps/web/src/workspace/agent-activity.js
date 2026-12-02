// Which books have an agent run going, so the status poll can speed up (ADR 0017: 1 s while a run is going, 3 s otherwise). A tiny store the agent controller writes and
// status.jsx reads; no websocket and no global beyond this module.
import { useSyncExternalStore } from 'react';

/** The status poll while a run is going / otherwise, in ms. */
export const STATUS_POLL_FAST_MS = 1000;
export const STATUS_POLL_MS = 3000;

/** @param {boolean} running */
export const statusPollMs = (running) => (running ? STATUS_POLL_FAST_MS : STATUS_POLL_MS);

/** @type {Set<string>} */
let running = new Set();
/** @type {Set<() => void>} */
const listeners = new Set();

/** Say whether an agent run is going for a book. @param {string} bookId @param {boolean} on */
export function setAgentRunning(bookId, on) {
  if (running.has(bookId) === on) return;
  running = new Set(running);
  if (on) running.add(bookId);
  else running.delete(bookId);
  for (const l of listeners) l();
}

/** Is any agent run going (for a book the app has open)? */
export const anyAgentRunning = () => running.size > 0;

/** @param {() => void} l */
export function subscribeAgentRunning(l) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** True while any agent run is going. */
export function useAnyAgentRunning() {
  return useSyncExternalStore(subscribeAgentRunning, anyAgentRunning, () => false);
}
