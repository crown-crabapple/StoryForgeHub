// The tabs of a settings page: Settings (the whole app) and a book's own settings. Each tab is a real link with its own address, the current one marked with
// aria-current, so Back, a bookmark and a screen reader's links list all work; it is navigation, not an ARIA tablist.
import { useEffect, useRef } from 'react';
import { Link } from '../router.jsx';

/**
 * @param {{ label: string, tabs: { key: string, label: string, href: string }[], active: string }} props
 */
export function SettingsTabs({ label, tabs, active }) {
  const nav = useRef(/** @type {HTMLElement | null} */ (null));
  // on a narrow screen the row scrolls sideways: keep the open tab in view (only the row scrolls, never the page)
  useEffect(() => {
    const row = nav.current?.querySelector('ul');
    const cur = nav.current?.querySelector('[aria-current="page"]')?.closest('li');
    if (!(row instanceof HTMLElement) || !(cur instanceof HTMLElement) || row.scrollWidth <= row.clientWidth) return;
    row.scrollLeft = cur.offsetLeft - row.offsetLeft - (row.clientWidth - cur.offsetWidth) / 2;
  }, [active]);
  return (
    <nav aria-label={label} className="settings-tabs" ref={nav}>
      <ul>
        {tabs.map((t) => (
          <li key={t.key}>
            <Link to={t.href} className="settings-tab" aria-current={t.key === active ? 'page' : undefined}>
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
