// Shared-mode route policy (contract M07-J03 section 3). Every API route has exactly one class; a route without one is refused in shared mode.
// Personal mode never consults this file (one implicit owner).
//
//   read     viewer and up; a share link for that one book
//   export   viewer and up; a share link whose scope includes 'export', for that one book
//   comment  reviewer and up            suggest  reviewer and up
//   write    editor and up              ai       editor and up, and only when the owner allows AI for members
//   admin    owner only                 auth     anyone (the login, logout, setup and invite-accept routes; they check what they need themselves)
//   public   anyone (only /api/health, the liveness probe; a signed-out caller gets { ok: true } and nothing else)
//   self     any signed-in member, about their own account only (v3 ADR 0007: their workspace state); never a share link. The route
//            itself takes the account from the session, never from the request, so a member can only ever reach their own record.

const RANK = { viewer: 1, reviewer: 2, editor: 3, owner: 4 };
const NEEDS = { read: 1, export: 1, comment: 2, suggest: 2, write: 3, ai: 3, admin: 4 };

/** Write routes (matchWriteRoute names) and their class. Anything not listed is refused in shared mode. */
export const WRITE_CLASSES = Object.freeze({
  // manuscript, structure and planning edits
  'act-create': 'write', 'act-fields': 'write', 'activity-session': 'write', archive: 'write', 'attachment-upload': 'write', 'asset-upload': 'write', body: 'write',
  'chapter-archive': 'write', 'chapter-create': 'write', 'chapter-fields': 'write', 'chapter-move': 'write', 'chapters-renumber': 'write', 'check-scene': 'write',
  'codex-type-create': 'write', 'continuity-exception-archive': 'write', 'continuity-exception-create': 'write', 'continuity-settings-save': 'write', create: 'write',
  'entry-archive': 'write', 'entry-body': 'write', 'entry-create': 'write', 'entry-fields': 'write', 'entry-restore': 'write', 'entry-slug': 'write',
  'event-archive': 'write', 'event-body': 'write', 'event-create': 'write', 'event-fields': 'write', 'event-restore': 'write', goal: 'write',
  'index-rebuild': 'write', 'note-archive': 'write', 'note-body': 'write', 'note-create': 'write', 'note-fields': 'write', 'note-restore': 'write',
  'op-restore': 'write', 'receipts-flush': 'write', restore: 'write', 'revision-restore': 'write', 'revision-save': 'write', 'scene-fields': 'write',
  'scene-merge': 'write', 'scenes-archive': 'write', 'scenes-restore': 'write', 'scene-move': 'write', 'scene-raw': 'write', 'scene-split': 'write', 'suggestion-decide': 'write', 'suggestion-batch': 'write',
  'suggestion-hunk-decide': 'write', 'thread-body': 'write', 'thread-create': 'write', 'thread-fields': 'write',
  // M07-J03b: comments and a reviewer's suggestion are open to reviewers; the presence heartbeat is advisory and read-only (it records nothing in the library)
  'comment-create': 'comment', 'comment-reply': 'comment', 'comment-resolve': 'comment', 'suggestion-create': 'suggest', presence: 'read',
  // AI workshop: sending is 'ai'; applying a result changes prose, so it also needs write (ai already implies editor)
  'ai-context': 'ai', 'ai-send': 'ai', 'ai-apply': 'ai', 'ai-discard': 'ai',
  // the in-app agent (local only: in shared mode its handlers answer 503 HOSTED); a message starts a run of the Claude CLI, so it is AI use
  'agent-session-create': 'ai', 'agent-message': 'ai', 'agent-cancel': 'ai', 'agent-undo': 'write', 'items-mine': 'write',
  // M08-J03: stopping a streamed reply and asking for a cover draft are AI use; choosing or deleting a draft is an ordinary edit of the book
  'ai-cancel': 'ai', 'ai-cover-generate': 'ai', 'ai-cover-use': 'write', 'ai-cover-delete': 'write',
  // library-level and machine-level operations
  'library-open': 'admin', 'recent-remove': 'admin', recover: 'admin', repair: 'admin', 'backup-restore': 'admin', 'book-create': 'admin',
  'ai-profile-create': 'admin', 'ai-profile-update': 'admin', 'ai-profile-delete': 'admin', 'ai-profile-test': 'admin', 'ai-book-profile': 'admin',
  'ai-records': 'admin', 'ai-profile-secure': 'admin', 'ai-profile-discover': 'admin',
  // M07-J01b series worlds: shared-entry moves and labels are ordinary edits; saving a library template writes library-level files
  'entry-move-to-series': 'write', 'entries-move-to-series': 'write', 'entry-copy-to-book': 'write', 'labels-set': 'write', 'template-save': 'admin',
  // M09-J01 canvases (planning/canvases/*.canvas; planning material, never prose)
  'canvas-create': 'write', 'canvas-save': 'write', 'canvas-archive': 'write', 'canvas-restore': 'write',
  // M12 W2 workspace docs (planning/workspace, planning/state, planning/development; planning material, never prose). Lock and unlock are write too: owner and editor.
  'workspace-doc-save': 'write', 'workspace-doc-append': 'write', 'workspace-doc-lock': 'write', 'workspace-doc-archive': 'write', 'workspace-doc-restore': 'write', 'workspace-setup': 'write', 'workspace-engine-gate': 'write',
  // Story Planner M1 (ADR 0003): planning/links/*.md and planning/scene-plans/*.md only; never a scene file
  'planner-link-create': 'write', 'planner-link-update': 'write', 'planner-link-archive': 'write', 'planner-link-restore': 'write', 'planner-scene-plan-save': 'write', 'planner-story-plan-save': 'write',
  'planner-arc-create': 'write', 'planner-arc-update': 'write', 'planner-arc-milestones': 'write', 'planner-arc-archive': 'write', 'planner-arc-restore': 'write',
  'planner-structure-create': 'write', 'planner-structure-update': 'write', 'planner-structure-beats': 'write', 'planner-structure-archive': 'write', 'planner-structure-restore': 'write',
  'planner-relationship-create': 'write', 'planner-relationship-update': 'write', 'planner-relationship-developments': 'write', 'planner-relationship-archive': 'write', 'planner-relationship-restore': 'write',
  'planner-clue-create': 'write', 'planner-clue-update': 'write', 'planner-clue-knowers': 'write', 'planner-clue-archive': 'write', 'planner-clue-restore': 'write',
  'planner-synopsis-create': 'write', 'planner-synopsis-update': 'write', 'planner-synopsis-archive': 'write', 'planner-synopsis-restore': 'write',
  // M07-J02 goals and revision tasks (book files; never prose)
  'goal-set': 'write', 'goal-remove': 'write', 'task-create': 'write', 'task-status': 'write', 'task-priority': 'write', 'decision-create': 'write', 'decision-update': 'write', 'decision-archive': 'write', 'edition-create': 'write', 'edition-init': 'write', 'edition-update': 'write', 'edition-primary': 'write', 'edition-archive': 'write', 'inspiration-note': 'write', 'inspiration-archive': 'write', 'pass-create': 'write', 'pass-update': 'write', 'pass-archive': 'write', 'review-defer': 'write', 'review-reopen': 'write',
  // M12 W3: a scene's chapter cast (its `cast` key only), knowledge and state items on a chapter's state event, the AI words of the writing log (never prose)
  'scene-cast': 'write', 'ledger-knowledge-record': 'write', 'ledger-state-record': 'write', 'activity-ai-log': 'write',
  // M12 W6: the body of a scene the AI made and the author has not accepted (origin: ai, status drafting); anything else is refused by the route itself
  'scene-ai-draft': 'write',
  // v3 ADR 0007: a member's own workspace state (mode, tabs, recent places). Per account, so every member saves their own
  'me-workspace-save': 'self',
  // v3 Phase 9 M5 (ADR 0013): a member marks their own notifications read
  'me-notifications-read': 'self',
  // ADR 0016: a member's own device sync keys
  'me-sync-key-create': 'self',
  'me-sync-key-revoke': 'self',
  // ADR 0016: library sync, client side (personal mode only; refused in shared mode by the handler)
  'sync-connect': 'admin',
  'sync-disconnect': 'admin',
  'sync-plan': 'admin',
  'sync-run': 'admin',
  // M07-J04 profiles: per-machine appearance settings of the server process, so in shared mode only the owner changes them
  'profile-save': 'admin', 'profile-switch': 'admin', 'profile-delete': 'admin',
  // shared-mode administration (shared-routes.mjs)
  'shared-member-role': 'admin', 'shared-member-remove': 'admin', 'shared-invite-create': 'admin', 'shared-invite-revoke': 'admin',
  'shared-share-create': 'admin', 'shared-share-revoke': 'admin', 'shared-settings': 'admin',
  // M08-J02 plugin access tokens and webhook subscriptions: a token or a webhook reaches the author's book, so in shared mode only the owner grants them
  'plugin-grant': 'admin', 'plugin-revoke': 'admin', 'webhook-create': 'admin', 'webhook-revoke': 'admin',
  // V3-P7: approving an extension lets its contributions (modes, themes, layouts) show for everyone, so in shared mode only the owner approves or revokes
  'extension-approve': 'admin', 'extension-revoke': 'admin',
  // OAuth for MCP (oauth-routes.mjs): approving a client makes an AI connection, so it is the owner's, like plugin-grant
  'oauth-approve': 'admin', 'oauth-deny': 'admin',
  // M12: how much AI a book allows (it caps every token), so in shared mode only the owner sets it
  'book-ai-level': 'admin',
  'book-ai-auto-accept': 'admin',
  // M13-J02: a writer may add a name to the book dictionary or turn a grammar rule off
  'book-checks-grammar': 'write',
  // M13-J03: style settings, dismissals and applying a finding edit the book (write); checking a text and the scans only read it and write nothing (read)
  'book-checks-style': 'write', 'style-dismiss': 'write', 'style-undismiss': 'write', 'scene-apply-finding': 'write',
  'style-check': 'read', 'style-scan-start': 'read', 'style-scan-cancel': 'read',
  // M13-J04: the remembered EPUBCheck choice is an ordinary edit of the book (write); starting or cancelling a validation runs a process on this computer (write, never a share link);
  // the paths of Java and EPUBCheck are per-machine settings, so in shared mode only the owner changes them
  'book-checks-epub': 'write', 'validation-start': 'write', 'validation-cancel': 'write', 'tools-save': 'admin',
  // M13-J05: the interior layout is an ordinary edit of book.md (write); a snapshot only renders the book in memory (read: a viewer may preview)
  'interior-layout': 'write', 'interior-snapshot': 'read',
  // v3 Phase 4: the book details (subtitle, pen name, genre, language, edition, ISBN) are an ordinary edit of book.md: an editor may set them, no layout changes
  'book-metadata': 'write',
  // renaming a book, creating a series and moving a book into one change the library's layout: owner only in shared mode
  'book-title': 'admin', 'series-create': 'admin', 'book-move-to-series': 'admin', 'book-detach-from-series': 'admin',
  // V3-P6: a canon snapshot is a record of the series' shared codex kept in the series folder: taking or trashing one is the owner's
  'canon-create': 'admin', 'canon-delete': 'admin', 'series-note-create': 'write', 'series-note-update': 'write', 'series-note-delete': 'write',
  // v3 Phase 9 M6 (ADR 0014): a universe is a library-level record above series (its codex reaches every book of its series): creating, renaming and moving series in and out is the owner's
  'universe-create': 'admin', 'universe-update': 'admin', 'universe-series': 'admin',
});

