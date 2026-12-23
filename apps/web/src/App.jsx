import { useEffect } from 'react';
import { Link, useLocation } from './router.jsx';
import { NAV_EVENT } from './nav-event.js';
import { LibraryView } from './LibraryView.jsx';
import { BookView } from './BookView.jsx';
import { CodexView } from './codex/CodexView.jsx';
import { ContinuityView } from './continuity/ContinuityView.jsx';
import { NotesView } from './notes/NotesView.jsx';
import { CanvasView } from './canvas/CanvasView.jsx';
import { TimelineView } from './timeline/TimelineView.jsx';
import { InsightsView } from './insights/InsightsView.jsx';
import { TasksView } from './tasks/TasksView.jsx';
import { WorkspaceView } from './workspace/WorkspaceView.jsx';
import { StyleChecksView } from './style/StyleChecksView.jsx';
import { InteriorView } from './interior/InteriorView.jsx';
import { TimerProvider } from './writing/TimerProvider.jsx';
import { useApi } from './api.js';
import { SettingsView } from './ai/SettingsView.jsx';
import { BookSettingsView } from './prefs/BookSettingsView.jsx';
import { RoutedPrefsProvider, usePrefs } from './prefs/PrefsContext.jsx';
import { parseRoute, redirectFor, tabModule, tabVisible } from './routes.js';
import { ShortcutsProvider } from './shortcuts/ShortcutsContext.jsx';
import { AppShell } from './shell/AppShell.jsx';
import { StudioShell } from './platform/StudioShell.jsx';
import { WorkspaceProvider, useWorkspace } from './platform/WorkspaceContext.jsx';
import { viewKeyForRoute } from './platform/mode-view.js';
import { WritesProvider } from './shell/writes.jsx';
import { SearchQueryProvider } from './searchQuery.jsx';
import { StatusProvider, libraryVersion, useStatus } from './status.jsx';
import { FocusProvider } from './writing/FocusContext.jsx';
import { InvitePage } from './shared/InvitePage.jsx';
import { LoginPage } from './shared/LoginPage.jsx';
import { MembersView } from './shared/MembersView.jsx';
import { SessionProvider, useSession } from './shared/session.jsx';
import { SetupPage } from './shared/SetupPage.jsx';
import { ShareEntry } from './shared/ShareEntry.jsx';
import { ShareReader } from './shared/ShareReader.jsx';
import { postJson } from './api.js';
import { OAuthConsentPage } from './integrations/OAuthConsent.jsx';
import { ProjectHome } from './home/ProjectHome.jsx';
import { ReviewQueue } from './revise/ReviewQueue.jsx';
import { WorldGraph } from './world/WorldGraph.jsx';
import { IdeasView } from './notes/IdeasView.jsx';
import { PreflightView } from './publish/PreflightView.jsx';
import { SeriesStudio } from './series/SeriesStudio.jsx';
import { SeriesWorld } from './series/SeriesWorld.jsx';
import { StructureView } from './planning/structure/StructureView.jsx';
import { StudioView } from './develop/StudioView.jsx';
import { ExtensionsProvider } from './extensions/ExtensionsContext.jsx';
import { SafeModeBanner } from './extensions/SafeModeBanner.jsx';

/** The consent page an AI app sends the owner to when it signs in with OAuth (shown without the app shell). */
const OAUTH_PATH = '/oauth/authorize';

/** Shown when the startup recovery pass rolled an interrupted save back or needs the author's eyes. */
function RecoverBanner() {
  const { data: report } = useApi('/api/recover/last');
  if (!report) return null;
  const rolledBack = report.rolledBack ?? [];
  const needsAttention = report.needsAttention ?? [];
  if (rolledBack.length === 0 && needsAttention.length === 0) return null;
  const label = (item) => `${item.op ?? 'operation'} ${item.opId}${item.files?.length ? ` (${item.files.join(', ')})` : ''}`;
  return (
    <aside role="alert" className="banner banner-warning">
      <strong>Larry recovered from an interrupted save.</strong>
      {rolledBack.length > 0 && (
        <>
          <p>Rolled back to the previous version (nothing was lost):</p>
          <ul>
            {rolledBack.map((item) => (
              <li key={item.opId}>{label(item)}</li>
            ))}
          </ul>
        </>
      )}
      {needsAttention.length > 0 && (
        <>
          <p>Needs your attention (these files were left untouched):</p>
          <ul>
            {needsAttention.map((item) => (
              <li key={item.opId}>
                {label(item)}
                {item.reason ? ` - ${item.reason}` : ''}
              </li>
            ))}
          </ul>
        </>
      )}
    </aside>
  );
}

