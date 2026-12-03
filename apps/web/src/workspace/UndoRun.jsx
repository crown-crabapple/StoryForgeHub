// "Undo this run" (ADR 0017): the confirm that says what will be undone, then the result. Presentational: `onUndo` sends the request and resolves with `{ status, json }`.
import { useState } from 'react';
import { Dialog } from '../shell/Dialog.jsx';
import { undoRun } from './studio-model.js';

/**
 * @param {{ run: { id: string, stage?: string, when?: string }, onUndo: (runId: string) => Promise<{ status: number, json: any }>, onClose: () => void }} props
 */
export function UndoRunDialog({ run, onUndo, onClose }) {
  const [phase, setPhase] = useState(/** @type {'confirm' | 'busy' | 'done'} */ ('confirm'));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [lines, setLines] = useState(/** @type {string[]} */ ([]));
  const which = [run.stage, run.when].filter(Boolean).join(', ');
  async function confirm() {
    setPhase('busy');
    setError(null);
    const r = await undoRun(onUndo, run.id);
    if (r.ok) {
      setLines(r.lines);
      setPhase('done');
    } else {
      setError(r.error);
      setPhase('confirm');
    }
  }
  return (
    <Dialog label="Undo this run" onClose={onClose} className="aw-confirm">
      <h2>Undo this run?</h2>
      {phase === 'done' ? (
        <div className="aw-undo-result" role="status">
          {lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
      ) : (
        <>
          <p>
            This undoes what the Story Engine made or changed in this run{which ? ` (${which})` : ''}, newest first. It stops at anything you have edited since, and keeps that and everything older. Chapters and scenes it made are left for you to
            archive.
          </p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </>
      )}
      <div className="dialog-actions">
        {phase === 'done' ? (
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Close
          </button>
        ) : (
          <>
            <button type="button" className="btn" onClick={onClose} disabled={phase === 'busy'}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={confirm} disabled={phase === 'busy'}>
              {phase === 'busy' ? 'Undoing...' : 'Undo this run'}
            </button>
          </>
        )}
      </div>
    </Dialog>
  );
}
