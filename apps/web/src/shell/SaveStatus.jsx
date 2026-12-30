import { useStatus } from '../status.jsx';
import { AlertIcon, CheckIcon, DotIcon, LockIcon, SpinnerIcon } from './icons.jsx';
import { deriveSave } from './save-state.js';
import { useWrites } from './writes.jsx';

const formatTime = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** The indicator itself: icon and words, never colour alone. `live` false: not a live region (a second copy of the indicator, such as the writing strip's).
 * @param {{ view: import('./save-state.js').SaveView, live?: boolean, compact?: boolean }} props */
export function SaveStatusView({ view, live = true, compact = false }) {
  let icon = <CheckIcon />;
  let text;
  switch (view.kind) {
    case 'saving':
      icon = <SpinnerIcon />;
      text = 'Saving…';
      break;
    case 'conflict':
      icon = <AlertIcon />;
      text = "Can't save — file changed outside";
      break;
    case 'dirty':
      icon = <DotIcon />;
      text = 'Unsaved changes';
      break;
    case 'offline':
      icon = <AlertIcon />;
      text = "Can't reach Larry — retrying";
      break;
    case 'changed-outside':
      icon = <AlertIcon />;
      text = 'Changed outside — choose what to keep';
      break;
    case 'error':
      icon = <AlertIcon />;
      text = "Couldn't save this scene";
      break;
    case 'readonly':
      icon = <LockIcon />;
      text = 'Read-only';
      break;
    case 'saved':
      text = compact ? 'Saved' : `Saved ${formatTime(view.at)}`;
      break;
    default:
      icon = <SpinnerIcon />;
      text = 'Checking…';
  }
  return (
    <span role={live ? 'status' : undefined} className="save-status" data-state={view.kind}>
      {icon}
      <span>{text}</span>
    </span>
  );
}

/** Connected indicator: writes made here plus the book's last reconcile time from /api/status. */
export function SaveStatus({ bookId, compact = false }) {
  const { status } = useStatus();
  const { writes, editor } = useWrites();
  const lastReconciledAt = status?.books?.find((b) => b.book_id === bookId)?.last_reconciled_at ?? null;
  return <SaveStatusView compact={compact} view={deriveSave({ bookId: bookId ?? null, writes, lastReconciledAt, editor })} />;
}