/** The page of a module that is off (M07-J04): the address still works, it just says so. */
function TurnedOffPage({ gate }) {
  return (
    <main id="main" tabIndex={-1} className="page">
      <h1>This feature is turned off</h1>
      <p>
        {gate ? `The ${gate} module` : 'Every module of this mode'} is off for this profile or this project. Turn it on under Features in <Link to="/settings">Settings</Link> (a project that requires it off must be changed in library.md or book.md).
      </p>
    </main>
  );
}

/** The route a view key stands for: a mode page shows the same page, with the same props, as the tab route of its first visible view. */
function routeForView(bookId, key) {
  if (key === 'manuscript') return { name: 'book', bookId, sceneId: null, file: null };
  if (key === 'interior') return { name: 'interior', bookId };
  return { name: 'tab', bookId, tab: key };
}

const BOOK_ROUTES = ['book', 'tab', 'mode', 'interior'];

function Routes() {
  const { pathname, search, hash } = useLocation();
  const { status } = useStatus();
  const prefs = usePrefs();
  const { workspace, loaded } = useWorkspace();
  const { data: books } = useApi('/api/books', libraryVersion(status));
  const parsed = parseRoute(pathname, search);
  let route = parsed;
  let modeOff = false;
  if (parsed.name === 'mode') {
    const key = viewKeyForRoute(parsed, prefs.moduleOn);
    if (key === null) modeOff = true;
    else route = routeForView(parsed.bookId, key);
  }
  // an old address (/books/:id/canvas...) is replaced by the new one, so Back does not return to it
  const redirect = redirectFor(pathname, search, hash);
  useEffect(() => {
    if (redirect === null) return;
    window.history.replaceState(null, '', redirect);
    window.dispatchEvent(new Event(NAV_EVENT));
  }, [redirect]);
  let view;
  let bookId = null;
  let tab = 'manuscript';
  if (modeOff) {
    bookId = parsed.bookId;
    view = <TurnedOffPage gate={null} />;
  } else if (route.name === 'library') view = <LibraryView />;
  else if (route.name === 'settings') view = <SettingsView section={route.section} />;
  else if (route.name === 'members') view = <MembersView />;
  else if (route.name === 'bookSettings') {
    bookId = route.bookId;
    tab = 'settings';
    view = <BookSettingsView key={route.bookId} bookId={route.bookId} section={route.section} books={books ?? null} />;
  } else if (route.name === 'book') {
    bookId = route.bookId;
    view = <BookView bookId={route.bookId} sceneId={route.sceneId} file={route.file} />;
  } else if (route.name === 'interior') {
    // M13-J05: the Book interior preview is a full page of the book, not a tab
    bookId = route.bookId;
    tab = 'interior';
    view = <InteriorView key={`${route.bookId}:${new URLSearchParams(search).get('edition') ?? ''}`} bookId={route.bookId} search={search} />;
  } else if (route.name === 'tab') {
    bookId = route.bookId;
    tab = route.tab;
    const gate = tabModule(route.tab);
    if (gate !== null && !tabVisible(route.tab, prefs.moduleOn)) {
      // the page of a module that is off (M07-J04): the address still works, it just says so
      view = <TurnedOffPage gate={gate} />;
    } else if (route.tab === 'timeline') view = <TimelineView bookId={route.bookId} search={search} />;
    else if (route.tab === 'continuity') view = <ContinuityView bookId={route.bookId} search={search} />;
    else if (route.tab === 'notes') view = <NotesView bookId={route.bookId} search={search} />;
    else if (route.tab === 'plan') view = <CanvasView bookId={route.bookId} search={search} />;
    else if (route.tab === 'insights') view = <InsightsView bookId={route.bookId} search={search} />;
    else if (route.tab === 'tasks') view = <TasksView bookId={route.bookId} search={search} />;
    else if (route.tab === 'workspace') view = <WorkspaceView bookId={route.bookId} search={search} books={books ?? null} />;
    else if (route.tab === 'style') view = <StyleChecksView bookId={route.bookId} search={search} />;
    else if (route.tab === 'overview') view = <ProjectHome bookId={route.bookId} search={search} />;
    else if (route.tab === 'queue') view = <ReviewQueue bookId={route.bookId} search={search} />;
    else if (route.tab === 'graph') view = <WorldGraph bookId={route.bookId} search={search} />;
    else if (route.tab === 'ideas') view = <IdeasView bookId={route.bookId} search={search} />;
    else if (route.tab === 'preflight') view = <PreflightView bookId={route.bookId} search={search} />;
    else if (route.tab === 'series') view = <SeriesStudio bookId={route.bookId} search={search} />;
    else if (route.tab === 'shared') view = <SeriesWorld key={route.bookId} bookId={route.bookId} search={search} />;
    else if (route.tab === 'structure') view = <StructureView bookId={route.bookId} search={search} />;
    else if (route.tab === 'studio') view = <StudioView bookId={route.bookId} search={search} />;
    else view = <CodexView bookId={route.bookId} search={search} places={route.tab === 'places'} />;
  } else {
    view = (
      <main id="main" tabIndex={-1} className="page">
        <h1>Not found</h1>
        <p>
          <Link to="/">Back to the library</Link>
        </p>
      </main>
    );
  }
  const banner = (
    <>
      <SafeModeBanner />
      <RecoverBanner />
    </>
  );
  if (BOOK_ROUTES.includes(parsed.name) || parsed.name === 'library') {
    if (!loaded) return null; // the saved choice of shell is not known yet: showing one and then the other would remount the page
    if (workspace.shell === 'studio') {
      return (
        <StudioShell books={books} bookId={bookId} tab={tab} banner={banner} location={{ pathname, search, hash }}>
          {view}
        </StudioShell>
      );
    }
  }
  return (
    <AppShell books={books} bookId={bookId} tab={tab} banner={banner}>
      {view}
    </AppShell>
  );
}

