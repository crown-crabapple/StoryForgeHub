// The export history card of the Publishing studio: the newest exports of this book (time, edition, format, file, size, outcome). Presentational.
import { Card } from '../studio/Parts.jsx';
import { historyRows } from './model.js';

/**
 * @param {{ state: 'loading' | 'ready' | 'damaged' | 'error', rows: any[], editions?: any[] }} props
 */
export function ExportHistoryCard({ state, rows, editions = [] }) {
  const list = historyRows(rows, editions, 20);
  return (
    <Card title="Export history" id="studio-export-history">
      {state === 'loading' ? (
        <p role="status" className="secondary">
          Loading&hellip;
        </p>
      ) : state === 'damaged' ? (
        <p role="alert" className="field-error">
          Export history cannot be read
        </p>
      ) : state === 'error' ? (
        <p role="alert" className="field-error">
          The export history could not be loaded.
        </p>
      ) : list.length === 0 ? (
        <p className="secondary">No exports yet</p>
      ) : (
        <table className="edition-history">
          <caption className="sr-only">The last exports of this book, newest first</caption>
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Edition</th>
              <th scope="col">Format</th>
              <th scope="col">File</th>
              <th scope="col">Size</th>
              <th scope="col">Outcome</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.key} data-outcome={r.outcomeKey}>
                <td>{r.when}</td>
                <td>{r.edition}</td>
                <td>{r.format}</td>
                <td>{r.filename}</td>
                <td>{r.size}</td>
                <td>{r.outcome}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
