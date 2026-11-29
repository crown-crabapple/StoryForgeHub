import { countWords } from '../editor/wordcount.js';
import { SaveStatusView } from '../shell/SaveStatus.jsx';
import { deriveSave } from '../shell/save-state.js';
import { useWrites } from '../shell/writes.jsx';
import { useStatus } from '../status.jsx';
import { goalPercent, signed } from './goal.js';
import { useWriting } from './WritingContext.jsx';

const fmt = (n) => Number(n).toLocaleString('en-US');

/**
 * The writing state, in one quiet line just above the text: is it saved, how long is this scene, what this session added, and today's goal
 * (a small bar; it turns to the "done" colour once the goal is met). Colour is never the only signal: every part has words.
 * The save part is not a live region (the top bar's indicator already announces saves), so nothing is read out twice.
 * @param {{ bookId: string, sceneWords?: number | null, sceneTitle?: string | null, totals?: string | null }} props
 *   `sceneWords`: the open scene's saved count; the live text of the scene under the cursor replaces it as you type.
 *   `totals`: a ready line ("Scene 2 · 40 words · 120 (chapter) · 4,000 (manuscript)") drawn instead of the Scene item.
 */
export function WritingStrip({ bookId, sceneWords = null, sceneTitle = null, totals = null }) {
  const { writes, editor } = useWrites();
  const { status } = useStatus();
  const { activity, session, liveBody } = useWriting();
  const lastReconciledAt = status?.books?.find((b) => b.book_id === bookId)?.last_reconciled_at ?? null;
  const save = deriveSave({ bookId, writes, lastReconciledAt, editor });
  const words = typeof liveBody === 'string' ? countWords(liveBody) : sceneWords;
  const goal = activity?.goal ?? null;
  const today = activity?.today?.net ?? 0;
  const percent = goalPercent(today, goal);
  return (
    <div className="writing-strip" role="group" aria-label="Writing status">
      <SaveStatusView view={save} live={false} />
      {totals ? (
        <span className="writing-strip-item sf-totals">{totals}</span>
      ) : words !== null ? (
        <span className="writing-strip-item" title={sceneTitle ? `Words in "${sceneTitle}"` : 'Words in this scene'}>
          <span className="writing-strip-label">Scene</span> {fmt(words)} {words === 1 ? 'word' : 'words'}
        </span>
      ) : null}
      <span className="writing-strip-item">
        <span className="writing-strip-label">Session</span> {signed(session.net)}
      </span>
      {goal ? (
        <span className="writing-strip-item writing-strip-goal" data-done={percent >= 100 ? 'true' : 'false'}>
          <span className="writing-strip-label">Today</span> {fmt(today)} / {fmt(goal)}
          <span
            className="strip-bar"
            role="progressbar"
            aria-label="Today's words against the daily goal"
            aria-valuemin={0}
            aria-valuemax={goal}
            aria-valuenow={Math.max(0, Math.min(goal, today))}
            aria-valuetext={`${today} of ${goal} words${percent >= 100 ? ', goal met' : ''}`}
          >
            <span className="strip-bar-fill" style={{ width: `${percent}%` }} />
          </span>
          {percent >= 100 && <span className="writing-strip-done">Goal met</span>}
        </span>
      ) : (
        <span className="writing-strip-item">
          <span className="writing-strip-label">Today</span> {fmt(today)} {today === 1 ? 'word' : 'words'}
        </span>
      )}
    </div>
  );
}
