// The Series world (/books/:id/shared, World mode): the characters, places and lore a series shares, on one page. Every book of the series
// sees these entries in its Codex. From here an author adds a shared entry, or brings a book's own entries into the series (many at once).
import { useId, useState } from 'react';
import { postJson, useApi } from '../api.js';
import { abilities } from '../collab/model.js';
import { codexHref } from '../codex/model.js';
import { newEntryRequests } from '../codex/requests.js';
import { Link, useNavigate } from '../router.jsx';
import { tabHref } from '../routes.js';
import { useSession } from '../shared/session.jsx';
import { bookRows } from '../planner/series.js';
import { SeriesNotes } from './SeriesNotes.jsx';
import {
  EMPTY_WORLD,
  bringRows,
  entryBlurb,
  explainWorldFailure,
  initials,
  moveQuestion,
  moveRequest,
  moveResult,
  nameTaken,
  pickable,
  sharedWorld,
  typeLabel,
  worldUrls,
} from './world-model.js';

/** One read; `injected` ({ data, error, loading }) replaces the fetch (the test seam). */
function useRead(url, injected, refresh = '') {
  const live = useApi(injected === undefined ? url : null, String(refresh));
  if (injected !== undefined) return { data: injected?.data ?? null, error: injected?.error ?? null, loading: injected?.loading === true };
  return live;
}

/** One shared entry: its portrait (or initials), name, type and the first line of its text; opens it in this book's Codex. */
function EntryCard({ bookId, entry, types }) {
  const blurb = entryBlurb(entry);
  return (
    <li className="sw-card">
      <Link to={codexHref(bookId, { entry: entry.id })} className="sw-card-link">
        {entry.image_url ? (
          <img className="sw-portrait" src={entry.image_url} alt="" loading="lazy" />
        ) : (
          <span className="sw-portrait sw-initials" aria-hidden="true">
            {initials(entry.name)}
          </span>
        )}
        <span className="sw-card-text">
          <span className="sw-name">{entry.name ?? entry.slug}</span>
          <span className="sw-meta">
            {typeLabel(entry.type, types).replace(/s$/, '')}
            {entry.status ? ` · ${entry.status}` : ''}
            {entry.images?.length ? ` · ${entry.images.length} ${entry.images.length === 1 ? 'image' : 'images'}` : ''}
          </span>
          {blurb && <span className="sw-blurb">{blurb}</span>}
        </span>
      </Link>
    </li>
  );
}

/** The entries of one layer (series or universe), one block per type. */
function Groups({ bookId, groups, types, label }) {
  return groups.map((g) => (
    <section key={g.type ?? 'other'} className="sw-group" aria-label={`${label}: ${g.label}`}>
      <h3 className="sw-group-title">
        {g.label} <span className="sf-count">{g.entries.length}</span>
      </h3>
      <ul className="sw-grid">
        {g.entries.map((e) => (
          <EntryCard key={e.id} bookId={bookId} entry={e} types={types} />
        ))}
      </ul>
    </section>
  ));
}

