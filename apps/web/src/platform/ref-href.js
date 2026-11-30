// StoryRef <-> address (ADR 0008, v3 Phase 3). One place that knows which page shows an object and which query parameter selects it,
// built on each feature's own URL helper so a ref opens exactly the page that feature links to today.
import { makeRef, validRefId } from '@storyforge/format/story-ref';
import { canvasHref } from '../canvas/model.js';
import { codexHref, sceneHref } from '../codex/model.js';
import { continuityHref } from '../continuity/model.js';
import { notesHref } from '../notes/model.js';
import { viewHref } from '../planning/model.js';
import { tasksPageHref } from '../tasks/model.js';
import { timelineHref } from '../timeline/model.js';

/**
 * The page that shows `ref`, or null for a kind no page selects.
 * @param {{ kind: string, bookId: string, id: string }} ref
 * @returns {string | null}
 */
export function refHref(ref) {
  if (!ref || typeof ref.bookId !== 'string' || typeof ref.id !== 'string') return null;
  const { kind, bookId: b, id } = ref;
  switch (kind) {
    case 'scene':
      return sceneHref(b, id);
    case 'entry':
      return codexHref(b, { entry: id });
    case 'thread':
      return viewHref(b, 'threads', { thread: id });
    case 'event':
      return timelineHref(b, { event: id });
    case 'note':
      return notesHref(b, { note: id });
    case 'task':
      return tasksPageHref(b, id);
    case 'canvas':
      return canvasHref(b, id);
    case 'suggestion':
      return continuityHref(b, { suggestion: id });
    default:
      return null;
  }
}

/** The ref kind for a `kind` the index reports (links, search): research, doc and source notes are all `note`. Null for kinds with no ref. @param {unknown} k */
export function refKindOf(k) {
  if (k === 'scene' || k === 'entry' || k === 'thread' || k === 'event' || k === 'task' || k === 'canvas' || k === 'suggestion' || k === 'note') return k;
  if (k === 'research' || k === 'doc' || k === 'source') return 'note';
  return null;
}

/** A ref when the id is valid for the kind, else null (never throws). @param {string} kind @param {string} bookId @param {string | null} id */
function tryRef(kind, bookId, id) {
  if (!id || !validRefId(kind, id)) return null;
  try {
    return makeRef(kind, bookId, id);
  } catch {
    return null;
  }
}

/**
 * The object the current address has selected, or null: the scene being written, the Codex entry, the thread, the event, the note,
 * the task, the canvas or the suggestion under review. Derived from the URL only, so Back/Forward and links restore it.
 * @param {{ name: string, bookId?: string, tab?: string, sceneId?: string | null }} route  a parseRoute result (mode routes already resolved to their view)
 * @param {string} [search]
 */
export function refFromLocation(route, search = '') {
  if (!route || typeof route.bookId !== 'string') return null;
  const b = route.bookId;
  const q = new URLSearchParams(search);
  if (route.name === 'book') {
    if (q.get('view') === 'threads') return tryRef('thread', b, q.get('thread'));
    return tryRef('scene', b, route.sceneId ?? q.get('scene'));
  }
  if (route.name !== 'tab') return null;
  switch (route.tab) {
    case 'codex':
    case 'places':
      return tryRef('entry', b, q.get('entry'));
    case 'timeline':
      return tryRef('event', b, q.get('event'));
    case 'notes':
      return tryRef('note', b, q.get('note'));
    case 'tasks':
      return tryRef('task', b, q.get('task'));
    case 'plan':
      return tryRef('canvas', b, q.get('canvas'));
    case 'continuity':
      return tryRef('suggestion', b, q.get('suggestion'));
    default:
      return null;
  }
}
