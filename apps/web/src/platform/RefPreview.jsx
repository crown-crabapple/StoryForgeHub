import { refKey } from '@storyforge/format/story-ref';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from '../router.jsx';
import { kindLabel, placeCard, previewFacts } from './ref-preview-model.js';
import { refHref } from './ref-href.js';
import { useRefSummaries } from './use-refs.js';

export const HOVER_DELAY_MS = 300;
/** How long the card stays after the pointer leaves, so it can move onto the card (WCAG 1.4.13). */
export const HIDE_DELAY_MS = 250;

/**
 * The content of a preview card: title, kind, a few facts and the summary, all as text (React escapes it; nothing from the server is ever markup).
 * A missing or archived object says so in plain words.
 * @param {{ target: { kind: string, bookId: string, id: string }, summary: any, fallbackTitle?: string }} props
 */
export function RefCardBody({ target, summary, fallbackTitle = '' }) {
  if (summary === 'loading' || summary === undefined) {
    return (
      <span className="ref-card-state" role="status">
        Loading…
      </span>
    );
  }
  if (summary.state === 'missing') {
    return (
      <>
        <span className="ref-card-kind">{kindLabel(target.kind)}</span>
        <span className="ref-card-title">{fallbackTitle || 'Not available'}</span>
        <span className="ref-card-note">This item is missing, or you do not have access to it.</span>
      </>
    );
  }
  const facts = previewFacts(summary);
  const text = typeof summary.summary === 'string' ? summary.summary : '';
  return (
    <>
      <span className="ref-card-kind">{kindLabel(summary.kind ?? target.kind)}</span>
      <span className="ref-card-title">{typeof summary.title === 'string' && summary.title !== '' ? summary.title : fallbackTitle || 'Untitled'}</span>
      {summary.state === 'archived' && <span className="ref-card-note">This item is archived.</span>}
      {facts.length > 0 && (
        <dl className="ref-card-facts">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {text !== '' && <span className="ref-card-summary">{text}</span>}
    </>
  );
}

/** The card for a ref, loaded through the shared summary cache. Rendered only while it is shown. */
function RefCardLoader({ target, fallbackTitle, onLayout }) {
  const summaries = useRefSummaries(target.bookId, [target]);
  const summary = summaries.get(refKey(target));
  useEffect(() => {
    onLayout();
  }, [summary, onLayout]);
  return <RefCardBody target={target} summary={summary} fallbackTitle={fallbackTitle} />;
}

/**
 * A link to an object with a preview card: hover for 300 ms or keyboard focus shows it; mouseleave, blur, Escape or scrolling hides it.
 * A real Link to the object's page (plain text when the kind has no page or the object is missing). The card is `role="tooltip"`, named by aria-describedby, and never takes focus.
 * (The ref is `target` because `ref` is reserved by React.)
 * @param {{ target: { kind: string, bookId: string, id: string }, label: string, missing?: boolean, className?: string }} props
 */
export function RefLink({ target, label, missing = false, className = '' }) {
  const tipId = useId();
  const href = missing ? null : refHref(target);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(/** @type {{ top: number, left: number } | null} */ (null));
  const wrap = useRef(/** @type {HTMLDivElement | null} */ (null));
  const card = useRef(/** @type {HTMLDivElement | null} */ (null));
  const timer = useRef(/** @type {any} */ (null));

  const cancel = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  const hide = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    setOpen(false);
    setPos(null);
  }, []);
  const layout = useCallback(() => {
    const a = wrap.current?.querySelector('.ref-link-anchor')?.getBoundingClientRect();
    const c = card.current?.getBoundingClientRect();
    if (!a || !c) return;
    setPos(placeCard(a, { width: c.width, height: c.height }, { width: window.innerWidth, height: window.innerHeight }));
  }, []);
  useEffect(() => cancel, []);
  useEffect(() => {
    if (!open) return undefined;
    layout();
    // WCAG 1.4.13: a card shown by hover can be dismissed with Escape without moving the pointer or the focus
    const onEscape = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === 'Escape') hide();
    };
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    document.addEventListener('keydown', onEscape);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
      document.removeEventListener('keydown', onEscape);
    };
  }, [open, layout, hide]);

  const showSoon = () => {
    if (missing) return;
    cancel();
    if (open) return; // the pointer came back (onto the link or the card): keep it open
    timer.current = setTimeout(() => setOpen(true), HOVER_DELAY_MS);
  };
  // WCAG 1.4.13 (hoverable): leaving starts a short delay, so the pointer can cross the gap onto the card, which is inside this element
  const hideSoon = () => {
    cancel();
    timer.current = setTimeout(hide, HIDE_DELAY_MS);
  };
  const onKeyDown = (/** @type {import('react').KeyboardEvent} */ e) => {
    if (e.key === 'Escape' && open) {
      e.stopPropagation();
      hide();
    }
  };

  return (
    <div ref={wrap} className={`ref-link ${className}`.trim()} onMouseEnter={showSoon} onMouseLeave={hideSoon} onFocus={() => !missing && (cancel(), setOpen(true))} onBlur={hide} onKeyDown={onKeyDown}>
      {href ? (
        <Link to={href} className="ref-link-anchor explorer-link" aria-describedby={tipId}>
          {label}
        </Link>
      ) : (
        <span className="ref-link-anchor ref-link-plain">{label}</span>
      )}
      <div ref={card} id={tipId} role="tooltip" className="ref-card" hidden={!open} style={open ? (pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }) : undefined}>
        {open && <RefCardLoader target={target} fallbackTitle={label} onLayout={layout} />}
      </div>
    </div>
  );
}
