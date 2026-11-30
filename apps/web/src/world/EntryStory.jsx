import { useId, useState } from 'react';
import { useApi } from '../api.js';
import { useModule } from '../prefs/PrefsContext.jsx';
import { Link } from '../router.jsx';
import { workspaceHref } from '../workspace/model.js';
import { chapterList, entryStateChanges, isCharacterEntry, latestChapter, storyEventsUrl, storyKnowledgeUrl } from './story-model.js';

/**
 * What a character entry knows by a chapter and how its state changes over the chapters (read-only, from the workspace ledgers). Presentational.
 * @param {{ bookId: string, entry: { id: string, name?: string }, chapters: number[], at: number | null, onAt: (n: number | null) => void,
 *   knowledge: { facts: { fact: string, text: string, how: string, chapter: number | null }[] } | null, events: any[] | null, error?: string | null, workspaceLink?: boolean }} props
 */
export function EntryStoryView({ bookId, entry, chapters, at, onAt, knowledge, events, error = null, workspaceLink = true }) {
  const selectId = useId();
  const changes = entryStateChanges(events, entry.id);
  return (
    <section className="codex-detail-section entry-story" aria-labelledby={`${selectId}-h`}>
      <h3 id={`${selectId}-h`}>In the story</h3>
      {error && (
        <p className="muted" role="status">
          Could not load this part of the story: {error}
        </p>
      )}
      <h4>Knows by chapter</h4>
      <div className="field">
        <label htmlFor={selectId}>Knows by the end of</label>
        <select id={selectId} value={at ?? ''} onChange={(e) => onAt(e.target.value === '' ? null : Number(e.target.value))}>
          <option value="">The whole book</option>
          {chapters.map((n) => (
            <option key={n} value={n}>
              Chapter {n}
            </option>
          ))}
        </select>
      </div>
      {knowledge === null ? (
        <p className="muted">Loading&hellip;</p>
      ) : knowledge.facts.length === 0 ? (
        <p className="muted">{entry.name ?? 'This character'} knows nothing recorded {at === null ? 'yet' : `by chapter ${at}`}.</p>
      ) : (
        <ul className="entry-story-list">
          {knowledge.facts.map((f) => (
            <li key={f.fact}>
              {f.text} <span className="muted">({f.how}, {f.chapter === null ? 'chapter unknown' : `chapter ${f.chapter}`})</span>
            </li>
          ))}
        </ul>
      )}
      <h4>State changes</h4>
      {events === null ? (
        <p className="muted">Loading&hellip;</p>
      ) : changes.length === 0 ? (
        <p className="muted">No state changes are recorded for {entry.name ?? 'this character'}.</p>
      ) : (
        <ol className="entry-story-list">
          {changes.map((c, i) => (
            <li key={`${c.chapter}-${c.kind}-${i}`}>
              {c.chapter === null ? 'Chapter unknown' : `Chapter ${c.chapter}`}: {c.kind}
              {c.value !== '' && <> ({c.value})</>}
            </li>
          ))}
        </ol>
      )}
      {workspaceLink && (
        <p>
          <Link to={workspaceHref(bookId, { section: 'ledgers' })}>Record knowledge in the AI Workspace ledger</Link>
        </p>
      )}
    </section>
  );
}

/**
 * The "In the story" section of the entry inspector. Nothing for an entry that is not a character, or when the workspace module (which gates the ledgers) is off.
 * @param {{ bookId: string, entry: any | null, chapters?: { chapter: number }[] }} props
 */
export function EntryStory({ bookId, entry, chapters = [] }) {
  const on = useModule('workspace');
  const show = on && isCharacterEntry(entry);
  const list = chapterList(chapters);
  const [picked, setPicked] = useState(/** @type {{ id: string, at: number | null } | null} */ (null));
  const at = picked && entry && picked.id === entry.id ? picked.at : latestChapter(list);
  const k = useApi(show ? storyKnowledgeUrl(bookId, entry.id, at) : null);
  const ev = useApi(show ? storyEventsUrl(bookId) : null);
  if (!show) return null;
  return <EntryStoryView bookId={bookId} entry={entry} chapters={list} at={at} onAt={(n) => setPicked({ id: entry.id, at: n })} knowledge={k.data} events={ev.data} error={k.error ?? ev.error} />;
}
