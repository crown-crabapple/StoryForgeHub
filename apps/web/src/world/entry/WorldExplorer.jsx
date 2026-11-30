import { useState } from 'react';
import { useModule } from '../../prefs/PrefsContext.jsx';
import { Link } from '../../router.jsx';
import { placesHref } from '../../codex/model.js';
import { timelineHref } from '../../timeline/model.js';
import { graphHref } from '../graph-model.js';
import { EXPLORER_NAMES_SHOWN, capItems, explorerGroups } from './entry-model.js';

/**
 * The World explorer (studio): "World (<book>)", each entry type as a collapsible group with its count, the active type open with its entry names (the first 8,
 * then "… N more"), the open entry highlighted, and a "World tools" list of the world pages. Clicking a type or an entry calls the same handlers the tabs and cards use.
 * @param {{ bookId: string, bookTitle?: string | null, types: any[], entries: any[], typeKey: string, selectedId?: string | null,
 *   onTypeChange?: (key: string) => void, onSelect?: (id: string) => void }} props
 */
export function WorldExplorer({ bookId, bookTitle = null, types, entries, typeKey, selectedId = null, onTypeChange, onSelect }) {
  const timelineOn = useModule('timeline');
  const [closed, setClosed] = useState(/** @type {string[]} */ ([]));
  const [showAll, setShowAll] = useState(/** @type {string[]} */ ([]));
  const groups = explorerGroups(types, entries, typeKey, selectedId);
  const toggle = (list, setList, key) => setList(list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);
  return (
    <div className="world-explorer">
      <h2 className="world-explorer-title">{bookTitle ? `World (${bookTitle})` : 'World'}</h2>
      <ul className="world-explorer-groups">
        {groups.map((g) => {
          const open = g.active && !closed.includes(g.key);
          const { shown, more } = capItems(g.entries, showAll.includes(g.key), EXPLORER_NAMES_SHOWN, (e) => e.selected);
          return (
            <li key={g.key} className="world-explorer-group" data-type={g.key}>
              <button
                type="button"
                className={g.active ? 'world-explorer-type sf-active' : 'world-explorer-type'}
                aria-expanded={open}
                aria-controls={`world-explorer-${g.key}`}
                onClick={() => {
                  if (g.active) toggle(closed, setClosed, g.key);
                  else {
                    setClosed(closed.filter((k) => k !== g.key));
                    onTypeChange?.(g.key);
                  }
                }}
              >
                <span className="world-explorer-chevron" aria-hidden="true">
                  {open ? '▾' : '▸'}
                </span>
                <span className="world-explorer-type-name">{g.label}</span>
                <span className="sf-count">{g.count}</span>
              </button>
              {open && (
                <ul className="world-explorer-entries" id={`world-explorer-${g.key}`}>
                  {shown.map((e) => (
                    <li key={e.id}>
                      <button type="button" className={e.selected ? 'world-explorer-entry sf-active' : 'world-explorer-entry'} aria-current={e.selected ? 'true' : undefined} onClick={() => onSelect?.(e.id)}>
                        {e.name}
                      </button>
                    </li>
                  ))}
                  {more > 0 && (
                    <li>
                      <button type="button" className="world-explorer-more" onClick={() => toggle(showAll, setShowAll, g.key)}>
                        {`… ${more} more`}
                      </button>
                    </li>
                  )}
                  {more === 0 && showAll.includes(g.key) && g.entries.length > EXPLORER_NAMES_SHOWN && (
                    <li>
                      <button type="button" className="world-explorer-more" onClick={() => toggle(showAll, setShowAll, g.key)}>
                        Show fewer
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <h3 className="world-explorer-tools-title">World tools</h3>
      <ul className="world-explorer-tools">
        <li>
          <Link className="explorer-link" to={graphHref(bookId)}>
            Relationship graph
          </Link>
        </li>
        <li>
          <Link className="explorer-link" to={placesHref(bookId)}>
            Places
          </Link>
        </li>
        {timelineOn && (
          <li>
            <Link className="explorer-link" to={timelineHref(bookId)}>
              Timeline
            </Link>
          </li>
        )}
      </ul>
    </div>
  );
}
