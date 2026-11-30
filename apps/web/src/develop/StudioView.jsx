// The Studio view (/books/:id/studio): Develop mode's landing page. Writes: the Ideas actions it shares with the Ideas page (capture, park, archive, promote, through useIdeaWrites),
// Decisions (useDecisionWrites) and the Inspiration board (useInspirationWrites). Every card is made from reads the app already has (notes, canvases, the AI Workspace ledger); a card with no data is left out or says so.
import { useApi } from '../api.js';
import { canvasHref } from '../canvas/model.js';
import { ShellInspector } from '../platform/regions.jsx';
import { viewVisible } from '../platform/mode-registry.js';
import { PromoteHost } from '../notes/ideas-page.jsx';
import { ideasHref, isIdea } from '../notes/ideas-model.js';
import { notesHref } from '../notes/model.js';
import { noteUrl } from '../notes/requests.js';
import { useIdeaWrites } from '../notes/useIdeaWrites.js';
import { usePrefs } from '../prefs/PrefsContext.jsx';
import { bookVersion, useStatus } from '../status.jsx';
import { ledgerUrl } from '../workspace/model.js';
import { canvasRows, decisionsForIdea, decisionTitleFromIdea, ideasWithTag, latestNote, linkOptions, openIdeas, parseStudioSearch, researchNotes, selectedDecision, selectedIdea, tagThreads } from './model.js';
import { DecisionInspector, DecisionsCard } from './DecisionParts.jsx';
import { InspirationCard, InspirationEditor, ThreadsCard } from './InspirationParts.jsx';
import { CanvasesCard, IdeaInbox, IdeaInspector, NotebookCard, QuestionsCard, ResearchCard, StudioHeader } from './StudioParts.jsx';
import { chooseImages, useInspirationWrites } from './useInspirationWrites.js';
import { useDecisionWrites } from './useDecisionWrites.js';

const enc = encodeURIComponent;

/**
 * @param {{ bookId: string, search?: string, data?: Record<string, any> }} props
 *   `search` is the query string (?idea= the selected idea, ?decision= the selected decision, ?tag= the thread the inbox shows). `data` (tests only) replaces the reads, by name: book, notes, canvases, ledger, note, ideaNote, types, decisions, inspiration, entries (each the answer itself).
 */
