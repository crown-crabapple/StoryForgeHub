// The Structure view (/books/:id/structure): the Plan mode's landing page. Read-only: every card is made from reads the app already has (the book tree, the threads and
// plan-badges answers, arcs, clues, the timeline, the Codex entries). A card with no data is left out or says so; nothing is invented or written.
import { useMemo } from 'react';
import { useApi } from '../../api.js';
import { usePrefs } from '../../prefs/PrefsContext.jsx';
import { ShellInspector } from '../../platform/regions.jsx';
import { viewVisible } from '../../platform/mode-registry.js';
import { bookVersion, useStatus } from '../../status.jsx';
import { arcsUrl } from '../../planner/requests.js';
import { cluesUrl } from '../../planner/clues.js';
import { validBadges } from '../badges.js';
import { buildModel } from '../model.js';
import { planBadgesUrl } from '../requests.js';
import { ActsStrip, ArcTracksCard, ChapterRow, NarrativeInspector, StructureHeader, TimelineCard } from './StructureParts.jsx';
import { actsStrip, arcTracks, chapterBadges, chapterClues, chapterPurpose, chapterStats, chapterStoryTimes, parseStructureSearch, partOf, relatedCharacters, selectedChapter, threadCoverage, timelineLanes } from './model.js';

const enc = encodeURIComponent;
const LINKS = [
  { key: 'board', label: 'Board' },
  { key: 'outline', label: 'Outline' },
  { key: 'threads', label: 'Threads' },
  { key: 'timeline', label: 'Timeline' },
  { key: 'plan', label: 'Plan canvas' },
  { key: 'series', label: 'Series' },
];

/**
 * @param {{ bookId: string, search?: string, data?: Record<string, any> }} props
 *   `search` is the query string (?ch= the selected chapter number). `data` (tests only) replaces the reads, by name: book, planning, badges, arcs, clues, timeline, objects (each the answer itself).
 */
export function StructureView({ bookId, search = '', data }) {
  const prefs = usePrefs();
  const { status } = useStatus();
  const on = prefs.moduleOn;
  const version = bookVersion(status, bookId);
  const api = `/api/books/${enc(bookId)}`;
  const inj = data ?? null;
  const book = useApi(inj ? null : api, version);
  const planning = useApi(inj ? null : `${api}/threads`, version);
  const badgeRead = useApi(inj || !on('planner') ? null : planBadgesUrl(bookId), version);
  const arcRead = useApi(inj || !on('planner') ? null : arcsUrl(bookId), version);
  const clueRead = useApi(inj || !on('planner') ? null : cluesUrl(bookId), version);
  const timelineRead = useApi(inj || !on('timeline') ? null : `${api}/timeline`, version);
  const objectRead = useApi(inj ? null : `${api}/objects?kinds=entry`, version);
  const pick = (name, r) => (inj ? (inj[name] ?? null) : r.error ? null : r.data);

  const bookData = pick('book', book);
  const planningData = pick('planning', planning);
  const badges = validBadges(pick('badges', badgeRead));
  const arcs = pick('arcs', arcRead)?.arcs ?? null;
  const clues = pick('clues', clueRead)?.clues ?? null;
  const timeline = pick('timeline', timelineRead);
  const entries = pick('objects', objectRead);
  const entryList = Array.isArray(entries) ? entries : null;

  const model = useMemo(() => (bookData ? buildModel(bookData, planningData) : null), [bookData, planningData]);
  const parts = useMemo(() => actsStrip(model), [model]);
  const { ch } = parseStructureSearch(search);
  const selected = selectedChapter(model, ch);
  const part = partOf(parts, selected);
  const inSeries = bookData?.series != null;
  const links = LINKS.filter((l) => viewVisible(l.key, on, { inSeries }));

  if (!model) {
    const failed = !inj && book.error;
    return (
      <main id="main" tabIndex={-1} className="page structure" data-book={bookId}>
        <h1 className="sr-only">Structure</h1>
        <p className={failed ? 'error' : 'muted'} role={failed ? 'alert' : undefined}>
          {failed ? 'The book could not be loaded.' : 'Loading…'}
        </p>
      </main>
    );
  }

  const tracks = arcs && arcs.length > 0 ? arcTracks(arcs, model) : null;
  const entryFor = (character) => {
    const o = (entryList ?? []).find((x) => x.id === character.id || x.slug === character.slug);
    return { id: character.id, name: character.name ?? character.slug, image: o?.image ?? null, image_url: o?.image_url ?? null };
  };
  const times = chapterStoryTimes(timeline, model);
  const stats = selected ? chapterStats(selected) : null;

  return (
    <main id="main" tabIndex={-1} className="page structure" data-book={bookId}>
      <StructureHeader bookId={bookId} title={bookData.title ?? bookData.slug ?? ''} links={links} />
      {parts.length === 0 ? (
        <p className="muted">This book has no chapters yet. Add a scene in the manuscript and its structure shows here.</p>
      ) : (
        <>
          <ActsStrip bookId={bookId} parts={parts} activeKey={part?.key ?? null} />
          <ChapterRow bookId={bookId} chapters={part?.chapters ?? []} selected={selected} stats={chapterStats} badges={(c) => chapterBadges(c, { badges, arcs })} />
          {tracks && <ArcTracksCard bookId={bookId} tracks={tracks} selected={selected} entryFor={entryFor} />}
          {on('timeline') && <TimelineCard bookId={bookId} lanes={timelineLanes(model, parts, part, selected, timeline)} />}
        </>
      )}
      <ShellInspector label="Narrative inspector">
        <NarrativeInspector
          bookId={bookId}
          chapter={selected}
          stats={stats ?? { statuses: [] }}
          purpose={selected ? chapterPurpose(selected, badges) : null}
          characters={selected ? relatedCharacters(selected, arcs, entryList) : []}
          clues={selected ? chapterClues(selected, clues) : []}
          placement={selected ? (times.get(`${selected.act}:${selected.chapter}`) ?? null) : null}
          threads={selected ? threadCoverage(selected) : []}
        />
      </ShellInspector>
    </main>
  );
}
