// Who is behind a write (M12, AI Activity). The server runs a plugin or AI-connection request inside `runAsActor({ kind, id, name }, ...)`; every batch that
// request makes then records the actor in its journal entry. Nothing else reads it and it never decides what is allowed. Without an actor (the app's own
// writes, a watcher, recovery) the entry has no `actor` key at all, so the journal format stays as it was.
import { AsyncLocalStorage } from 'node:async_hooks';

/** @typedef {{ kind: string, id: string, name: string }} JournalActor */
/** An actor may also carry `aiMadeRun` (ADR 0017): the agent run id whose writes get the `ai_made` mark and the AUTHOR_OWNED check. It is never written to the journal. */
/** @typedef {JournalActor & { aiMadeRun?: string }} Actor */

const store = new AsyncLocalStorage();

/** @param {Actor | null} actor */
function contextOf(actor) {
  if (!actor) return { actor: null, aiMadeRun: null, refused: [], written: [] };
  const { aiMadeRun, ...journal } = actor;
  return { actor: journal, aiMadeRun: typeof aiMadeRun === 'string' && aiMadeRun !== '' ? aiMadeRun : null, refused: [], written: [] };
}

/** Run `fn` with `actor` recorded on every store batch it makes. @template T @param {Actor | null} actor @param {() => T} fn @returns {T} */
export function runAsActor(actor, fn) {
  return store.run(contextOf(actor), fn);
}

/** Like runAsActor, and also returns the paths the store refused as AUTHOR_OWNED while `fn` ran and the item files an agent-run grant wrote (created: a new file). @template T @param {Actor | null} actor @param {() => Promise<T>} fn @returns {Promise<{ value: T, refused: string[], written: { path: string, created: boolean }[] }>} */
export async function runAsActorTracked(actor, fn) {
  const ctx = contextOf(actor);
  const value = await store.run(ctx, fn);
  return { value, refused: ctx.refused, written: ctx.written };
}

/** The actor of the running request, or null. @returns {JournalActor | null} */
export function currentActor() {
  return store.getStore()?.actor ?? null;
}

/** The agent run id of the running request when its grant carries one (ADR 0017), else null. @returns {string | null} */
export function currentAiMadeRun() {
  return store.getStore()?.aiMadeRun ?? null;
}

/** Remember that the store refused `path` as AUTHOR_OWNED during the running request. @param {string} path */
export function noteAuthorOwned(path) {
  const ctx = store.getStore();
  if (ctx && !ctx.refused.includes(path)) ctx.refused.push(path);
}

/** Remember that an agent-run grant wrote the item file `path` (a batch that landed). @param {string} path @param {boolean} created */
export function noteAiWrite(path, created) {
  const ctx = store.getStore();
  if (ctx && !ctx.written.some((w) => w.path === path)) ctx.written.push({ path, created });
}
