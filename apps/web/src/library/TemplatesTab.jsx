import { useApi } from '../api.js';
import { NO_LIBRARY_TEMPLATES, templateRows } from './templates-model.js';

function Group({ id, heading, rows, empty, onNewBook }) {
  return (
    <section aria-labelledby={id} className="lp-templates-group">
      <h3 id={id} className="lp-templates-heading">
        {heading}
      </h3>
      {rows.length === 0 ? (
        <p className="secondary">{empty}</p>
      ) : (
        <ul className="lp-templates-list">
          {rows.map((r) => (
            <li key={r.key} className="lp-template-row" data-source={r.source}>
              <div className="lp-template-text">
                <strong>
                  {r.title}
                  <span className="template-source"> {r.tag}</span>
                  {r.replacesBuiltin && <span className="template-source"> Replaces built-in</span>}
                </strong>
                {r.description !== '' && <span className="secondary">{r.description}</span>}
                <span className="muted">Keeps {r.keeps}</span>
              </div>
              <button type="button" className="btn" aria-label={`New book from template ${r.title}`} onClick={() => onNewBook(r.key)}>
                New book from template
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The Templates tab's content: the built-in templates and the library's own, each with "New book from template".
 * Presentational: the list arrives by props.
 * @param {{ templates: any[] | null, error?: string | null, loading?: boolean, onNewBook: (templateKey: string) => void }} props
 */
export function TemplatesView({ templates, error = null, loading = false, onNewBook }) {
  const rows = templateRows(templates);
  return (
    <section className="sf-card lp-library" aria-labelledby="templates-heading">
      <div className="sf-card-head lp-library-head">
        <h2 id="templates-heading" className="sf-card-title">
          Templates
        </h2>
        {templates && <span className="sf-count">{rows.length}</span>}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {loading && !templates && !error && (
        <p role="status" className="muted">
          Loading&hellip;
        </p>
      )}
      {templates && (
        <>
          <Group id="templates-builtin" heading="Built-in" rows={rows.filter((r) => r.source === 'builtin')} empty="No built-in templates." onNewBook={onNewBook} />
          <Group id="templates-library" heading="Library" rows={rows.filter((r) => r.source === 'library')} empty={NO_LIBRARY_TEMPLATES} onNewBook={onNewBook} />
        </>
      )}
    </section>
  );
}

/** The Templates tab, loading the list from /api/templates. @param {{ onNewBook: (templateKey: string) => void }} props */
export function TemplatesTab({ onNewBook }) {
  const { data, error, loading } = useApi('/api/templates');
  return <TemplatesView templates={data} error={error} loading={loading} onNewBook={onNewBook} />;
}