/** The whole writing app: what personal mode has always shown, and what a signed-in person sees in shared mode. */
function Workspace() {
  return (
    <StatusProvider>
      <ExtensionsProvider>
        <RoutedPrefsProvider>
          <WorkspaceProvider>
            <ShortcutsProvider>
              <WritesProvider>
                <FocusProvider>
                  <TimerProvider>
                    <SearchQueryProvider>
                      <Routes />
                    </SearchQueryProvider>
                  </TimerProvider>
                </FocusProvider>
              </WritesProvider>
            </ShortcutsProvider>
          </WorkspaceProvider>
        </RoutedPrefsProvider>
      </ExtensionsProvider>
    </StatusProvider>
  );
}

/**
 * Personal mode (GET /api/auth/me is 404) shows the app exactly as before. /oauth/authorize is the OAuth consent page in both modes. Shared mode adds the pages for people who are not signed in: login, /setup, /invite and /s
 * (a read-only share link), and a read-only reader for a share session.
 */
function SessionGate() {
  const session = useSession();
  const { pathname } = useLocation();
  if (session.mode === 'loading') return null;
  if (session.mode === 'personal') return pathname === OAUTH_PATH ? <OAuthConsentPage /> : <Workspace />;
  if (session.share) {
    return (
      <ShareReader
        share={session.share}
        onLeave={async () => {
          await postJson('/api/auth/logout', {});
          await session.refresh();
        }}
      />
    );
  }
  // signed out, the login page below keeps this address, so the consent page shows as soon as the owner has signed in
  if (session.user) return pathname === OAUTH_PATH ? <OAuthConsentPage /> : <Workspace />;
  if (pathname === '/setup') return <SetupPage onDone={session.refresh} />;
  if (pathname === '/invite') return <InvitePage onDone={session.refresh} />;
  if (pathname === '/s') return <ShareEntry onOpened={session.refresh} />;
  return <LoginPage needsOwner={session.needsOwner} onSignedIn={session.refresh} />;
}

export function App() {
  return (
    <SessionProvider>
      <SessionGate />
    </SessionProvider>
  );
}
