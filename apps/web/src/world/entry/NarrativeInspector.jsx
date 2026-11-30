import { useState } from 'react';
import { useApi } from '../../api.js';
import { continuityHref, SEVERITY_LABEL } from '../../continuity/model.js';
import { continuityUrl } from '../../continuity/requests.js';
import { EntryPortrait } from '../../platform/EntryPortrait.jsx';
import { refHref } from '../../platform/ref-href.js';
import { useSelection } from '../../platform/selection.js';
import { useModule } from '../../prefs/PrefsContext.jsx';
import { Link } from '../../router.jsx';
import { StatusChip } from '../../codex/CodexCard.jsx';
import { sceneHref } from '../../codex/model.js';
import { CanonChip } from './CanonChip.jsx';
import { APPEARS_SHOWN, appearsIn, capItems, findingsForEntry, outlinkGroups, relatedScenes, typeLine } from './entry-model.js';

function Section({ title, count = null, children }) {
  return (
    <section className="sf-card narrative-section">
      <div className="sf-card-head">
        <h3 className="sf-card-title">{title}</h3>
        {count !== null && <span className="sf-count">{count}</span>}
      </div>
      {children}
    </section>
  );
}

/**
 * The narrative inspector, presentational: the entry's mini header, then "Appears in", "Continuity concerns", "Related world objects" and "Related scenes".
 * A section with no data is left out. `findings` is null when the continuity module is off or has not answered.
 * @param {{ bookId: string, entry: any, types?: any[], chapters?: any[], entries?: any[], findings?: any[] | null, outlinks?: any[] | null, currentSceneId?: string | null, onEdit?: () => void }} props
 */
export function NarrativeInspectorView({ bookId, entry, types = [], chapters = [], entries = [], findings = null, outlinks = null, currentSceneId = null, onEdit }) {
  const [all, setAll] = useState(false);
  const appears = appearsIn(entry, chapters);
  const { shown, more } = capItems(appears, all, APPEARS_SHOWN);
  const scenes = relatedScenes(appears, currentSceneId);
  const groups = outlinkGroups(outlinks, entries, types);
  const concerns = findings ?? [];
  return (
    <div className="narrative-inspector">
      <div className="sf-card narrative-mini">
        <span aria-hidden="true">
          <EntryPortrait bookId={bookId} entry={entry} size={44} />
        </span>
        <div className="narrative-mini-id">
          <strong className="narrative-mini-name">{entry.name}</strong>
          <span className="narrative-mini-chips">
            <span className="sf-chip">{typeLine(entry, types)}</span>
            {(entry.status || entry.archived) && <StatusChip entry={entry} />}
            <CanonChip level={entry.canon_level} />
          </span>
        </div>
        {onEdit && (
          <button type="button" className="btn btn-small" onClick={onEdit}>
            Edit
          </button>
        )}
      </div>

      {appears.length > 0 && (
        <Section title="Appears in" count={appears.length}>
          <ul className="narrative-list">
            {shown.map((r) => (
              <li key={r.scene_id}>
                <Link to={sceneHref(bookId, r.scene_id)}>{r.title}</Link>
                {r.chapterLabel && <span className="sf-card-meta"> · {r.chapterLabel}</span>}
                {!r.explicit && <span className="tag">mentioned</span>}
              </li>
            ))}
          </ul>
          {(more > 0 || all) && appears.length > APPEARS_SHOWN && (
            <button type="button" className="btn btn-small" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all (${appears.length})`}
            </button>
          )}
        </Section>
      )}

      {concerns.length > 0 && (
        <Section title="Continuity concerns" count={concerns.length}>
          <ul className="narrative-list">
            {concerns.map((f) => (
              <li key={f.fingerprint ?? f.title}>
                <Link to={continuityHref(bookId, { finding: f.fingerprint })}>{f.title}</Link>
                <span className="sf-card-meta"> · {SEVERITY_LABEL[f.severity] ?? f.severity}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {groups.length > 0 && (
        <Section title="Related world objects">
          {groups.map((g) => (
            <div key={g.key} className="narrative-group">
              <h4 className="sf-card-meta">{g.label}</h4>
              <ul className="narrative-list">
                {g.items.map((it) => {
                  const href = refHref({ kind: it.kind, bookId, id: it.id });
                  return <li key={it.id}>{href ? <Link to={href}>{it.title}</Link> : it.title}</li>;
                })}
              </ul>
            </div>
          ))}
        </Section>
      )}

      {scenes.length > 0 && (
        <Section title="Related scenes" count={scenes.length}>
          <ul className="narrative-list">
            {scenes.map((s) => (
              <li key={s.scene_id} className={s.current ? 'sf-active narrative-scene' : 'narrative-scene'} aria-current={s.current ? 'true' : undefined}>
                <span aria-hidden="true">✓ </span>
                <Link to={sceneHref(bookId, s.scene_id)}>{s.title}</Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

/**
 * The narrative inspector with its data: the entry's own `appears_in` (Appears in, Related scenes), GET /continuity (Continuity concerns, only while the continuity module is on),
 * GET /outlinks/:id (Related world objects). The open scene, when the address selects one, is marked in Related scenes.
 * @param {{ bookId: string, entry: any, types?: any[], chapters?: any[], entries?: any[], version?: string, onEdit?: () => void }} props
 */
export function NarrativeInspector({ bookId, entry, types = [], chapters = [], entries = [], version = '', onEdit }) {
  const continuityOn = useModule('continuity');
  const selection = useSelection();
  const continuity = useApi(continuityOn ? continuityUrl(bookId) : null, version);
  const outlinks = useApi(`/api/books/${encodeURIComponent(bookId)}/outlinks/${encodeURIComponent(entry.id)}`, version);
  const findings = continuityOn && continuity.data ? findingsForEntry(continuity.data, entry.id) : null;
  return (
    <NarrativeInspectorView
      bookId={bookId}
      entry={entry}
      types={types}
      chapters={chapters}
      entries={entries}
      findings={findings}
      outlinks={Array.isArray(outlinks.data) ? outlinks.data : null}
      currentSceneId={selection?.kind === 'scene' ? selection.id : null}
      onEdit={onEdit}
    />
  );
}