/**
 * Class of a GET /api/... path, and the book it is about (for share links). Unknown paths → null (refused in shared mode).
 * @param {string} pathname
 * @returns {{ cls: string, book?: string } | null}
 */
export function classifyRead(pathname) {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] !== 'api') return null;
  const [, a, b, c, d] = parts;
  // liveness probe: anyone (server.mjs answers a signed-out caller with only { ok: true })
  if (a === 'health' && parts.length === 2) return { cls: 'public' };
  if (a === 'status' && parts.length === 2) return { cls: 'read' };
  if (a === 'auth') return { cls: 'auth' };
  if (a === 'me' && b === 'workspace' && parts.length === 3) return { cls: 'self' }; // v3 ADR 0007: the caller's own workspace state
  if (a === 'me' && b === 'notifications' && parts.length === 3) return { cls: 'self' }; // v3 Phase 9 M5 (ADR 0013): the caller's own notifications
  if (a === 'me' && b === 'sync-keys' && parts.length === 3) return { cls: 'self' }; // ADR 0016: the caller's own device sync keys (never a key or a hash)
  if (a === 'sync' && b !== 'v1' && parts.length === 3) return { cls: 'admin' }; // ADR 0016: the client side of sync (personal mode only; /api/sync/v1 is the host side and never reaches the gate)
  if (a === 'shared') return { cls: 'admin' }; // members, invites, shares, audit
  if (a === 'tools' && (parts.length === 2 || (b === 'status' && parts.length === 3))) return { cls: 'admin' }; // M13-J04: where Java and EPUBCheck are, and whether they work
  if (a === 'oauth' && b === 'request' && parts.length === 3) return { cls: 'admin' }; // the OAuth consent page: only the owner connects an AI app
  if ((a === 'plugins' || a === 'webhooks') && parts.length === 2) return { cls: 'admin' }; // M08-J02: the manifests, grants and subscriptions (never a token or a secret)
  if (a === 'recover' || (a === 'ai' && b === 'profiles') || (a === 'library' && b === 'recent')) return { cls: 'admin' };
  if (a === 'library' && parts.length === 2) return { cls: 'read' };
  if (a === 'universes' && parts.length === 2) return { cls: 'read' }; // v3 Phase 9 M6 (ADR 0014): the universes (names, series slugs, labels; no book content)
  if (a === 'extensions' && (parts.length === 2 || (b === 'active' && parts.length === 3))) return { cls: 'read' }; // V3-P7: the extensions and what the approved ones contribute (no book content)
  if ((a === 'search' || a === 'templates') && parts.length === 2) return { cls: 'read' };
  // M07-J04: the effective preferences (layers, modules) and the library's prompt components
  if ((a === 'preferences' || a === 'prompts') && parts.length === 2) return { cls: 'read' };
  if (a === 'index' && b === 'status' && parts.length === 3) return { cls: 'read' };
  if (a === 'books') {
    if (b === undefined) return { cls: 'read' };
    if (c === 'backup' || (c === 'repair' && d === 'plan')) return { cls: 'admin', book: b };
    // Story Planner M8: the planning export is private project data (members only, never a share link), like the planner reads
    if (c === 'export' && d === 'planning') return { cls: 'read', book: b, shareable: false };
    // M13-J04: an EPUB validation (its status, the EPUB that was checked, the report) belongs to the members who ran it: never a share link
    if (c === 'export' && d === 'validations') return { cls: 'read', book: b, shareable: false };
    // M13-J05: the Book interior preview (fingerprint, preview document) belongs to the members working on the book: never a share link
    if (c === 'interior') return { cls: 'read', book: b, shareable: false };
    if (c === 'export') return { cls: 'export', book: b };
    if (c === 'ai' && (d === 'stream' || d === 'runs')) return { cls: 'ai', book: b }; // M08-J03: a reply in progress is AI use (editor, and only when the owner allows AI for members)
    // what a share link may read of its book: the book, a scene's text, the cover. Notes, receipts, suggestions, comments, revisions, raw
    // files, activity and AI state are private project data (DECISIONS 12) and stay member-only.
    const shareable = c === undefined || c === 'cover' || (c === 'scenes' && d !== undefined && parts.length === 5);
    return { cls: 'read', book: b, shareable };
  }
  return null;
}

