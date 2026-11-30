// Project Home: the Project Inspector (the studio's right region): attention summary, needs-attention rows, project health, key links.
import { EntryPortrait } from '../platform/EntryPortrait.jsx';
import { RefLink } from '../platform/RefPreview.jsx';
import { ShellInspector } from '../platform/regions.jsx';
import { Link } from '../router.jsx';
import { CheckIcon, LinkIcon, WarnIcon } from './parts.jsx';

/**
 * @param {{ attention: { rows: any[], total: number, summary: string }, health: { key: string, ok: boolean, text: string }[], pins: { target: any, label: string }[], bookId: string }} props
 */
export function HomeInspector({ attention, health, pins, bookId }) {
  return (
    <ShellInspector label="Project inspector">
      <div className="home-inspector">
        <h2 className="home-insp-title">Project Inspector</h2>
        <section className="home-insp-sec" aria-labelledby="home-insp-attn">
          <h3 id="home-insp-attn" className="home-insp-h">
            Attention summary <span className="sf-count">{attention.total}</span>
          </h3>
          <p className="home-note">{attention.summary}</p>
        </section>
        <section className="home-insp-sec" aria-labelledby="home-insp-needs">
          <h3 id="home-insp-needs" className="home-insp-h">
            Needs attention
          </h3>
          {attention.rows.length === 0 ? (
            <p className="home-note">Nothing right now.</p>
          ) : (
            <ul className="home-list">
              {attention.rows.map((r) => (
                <li key={r.key}>
                  <Link to={r.href}>{r.label}</Link>
                  <span className="sf-count" title={r.detail ?? undefined}>
                    {r.count}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="home-insp-sec" aria-labelledby="home-insp-health">
          <h3 id="home-insp-health" className="home-insp-h">
            Project health
          </h3>
          {health.length === 0 ? (
            <p className="home-note">Not available.</p>
          ) : (
            <ul className="home-health">
              {health.map((l) => (
                <li key={l.key} className={l.ok ? 'is-ok' : 'is-warn'}>
                  {l.ok ? <CheckIcon /> : <WarnIcon />}
                  <span>
                    <span className="home-sr">{l.ok ? 'OK: ' : 'Warning: '}</span>
                    {l.text}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="home-insp-sec" aria-labelledby="home-insp-links">
          <h3 id="home-insp-links" className="home-insp-h">
            Key links
          </h3>
          {pins.length === 0 ? (
            <p className="home-note">Nothing pinned yet.</p>
          ) : (
            <ul className="home-list home-links">
              {pins.map((p) => (
                <li key={`${p.target.kind}:${p.target.id}`}>
                  {p.target.kind === 'entry' ? <EntryPortrait bookId={bookId} entry={{ id: p.target.id, name: p.label }} size={24} /> : <LinkIcon />}
                  <RefLink target={p.target} label={p.label} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </ShellInspector>
  );
}