/** New shared entry: a name, a type, and (when the series is in a universe) where it is shared. Answers an error message, or null. */
function NewSharedForm({ types, universe, existing, onCreate, onCancel }) {
  const id = useId();
  const [name, setName] = useState('');
  const [type, setType] = useState('character');
  const [where, setWhere] = useState('series');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const typeKeys = [...new Set(['character', 'location', 'faction', 'object', 'lore', ...types.map((t) => t.type)])];

  async function submit(e) {
    e.preventDefault();
    if (name.trim() === '') return setError('Give the entry a name.');
    if (nameTaken(name, existing)) return setError(`The shared world already has an entry called ${name.trim()}.`);
    setBusy(true);
    setError(null);
    const failed = await onCreate({ name: name.trim(), type, where });
    setBusy(false);
    if (failed) setError(failed);
  }

  return (
    <form className="sw-panel" onSubmit={submit} aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>New shared entry</h2>
      <div className="sw-form-row">
        <label className="sw-field">
          <span>Name</span>
          <input type="text" value={name} maxLength={300} autoComplete="off" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="sw-field">
          <span>Type</span>
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {typeKeys.map((k) => (
              <option key={k} value={k}>
                {typeLabel(k, types).replace(/s$/, '')}
              </option>
            ))}
          </select>
        </label>
      </div>
      {universe && (
        <fieldset className="sw-where">
          <legend>Shared with</legend>
          <label>
            <input type="radio" name={`${id}-where`} value="series" checked={where === 'series'} onChange={() => setWhere('series')} /> This series
          </label>
          <label>
            <input type="radio" name={`${id}-where`} value="universe" checked={where === 'universe'} onChange={() => setWhere('universe')} /> {`The universe ${universe.title ?? universe.slug} (every series in it)`}
          </label>
        </fieldset>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="sw-buttons">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Adding…' : 'Add to the series'}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * Bring entries into the series: pick a book of the series, tick its own entries, move them. An entry whose name the series already uses is shown but
 * cannot be ticked. `injected` replaces the read of the picked book's entries (tests).
 */
function BringPanel({ books, seriesTitle, types, version, onMove, onCancel, injected }) {
  const id = useId();
  const [pick, setPick] = useState(books[0]?.id ?? '');
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState(() => new Set());
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const list = useRead(pick ? worldUrls(pick).entries : null, injected, `${pick}|${version}`);
  const groups = bringRows(list.data?.entries, types, query);
  const open = pickable(groups);
  const book = books.find((b) => b.id === pick);
  const toggle = (ids, on) =>
    setChosen((cur) => {
      const next = new Set(cur);
      for (const x of ids) {
        if (on) next.add(x);
        else next.delete(x);
      }
      return next;
    });
  const count = [...chosen].filter((x) => open.includes(x)).length;
  const everything = open.length > 0 && open.every((x) => chosen.has(x));

  async function confirm() {
    setBusy(true);
    setError(null);
    const failed = await onMove(pick, [...chosen].filter((x) => open.includes(x)));
    setBusy(false);
    setAsking(false);
    if (failed) setError(failed);
    else setChosen(new Set());
  }

  return (
    <section className="sw-panel" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Bring entries into the series</h2>
      <p className="secondary">Pick entries a book keeps to itself. Once moved, every book in the series sees them, with their pictures and links.</p>
      <div className="sw-form-row">
        <label className="sw-field">
          <span>From</span>
          <select
            value={pick}
            onChange={(e) => {
              setPick(e.target.value);
              setChosen(new Set());
              setAsking(false);
            }}
          >
            {books.map((b) => (
              <option key={b.id} value={b.id}>
                {b.number !== null ? `${b.number}. ` : ''}
                {b.title}
              </option>
            ))}
          </select>
        </label>
        <label className="sw-field sw-grow">
          <span>Find</span>
          <input type="search" value={query} placeholder="Name, alias or field" onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      {list.loading && <p className="muted">Loading…</p>}
      {list.error && <p className="muted">The entries of this book could not be loaded.</p>}
      {list.data && groups.length === 0 && <p className="muted">{query ? 'No entries match.' : `${book?.title ?? 'This book'} has no entries of its own.`}</p>}
      {groups.length > 0 && (
        <div className="sw-bring-list">
          {groups.map((g) => {
            const ids = g.entries.filter((e) => !e.taken).map((e) => e.id);
            const all = ids.length > 0 && ids.every((x) => chosen.has(x));
            return (
              <fieldset key={g.type ?? 'other'} className="sw-bring-group">
                <legend>
                  <label>
                    <input type="checkbox" checked={all} disabled={ids.length === 0} onChange={(e) => toggle(ids, e.target.checked)} /> {`${g.label} (${g.entries.length})`}
                  </label>
                </legend>
                <ul>
                  {g.entries.map((e) => (
                    <li key={e.id}>
                      <label className={e.taken ? 'muted' : undefined}>
                        <input type="checkbox" checked={chosen.has(e.id)} disabled={e.taken} onChange={(ev) => toggle([e.id], ev.target.checked)} /> {e.name ?? e.slug}
                        {e.taken && <span className="sw-note"> already shared</span>}
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            );
          })}
        </div>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {asking ? (
        <div className="sw-confirm" role="group" aria-label="Confirm the move">
          <p>{moveQuestion(count, book?.title ?? 'the book', seriesTitle)}</p>
          <div className="sw-buttons">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={confirm}>
              {busy ? 'Moving…' : 'Move'}
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => setAsking(false)}>
              Back
            </button>
          </div>
        </div>
      ) : (
        <div className="sw-buttons">
          <button type="button" className="btn btn-primary" disabled={count === 0} onClick={() => setAsking(true)}>
            {count === 0 ? 'Move into the series' : `Move ${count} into the series`}
          </button>
          <button type="button" className="btn" disabled={open.length === 0} onClick={() => toggle(open, !everything)}>
            {everything ? 'Clear' : 'Select all'}
          </button>
          <button type="button" className="btn" onClick={onCancel}>
            Close
          </button>
        </div>
      )}
    </section>
  );
}

/**
 * The page. Reads this book's Codex list (the shared entries are in it), its types and the series' books. `injected` ({ entries, types, plan, bring })
 * replaces the reads (tests); `readOnly` overrides the session's.
 * @param {{ bookId: string, search?: string, injected?: { entries?: any, types?: any, plan?: any, bring?: any, notes?: any }, readOnly?: boolean, initialPanel?: 'new' | 'bring' | 'note' | null, embedded?: boolean }} props
 */
export function SeriesWorld({ bookId, injected, readOnly: forced, initialPanel = null, embedded = false }) {
  // `embedded`: shown inside the Library (a series picked there): a section with an h2 title instead of the page's main, and no book is "this book"
  const Shell = embedded ? 'section' : 'main';
  const shellProps = embedded ? { 'aria-label': 'Series world' } : { id: 'main', tabIndex: -1 };
  const Title = embedded ? 'h2' : 'h1';
  const session = useSession();
  const readOnly = forced ?? abilities(session).readOnly;
  const navigate = useNavigate();
  const [version, setVersion] = useState(0);
  const [panel, setPanel] = useState(initialPanel);
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState(null);
  const urls = worldUrls(bookId);
  const list = useRead(urls.entries, injected?.entries, version);
  const typesRead = useRead(urls.types, injected?.types, version);
  const plan = useRead(urls.plan, injected?.plan, version);
  const notes = useRead(urls.notes, injected?.notes, version);
  const types = Array.isArray(typesRead.data) ? typesRead.data : [];
  const world = sharedWorld(list.data, types, query);
  const books = plan.data?.series ? bookRows(plan.data, embedded ? null : bookId) : [];
  const refresh = () => setVersion((n) => n + 1);

  if (list.loading && !list.data) {
    return (
      <Shell {...shellProps} className={embedded ? 'series-world sw-embedded' : 'page series-world'}>
        <Title>Series world</Title>
        <p className="muted">Loading…</p>
      </Shell>
    );
  }
  if (list.error || !list.data) {
    return (
      <Shell {...shellProps} className={embedded ? 'series-world sw-embedded' : 'page series-world'}>
        <Title>Series world</Title>
        <p role="alert" className="error">
          The shared world could not be loaded.
        </p>
      </Shell>
    );
  }
  if (!world.series) {
    return (
      <Shell {...shellProps} className={embedded ? 'series-world sw-embedded' : 'page series-world'}>
        <Title>Series world</Title>
        <p className="secondary">This book is not in a series. Put it in one from the Library (the book's menu, Move to series), and the characters, places and lore you share there will follow every book of the series.</p>
      </Shell>
    );
  }

  const seriesTitle = world.series.title ?? world.series.slug;
  const allShared = (list.data.entries ?? []).filter((e) => e.shared && !e.archived);

  async function create({ name, type, where }) {
    for (const r of newEntryRequests(bookId, { type, name, where })) {
      let res;
      try {
        res = await postJson(r.url, r.body);
      } catch {
        return explainWorldFailure(0, null, '');
      }
      if (!res.json?.ok) return explainWorldFailure(res.status, res.json, 'The entry could not be added.');
      const made = res.json.id ?? res.json.slug ?? null;
      if (made) {
        navigate(codexHref(bookId, { entry: made }));
        return null;
      }
    }
    setPanel(null);
    refresh();
    return null;
  }

  async function move(fromBook, ids) {
    const r = moveRequest(fromBook, ids);
    let res;
    try {
      res = await postJson(r.url, r.body);
    } catch {
      return explainWorldFailure(0, null, '');
    }
    if (!res.json?.ok) return explainWorldFailure(res.status, res.json, 'The entries could not be moved.');
    setNotice(moveResult(res.json));
    refresh();
    return null;
  }

  const empty = world.counts.series === 0 && world.counts.universe === 0;
  return (
    <Shell {...shellProps} className={embedded ? 'series-world sw-embedded' : 'page series-world'} data-book={bookId}>
      <header className="sw-head">
        <p className="sw-kicker">Series world</p>
        <Title className="sw-title">{seriesTitle}</Title>
        <p className="secondary">
          Everything that belongs to the whole series rather than one book: notes about the series, and the characters, places and lore every book shares. Each book sees the shared entries in its Codex, and a change here reaches all of them.
        </p>
        {books.length > 0 && (
          <ol className="sw-books" aria-label="Books in this series">
            {books.map((b) => (
              <li key={b.id} aria-current={b.current ? 'true' : undefined}>
                <Link to={tabHref(b.id, 'codex')}>
                  {b.number !== null ? `${b.number}. ` : ''}
                  {b.title}
                </Link>
              </li>
            ))}
          </ol>
        )}
        <div className="sw-toolbar">
          <label className="sw-field sw-grow">
            <span className="sr-only">Find in the shared world</span>
            <input type="search" value={query} placeholder="Find a character, place or lore" onChange={(e) => setQuery(e.target.value)} />
          </label>
          {!readOnly && (
            <>
              <button type="button" className="btn btn-primary" aria-expanded={panel === 'new'} onClick={() => setPanel(panel === 'new' ? null : 'new')}>
                New shared entry
              </button>
              <button type="button" className="btn" aria-expanded={panel === 'bring'} onClick={() => setPanel(panel === 'bring' ? null : 'bring')}>
                Bring in from a book…
              </button>
            </>
          )}
        </div>
      </header>

      {notice && (
        <div role="status" className="sw-notice">
          <p>{notice.text}</p>
          {notice.skipped.length > 0 && (
            <ul>
              {notice.skipped.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {panel === 'new' && !readOnly && <NewSharedForm types={types} universe={world.universe} existing={allShared} onCreate={create} onCancel={() => setPanel(null)} />}
      {panel === 'bring' && !readOnly && books.length > 0 && (
        <BringPanel books={books} seriesTitle={seriesTitle} types={types} version={version} onMove={move} onCancel={() => setPanel(null)} injected={injected?.bring} />
      )}

      <SeriesNotes
        bookId={bookId}
        state={notes}
        readOnly={readOnly}
        onChanged={refresh}
        initialWriting={initialPanel === 'note'}
        resolve={(ref) => {
          const e = allShared.find((x) => x.slug === ref || x.id === ref);
          return e ? { id: e.id, name: e.name } : null;
        }}
        entryHref={(id) => codexHref(bookId, { entry: id })}
      />

      <section className="sw-layer" aria-labelledby="sw-series-h">
        <h2 id="sw-series-h">
          {`Shared across ${seriesTitle}`} <span className="sf-count">{world.counts.series}</span>
        </h2>
        {empty ? (
          <p className="muted">{EMPTY_WORLD}</p>
        ) : world.seriesGroups.length === 0 ? (
          <p className="muted">{query ? 'Nothing here matches.' : 'Nothing is shared with this series alone.'}</p>
        ) : (
          <Groups bookId={bookId} groups={world.seriesGroups} types={types} label={seriesTitle} />
        )}
      </section>

      {world.universe && (
        <section className="sw-layer" aria-labelledby="sw-universe-h">
          <h2 id="sw-universe-h">
            {`From the universe ${world.universe.title ?? world.universe.slug}`} <span className="sf-count">{world.counts.universe}</span>
          </h2>
          <p className="secondary">Shared by every series in this universe.</p>
          {world.universeGroups.length === 0 ? (
            <p className="muted">{query ? 'Nothing here matches.' : 'The universe has no entries yet.'}</p>
          ) : (
            <Groups bookId={bookId} groups={world.universeGroups} types={types} label={world.universe.title ?? world.universe.slug} />
          )}
        </section>
      )}
    </Shell>
  );
}
