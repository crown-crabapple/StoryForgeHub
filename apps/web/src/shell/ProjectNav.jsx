import { Link } from '../router.jsx';
import { usePrefs } from '../prefs/PrefsContext.jsx';
import { PROJECT_TABS, tabHref, tabVisible } from '../routes.js';

/** Manuscript · Codex · Timeline · Places · Notes, as real links. @param {{ bookId: string, active: string }} props */
export function ProjectNav({ bookId, active }) {
  const prefs = usePrefs(); // a tab of a module that is off is not drawn (M07-J04)
  return (
    <nav aria-label="Project" className="project-nav">
      <span className="nav-level-label" aria-hidden="true">
        Book
      </span>
      <ul>
        {PROJECT_TABS.filter((t) => tabVisible(t.key, prefs.moduleOn)).map((t) => (
          <li key={t.key}>
            <Link to={tabHref(bookId, t.key)} className="project-tab" aria-current={t.key === active ? 'page' : undefined}>
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