/**
 * Does this member reach only some books? Owners never are limited.
 * @param {any} principal @returns {boolean}
 */
export const isLimited = (principal) => principal?.kind === 'user' && principal.role !== 'owner' && principal.books !== null && principal.books !== undefined;

/**
 * The member's role on one book: their library role when not limited, else the role listed for that exact book id, else null (no access).
 * @param {any} principal @param {string} bookId @returns {string | null}
 */
export function roleOnBook(principal, bookId) {
  if (!isLimited(principal)) return principal?.kind === 'user' ? principal.role : null;
  return typeof bookId === 'string' && Object.hasOwn(principal.books, bookId) ? principal.books[bookId] : null;
}

/**
 * The book a write route is about, from its match.
 * @param {{ bookId?: string }} match
 */
export const bookOfWrite = (match) => match.bookId;

/**
 * May `principal` use a route of class `cls` (about `book`, when it is about one)?
 * @param {import('@storyforge/shared/src/shared-data.mjs').Principal | null} principal
 * @param {string} cls
 * @param {{ book?: string, shareable?: boolean, aiForMembers?: boolean, path?: string }} [ctx]  `shareable`: a read a share link may make (classifyRead)
 */
export function allowed(principal, cls, ctx = {}) {
  if (cls === 'auth' || cls === 'public') return true;
  if (!principal) return false;
  if (principal.kind === 'share') {
    // a share reads one book (and exports it when its scope says so); the top-level reads the reader page needs are allowed, nothing else
    if (cls === 'read' && ctx.book === undefined) return ctx.path === '/api/health' || ctx.path === '/api/status';
    if (ctx.book !== principal.book) return false;
    if (cls === 'read') return ctx.shareable === true;
    if (cls === 'export') return principal.scope.includes('export');
    return false;
  }
  // a member's own account data: every signed-in member, limited or not (the route reads the account from the session)
  if (cls === 'self') return principal.kind === 'user';
  // per-book access: a member with a book list has a role only on those books. A route about a book uses that book's role (none = refused); a route about
  // no book is open to such a member only as a read (and server.mjs narrows those reads to the member's books via book-scope.mjs). Fail closed: the book in
  // the path must equal a listed id exactly (an encoded or slug form simply finds no role).
  let role = principal.role;
  if (isLimited(principal)) {
    if (ctx.book !== undefined) {
      role = roleOnBook(principal, ctx.book);
      if (role === null) return false;
    } else if (cls === 'read') role = 'viewer';
    else return false;
  }
  const rank = RANK[/** @type {keyof typeof RANK} */ (role)] ?? 0;
  const need = NEEDS[/** @type {keyof typeof NEEDS} */ (cls)];
  if (need === undefined || rank < need) return false;
  if (cls === 'ai' && principal.role !== 'owner' && !ctx.aiForMembers) return false;
  return true;
}
