// A book's own settings (/books/:id/settings/<section>): everything that is saved with one book, in tabs. Title and series (book.md, renamed through the
// server), Grammar and style (the book's checks.grammar and checks.style preferences) and AI (which provider it uses, whether chats are kept in the book, the
// daily token table, and the book's AI level, which wins over the library default). The whole app's settings stay on /settings.
import { useApi } from '../api.js';
import { BookAiRow } from '../ai/SettingsView.jsx';
import { aiUrl } from '../ai/requests.js';
import { Link } from '../router.jsx';
import { BOOK_SETTINGS_SECTIONS, bookSettingsHref, settingsHref, tabHref } from '../routes.js';
import { useSession } from '../shared/session.jsx';
import { CoverCard } from '../publish/studio/Parts.jsx';
import { AiAutoAccept } from './AiAutoAccept.jsx';
import { AiLevelSettings } from './AiLevelSettings.jsx';
import { BookAdminSettings } from './BookAdminSettings.jsx';
import { GrammarSettings } from './GrammarSettings.jsx';
import { SettingsTabs } from './SettingsTabs.jsx';
import { StyleSettings } from './StyleSettings.jsx';

const OWNER_ONLY = <p>Only the owner of this library can change these settings.</p>;

/** Book settings -> AI: the provider for this book (from the providers set up in Settings -> AI), its records and usage table. @param {{ book: any }} props */
function BookAiSection({ book }) {
  const { data, error } = useApi(aiUrl.profiles);
  const profiles = data?.profiles ?? [];
  return (
    <section aria-labelledby="book-ai-heading" className="pref-section">
      <h2 id="book-ai-heading">AI provider</h2>
      {error && <p className="error">{error}</p>}
      {data && profiles.length === 0 ? (
        <p className="muted">
          No AI providers are set up, so AI is off for this book. <Link to={settingsHref('ai')}>Set one up in Settings, AI</Link>; Larry works fully without it.
        </p>
      ) : (
        <>
          <p className="muted">
            Which of the providers set up in <Link to={settingsHref('ai')}>Settings, AI</Link> this book uses. None turns AI off for it.
          </p>
          {data && (
            <ul className="ai-book-list">
              <BookAiRow book={book} profiles={profiles} showTitle={false} />
            </ul>
          )}
        </>
      )}
    </section>
  );
}

/**
 * @param {{ bookId: string, section?: string, books?: any[] | null }} props `books`: GET /api/books (the shell's list), to name the book
 */
export function BookSettingsView({ bookId, section = 'general', books = null }) {
  const { user, mode } = useSession(); // shared mode: the title, series and AI level are the owner's, as they were in Settings
  const admin = mode !== 'shared' || user?.role === 'owner';
  const book = Array.isArray(books) ? (books.find((b) => b.id === bookId) ?? null) : null;
  const title = book?.title ?? book?.slug ?? bookId;
  if (Array.isArray(books) && !book) {
    return (
      <main id="main" tabIndex={-1} className="page settings-page">
        <h1>Book not found</h1>
        <p>
          <Link to="/">Back to the library</Link>
        </p>
      </main>
    );
  }
  let body;
  if (section === 'checks')
    body = (
      <>
        <GrammarSettings bookId={bookId} />
        <StyleSettings bookId={bookId} />
      </>
    );
  else if (section === 'ai')
    body = (
      <>
        <BookAiSection book={book ?? { id: bookId }} />
        {admin && <AiLevelSettings bookId={bookId} />}
        {admin && <AiAutoAccept bookId={bookId} />}
      </>
    );
  else
    body = (
      <>
        {book && <CoverCard book={book} />}
        {admin ? <BookAdminSettings bookId={bookId} /> : OWNER_ONLY}
      </>
    );
  return (
    <main id="main" tabIndex={-1} className="page settings-page">
      <h1>Book settings</h1>
      <p className="muted settings-lede">
        For <strong>{title}</strong> only, saved with the book. Settings for the whole app are in <Link to="/settings">Settings</Link>.
      </p>
      <SettingsTabs label="Book settings sections" active={section} tabs={BOOK_SETTINGS_SECTIONS.map((s) => ({ key: s.key, label: s.label, href: bookSettingsHref(bookId, s.key) }))} />
      <div className="settings-body book-settings-body">{body}</div>
      <p>
        <Link to={tabHref(bookId, 'manuscript')}>Back to the manuscript</Link>
      </p>
    </main>
  );
}
