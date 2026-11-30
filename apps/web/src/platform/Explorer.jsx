import { Link } from '../router.jsx';
import { BasketSection, PinnedSection, ProgressFooter } from './Collections.jsx';
import { ContributionBoundary } from './ContributionBoundary.jsx';
import { EXPLORER_ID } from './ids.js';
import { viewHref, visibleViews } from './mode-registry.js';
import { panelRegistry } from './panels.js';
import { ProjectCard } from './ProjectCard.jsx';

export const RECENT_SHOWN = 5;

/** This book's recent locations, newest first, at most RECENT_SHOWN. @param {any} workspace @param {string} bookId */
export function recentFor(workspace, bookId) {
  return (workspace?.recent ?? [])
    .filter((r) => r.bookId === bookId)
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT_SHOWN);
}

/**
 * The project explorer: the book, the views of the current mode, recent places, and panels other features contribute.
 * `slotRef` (the studio shell): a ref callback for the stable element after the explorer's own sections where pages put their explorer content (regions.jsx).
 * `hidden`: keep the explorer in the page (so that content portalled into the slot stays mounted) but not shown.
 * @param {{ bookId: string, title: string | null, modeId: string | null, activeKey: string | null, workspace: any, moduleOn: (id: string) => boolean, selection?: any, registry?: { contributionsFor: Function }, slotRef?: (el: HTMLElement | null) => void, hidden?: boolean, inSeries?: boolean, extraModes?: import('./mode-registry.js').Mode[], book?: any }} props
 * `book`: the book summary; when given the explorer opens with the project card instead of the plain title.
 */
export function Explorer({ bookId, title, modeId, activeKey, workspace, moduleOn, selection = null, registry = panelRegistry, slotRef = undefined, hidden = false, inSeries = false, extraModes = [], book = null }) {
  const views = modeId ? visibleViews(modeId, moduleOn, { inSeries }, extraModes) : [];
  const recent = recentFor(workspace, bookId);
  const contributions = registry.contributionsFor('explorer', selection, { bookId, modeId });
  return (
    <aside id={EXPLORER_ID} aria-label="Project explorer" className="explorer" hidden={hidden || undefined}>
      {book ? <ProjectCard book={book} /> : <p className="explorer-book">{title ?? 'This book'}</p>}
      {views.length > 0 && (
        <ul className="explorer-list">
          {views.map((v) => (
            <li key={v.key}>
              <Link to={viewHref(bookId, v.key)} className="explorer-link" aria-current={v.key === activeKey ? 'page' : undefined}>
                {v.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {recent.length > 0 && (
        <>
          <p className="explorer-label">Recent</p>
          <ul className="explorer-list">
            {recent.map((r) => (
              <li key={r.url}>
                <Link to={r.url} className="explorer-link">
                  {r.label}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <PinnedSection bookId={bookId} workspace={workspace} />
      {contributions.map((c) => (
        <section key={c.id} aria-label={c.title} className="explorer-panel">
          <ContributionBoundary>{c.render({ bookId, modeId, selection })}</ContributionBoundary>
        </section>
      ))}
      {slotRef && <div ref={slotRef} className="explorer-slot" />}
      <BasketSection bookId={bookId} workspace={workspace} />
      <ProgressFooter bookId={bookId} />
    </aside>
  );
}