export function StudioView({ bookId, search = '', data }) {
  const prefs = usePrefs();
  const { status } = useStatus();
  const on = prefs.moduleOn;
  const writes = useIdeaWrites(bookId);
  const decisionWrites = useDecisionWrites(bookId);
  const board = useInspirationWrites(bookId);
  const version = `${bookVersion(status, bookId)}|${writes.bump}|${decisionWrites.bump}|${board.bump}`;
  const api = `/api/books/${enc(bookId)}`;
  const inj = data ?? null;
  const { idea: ideaId, decision: decisionSlug, tag } = parseStudioSearch(search);

  const bookRead = useApi(inj ? null : api, version);
  const notesRead = useApi(inj ? null : `${api}/notes`, version);
  const canvasOn = on('planner') || on('board');
  const canvasRead = useApi(inj || !canvasOn ? null : `${api}/canvases`, version);
  const ledgerRead = useApi(inj || !on('workspace') ? null : ledgerUrl(bookId), version);
  const typesRead = useApi(inj ? null : `${api}/codex/types`, version);
  const decisionsRead = useApi(inj ? null : `${api}/decisions`, version);
  const inspirationRead = useApi(inj ? null : `${api}/inspiration`, version);
  const entriesRead = useApi(inj ? null : `${api}/codex/entries`, version);
  const pick = (name, r) => (inj ? (inj[name] ?? null) : r.error ? null : r.data);

  const notes = pick('notes', notesRead)?.notes ?? null;
  const list = notes ?? [];
  const open = openIdeas(list);
  const selected = selectedIdea(list, ideaId);
  const latest = latestNote(list);
  const latestRead = useApi(inj || !latest ? null : noteUrl(bookId, latest.id), version);
  const selectedRead = useApi(inj || !selected ? null : noteUrl(bookId, selected.id), version);
  const bookData = pick('book', bookRead);
  const decisions = pick('decisions', decisionsRead)?.decisions ?? [];
  const images = pick('inspiration', inspirationRead)?.images ?? [];
  const entries = pick('entries', entriesRead)?.entries ?? [];
  const decision = selectedDecision(decisions, decisionSlug);

  if (notes === null) {
    const failed = !inj && notesRead.error;
    return (
      <main id="main" tabIndex={-1} className="page studio" data-book={bookId}>
        <h1 className="sr-only">Creative Studio</h1>
        <p className={failed ? 'error' : 'muted'} role={failed ? 'alert' : undefined}>
          {failed ? 'The notes could not be loaded.' : 'Loading…'}
        </p>
      </main>
    );
  }

  const links = [
    canvasOn && { key: 'canvas', label: 'Canvas', to: canvasHref(bookId) },
    { key: 'notebook', label: 'Notebook', to: notesHref(bookId) },
    { key: 'board', label: 'Board', to: ideasHref(bookId) },
  ].filter((l) => l && viewVisible(l.key === 'canvas' ? 'plan' : l.key === 'notebook' ? 'notes' : 'ideas', on));
  const ledger = pick('ledger', ledgerRead);
  const research = researchNotes(list);
  const options = linkOptions(entries, list.filter(isIdea));
  const threads = tagThreads(list, ledger?.questions ?? []);
  const editing = board.current;
  const editingImage = editing ? (images.find((i) => i.asset === editing) ?? null) : null;

  return (
    <main id="main" tabIndex={-1} className="page studio" data-book={bookId}>
      <StudioHeader bookId={bookId} title={bookData?.title ?? ''} links={links} />
      <ThreadsCard bookId={bookId} threads={threads} activeTag={tag} />
      <div className="dv-columns">
        <div className="dv-col">
          <IdeaInbox
            bookId={bookId}
            ideas={ideasWithTag(open, tag)}
            tag={tag}
            total={list.filter(isIdea).length}
            selectedId={selected?.id ?? null}
            busy={writes.busy}
            error={writes.failure}
            flash={writes.flash}
            captureError={writes.captureError}
            onCapture={writes.handlers.onCapture}
          />
        </div>
        <div className="dv-col">
          <DecisionsCard bookId={bookId} decisions={decisions} selectedSlug={decision?.slug ?? null} busy={decisionWrites.busy} error={decision ? null : decisionWrites.error} flash={decisionWrites.flash} onCreate={decisionWrites.create} />
          {canvasOn && <CanvasesCard bookId={bookId} rows={canvasRows(pick('canvases', canvasRead))} />}
          {on('workspace') && ledger && <QuestionsCard bookId={bookId} ledger={ledger} />}
        </div>
        <div className="dv-col">
          <NotebookCard bookId={bookId} note={latest} full={latest ? (inj ? (inj.note ?? null) : (latestRead.data ?? null)) : null} />
          <ResearchCard bookId={bookId} notes={research} />
        </div>
      </div>
      <InspirationCard images={images} busy={board.busy} uploading={board.uploading} error={editing ? null : board.error} onAdd={() => chooseImages(board.upload)} onOpen={board.open} />
      {decision && (
        <ShellInspector label="Decision inspector">
          <DecisionInspector
            key={`${decision.slug}|${decision.sha256}`}
            decision={decision}
            options={options}
            busy={decisionWrites.busy}
            error={decisionWrites.error}
            onSave={(patch) => decisionWrites.save(decision, patch)}
            onArchive={() => decisionWrites.archive(decision)}
          />
        </ShellInspector>
      )}
      {!decision && selected && (
        <ShellInspector label="Idea inspector">
          <IdeaInspector
            bookId={bookId}
            idea={selected}
            full={inj ? (inj.ideaNote ?? null) : (selectedRead.data ?? null)}
            busy={writes.busy || decisionWrites.busy}
            handlers={writes.handlers}
            decisions={decisionsForIdea(decisions, selected.id)}
            onNewDecision={(idea) => decisionWrites.create({ title: decisionTitleFromIdea(idea), links: [idea.id] })}
          />
        </ShellInspector>
      )}
      {editing && (
        <InspirationEditor
          key={`${editing}|${editingImage ? 'a' : 'b'}`}
          asset={editing}
          image={editingImage}
          options={options}
          busy={board.busy}
          error={board.error}
          onSave={board.saveNote}
          onArchive={board.archive}
          onClose={board.close}
        />
      )}
      <PromoteHost bookId={bookId} writes={writes} types={inj ? (inj.types ?? []) : typesRead.data} />
    </main>
  );
}
