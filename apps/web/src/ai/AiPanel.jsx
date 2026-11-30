// The AI workshop chat panel (right side). Preview shows the exact request; Send sends exactly that; the reply is shown as Markdown through the same safe
// renderer as notes and is never written to the book.
import { useState } from 'react';
import { useApi } from '../api.js';
import { NoteProse } from '../notes/NoteProse.jsx';
import { FilePicker } from './FilePicker.jsx';
import { hostOf } from './model.js';
import { refStrings, roleOptions } from './p5-model.js';
import { ContextChips, FindingsList, RolePicker, RunsTable, TaskSelect } from './p5-parts.jsx';
import { CloudConfirm, ContextPreview, LocalityBadge, StreamingReply, TokensLine } from './parts.jsx';
import { aiUrl } from './requests.js';
import { useExchange } from './useExchange.js';

/**
 * @param {{ book: any, active: any, records: boolean, scene: { id: string, title: string, path: string } | null, onClose: () => void, embedded?: boolean }} props
 *   `embedded`: part of a page (the AI Workspace), not a side panel: no Close button, a level-3 heading
 */
export function AiPanel({ book, active, records, scene, onClose, embedded = false }) {
  const ex = useExchange(book.id);
  const [files, setFiles] = useState(/** @type {{ path: string, title: string }[]} */ (scene ? [{ path: scene.path, title: scene.title }] : []));
  const [instruction, setInstruction] = useState('');
  const [includeContext, setIncludeContext] = useState(false);
  const [task, setTask] = useState('chat');
  const [role, setRole] = useState('');
  const [chips, setChips] = useState(/** @type {import('./p5-model.js').Chip[]} */ ([]));
  const [runsKey, setRunsKey] = useState(0);
  // AiPanel is only drawn with an active provider; the two reads below are the panel's own and never happen without one
  const { data: library } = useApi(active ? '/api/prompts' : null);
  const roles = roleOptions(library);
  const { data: runsData, error: runsError } = useApi(active ? aiUrl.runs(book.id) : null, String(runsKey));
  const afterSend = async (p) => {
    await p;
    setRunsKey((n) => n + 1);
  };

  // the open scene is preselected (and follows the author to another scene): state is adjusted while rendering, when the scene changes
  const sceneKey = `${scene?.id ?? ''}|${scene?.path ?? ''}`;
  const [forScene, setForScene] = useState(sceneKey);
  if (forScene !== sceneKey) {
    setForScene(sceneKey);
    setFiles(scene ? [{ path: scene.path, title: scene.title }] : []);
    ex.reset();
  }

  const edit = (fn) => {
    fn();
    ex.reset();
  };
  const canPreview = instruction.trim() !== '' && !ex.busy;
  const host = hostOf(active.baseUrl);

  return (
    <aside className={embedded ? 'ai-panel ai-panel-embedded' : 'ai-panel'} aria-label="AI workshop">
      <header className="ai-panel-head">
        {embedded ? <h3>AI workshop</h3> : <h2>AI workshop</h2>}
        {!embedded && (
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        )}
      </header>
      <p className="ai-provider">
        <LocalityBadge locality={active.locality} host={host} /> {active.name} · {active.model}
      </p>
      <p className="muted">Nothing leaves your computer until you click Send. Replies are shown here only; nothing is written to your book.</p>

      <section aria-label="Context files">
        <h3>Context</h3>
        {files.length === 0 ? (
          <p className="muted">{chips.length === 0 ? 'No files. The model will see only your instruction.' : 'No files picked. The story objects below are added.'}</p>
        ) : (
          <ul className="ai-chosen">
            {files.map((f) => (
              <li key={f.path}>
                <span>{f.title || f.path}</span>{' '}
                <button type="button" className="btn" aria-label={`Remove ${f.title || f.path}`} onClick={() => edit(() => setFiles((all) => all.filter((x) => x.path !== f.path)))}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <FilePicker book={book} chosen={files.map((f) => f.path)} onAdd={(f) => edit(() => setFiles((all) => [...all, f]))} />
        <ContextChips bookId={book.id} chips={chips} onChange={(next) => edit(() => setChips(next))} />
      </section>

      <TaskSelect id="ai-task" value={task} onChange={(v) => edit(() => setTask(v))} />
      <RolePicker id="ai-role" roles={roles} value={role} onChange={(v) => edit(() => setRole(v))} />

      <div className="ai-field">
        <label className="ai-label" htmlFor="ai-instruction">
          Instruction
        </label>
        <textarea id="ai-instruction" rows={4} value={instruction} onChange={(e) => edit(() => setInstruction(e.target.value))} placeholder="Ask about this scene, or for ideas" />
      </div>

      <div className="ai-actions">
        <button type="button" className="btn" disabled={!canPreview} onClick={() => ex.preview({ task, files: files.map((f) => f.path), ...(chips.length > 0 ? { refs: refStrings(chips) } : {}), ...(role ? { role } : {}), instruction })}>
          Preview context
        </button>
        <button type="button" className="btn btn-primary" disabled={!ex.pkg || ex.busy} onClick={() => afterSend(ex.send({ includeContext }))}>
          Send
        </button>
      </div>
      {records && (
        <label className="ai-check">
          <input type="checkbox" checked={includeContext} onChange={(e) => setIncludeContext(e.target.checked)} /> Include the full context in the saved record
        </label>
      )}
      {ex.busy && !ex.streaming && <p role="status">Working…</p>}
      {ex.error && (
        <p role="alert" className="form-error">
          {ex.error}
        </p>
      )}
      {ex.pkg && <ContextPreview pkg={ex.pkg} />}
      <div className="ai-live" aria-live="polite" aria-busy={ex.busy ? 'true' : 'false'}>
        {ex.streaming && <StreamingReply text={ex.streamText} onCancel={() => afterSend(ex.cancel())} />}
        {ex.result && (
          <section className="ai-reply" aria-label="Reply">
            <h3>{ex.result.findings ? 'Review' : 'Reply'}</h3>
            {ex.result.findings ? <FindingsList bookId={book.id} result={ex.result} refs={ex.pkg?.refs ?? []} /> : <NoteProse source={ex.result.reply} notePath="" bookId={book.id} />}
            <TokensLine tokens={ex.result.tokens} />
            {ex.result.record && <p className="muted">Saved as {ex.result.record.path}</p>}
          </section>
        )}
      </div>
      <details className="ai-runs-box">
        <summary>Recent runs</summary>
        {runsError ? <p role="alert" className="form-error">The list of recent runs could not be read. Asking the AI still works.</p> : <RunsTable runs={runsData?.runs ?? []} />}
      </details>
      {ex.pendingCloud && ex.pkg && (
        <CloudConfirm bookId={book.id} host={host} tokens={ex.pkg.tokens.estimate} onConfirm={() => afterSend(ex.confirmCloud({ includeContext }))} onCancel={ex.cancelCloud} />
      )}
    </aside>
  );
}
