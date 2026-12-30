// Preferences, profiles and modules for the API (M07-J04). A profile is per-machine user config (never author data): choosing or saving one writes
// `<config>/profiles/<name>.json` through @storyforge/store and nothing in any library. The library and book layers are read from `library.md` / `book.md`.
import { AI_LEVELS, DEFAULT_AI_LEVEL, INTERIOR_DEFAULTS, MODULE_IDS, PREFERENCE_KEYS, moduleOfRoute, profileProblems, resolveModules, resolvePreferences } from '@storyforge/format';
import { DEFAULT_PROFILE, deleteProfile, isProfileName, listProfiles, readProfile, writeProfile } from '@storyforge/store';

/** The profile name a server run uses: `--profile <name>`, else `STORYFORGE_PROFILE`, else `default`. Throws an Error with a usable message for a bad name.
 * @param {string[]} argv @param {Record<string, string | undefined>} env */
export function profileNameFrom(argv, env) {
  let name;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--profile') {
      if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error('--profile needs a value');
      name = argv[i + 1];
      i++;
    } else if (argv[i].startsWith('--profile=')) name = argv[i].slice('--profile='.length);
  }
  name ??= env.STORYFORGE_PROFILE || DEFAULT_PROFILE;
  if (!isProfileName(name)) throw new Error(`bad profile name: ${name} (lower-case letters, digits, hyphen or underscore; at most 40 characters)`);
  return name;
}

const NOT_FOUND = { status: 404, body: { error: 'not_found' } };
const badRequest = (message, code = 'BAD_ARGS') => ({ status: 400, body: { error: 'bad_request', code, message } });
/** The preference keys of a profile document (the layer the resolver sees). @param {any} profile */
const layerOf = (profile) => Object.fromEntries(PREFERENCE_KEYS.filter((k) => profile?.[k] !== undefined && profile[k] !== null).map((k) => [k, profile[k]]));

/** @param {any} state */
export const profileNameOf = (state) => state?.profile ?? DEFAULT_PROFILE;

/**
 * Which modules are on, for a book (by id or library-relative path), or for no book.
 * @param {any} repository @param {any} state @param {{ bookId?: string, bookPath?: string }} [which]
 * @returns {Promise<Record<string, { on: boolean, source: string, locked: boolean }> | null>} null for an unknown book
 */
export async function moduleStates(repository, state, which = {}) {
  const project = typeof repository.getPreferences === 'function' ? await repository.getPreferences(which) : { library: null, book: null };
  if (project === null) return null;
  const profile = await readProfile(profileNameOf(state));
  return resolveModules({ profile: layerOf(profile), library: project.library, book: project.book });
}

/**
 * M12: the AI level of a book (or of no book): off | advisor | planner | cowriter, resolved like any project key (built-in < profile < library < book).
 * @param {any} repository @param {any} state @param {{ bookId?: string, bookPath?: string }} [which] @returns {Promise<string>}
 */
export async function aiLevelOf(repository, state, which = {}) {
  const project = typeof repository.getPreferences === 'function' ? await repository.getPreferences(which) : { library: null, book: null };
  if (project === null) return DEFAULT_AI_LEVEL;
  const profile = await readProfile(profileNameOf(state));
  const level = resolvePreferences({ profile: layerOf(profile), library: project.library, book: project.book }).values?.ai?.level;
  return AI_LEVELS.includes(level) ? level : DEFAULT_AI_LEVEL;
}

/**
 * Whether edits an AI connection proposes in a book are accepted at once (`ai.auto_accept`, resolved like any project key; off unless set).
 * @param {any} repository @param {any} state @param {{ bookId?: string, bookPath?: string }} [which] @returns {Promise<boolean>}
 */
export async function aiAutoAcceptOf(repository, state, which = {}) {
  const project = typeof repository.getPreferences === 'function' ? await repository.getPreferences(which) : { library: null, book: null };
  if (project === null) return false;
  const profile = await readProfile(profileNameOf(state));
  return resolvePreferences({ profile: layerOf(profile), library: project.library, book: project.book }).values?.ai?.auto_accept === true;
}

/**
 * M13-J03: the effective `checks.style` of a book ({ enabled, rules }, resolved like any project key: built-in < profile < library < book). Null for an unknown book.
 * @param {any} repository @param {any} state @param {string} bookId @returns {Promise<{ enabled: boolean, rules: Record<string, any> } | null>}
 */
export async function styleChecksOf(repository, state, bookId) {
  const project = typeof repository.getPreferences === 'function' ? await repository.getPreferences({ bookId }) : null;
  if (project === null) return null;
  const profile = await readProfile(profileNameOf(state));
  const style = resolvePreferences({ profile: layerOf(profile), library: project.library, book: project.book }).values?.checks?.style;
  return { enabled: style?.enabled === true, rules: style?.rules ?? {} };
}

/** M12: the refusal for an AI request above the book's AI level. Nothing was written. @param {string} level @param {string} min */
export const aiLevelRefused = (level, min) => ({
  status: 403,
  body: { error: 'forbidden', code: 'AI_LEVEL', level, needs: min, message: `the AI level of this book is "${level}"; this needs "${min}" or higher (the author sets it in the book's settings); nothing was written` },
});

/** Is `moduleId` on? Unknown books count as on (the route itself answers 404). @param {any} repository @param {any} state @param {string} moduleId @param {{ bookId?: string, bookPath?: string }} [which] */
export async function moduleOn(repository, state, moduleId, which = {}) {
  const states = await moduleStates(repository, state, which);
  return states === null ? true : states[moduleId]?.on !== false;
}

/** The refusal for a write whose module is off. Nothing was written. @param {string} moduleId */
export const moduleOff = (moduleId) => ({
  status: 403,
  body: { error: 'MODULE_OFF', code: 'MODULE_OFF', module: moduleId, message: `the ${moduleId} module is turned off here; nothing was written` },
});

/**
 * Refuse a write route whose module is off (null = go ahead). Used for every write route, the uploads included.
 * @param {any} repository @param {any} state @param {{ route: string, bookId?: string }} match
 */
export async function checkModule(repository, state, match) {
  const id = moduleOfRoute(match.route);
  if (id === null) return null;
  const scope = match.bookId ? { bookId: match.bookId } : {};
  if (await moduleOn(repository, state, id, scope)) return null;
  // M10: the Plan tab is a canvas, so canvas writes are on when the board OR the planner is on
  if (id === 'board' && (await moduleOn(repository, state, 'planner', scope))) return null;
  return moduleOff(id);
}

/** The gate the repository asks about receipts (a save records no receipt while the module is off for its book). @param {any} state */
export const receiptsGate = (repository, state) => (moduleId, { bookPath }) => moduleOn(repository, state, moduleId, { bookPath });

/** GET /api/preferences[?book=<id>]: every layer, the resolved values, where each came from, the modules and any warnings. @param {any} repository @param {any} state @param {URLSearchParams} params */
export async function handlePreferencesRead(repository, state, params) {
  const bookId = params.get('book');
  const project = await repository.getPreferences(bookId ? { bookId } : {});
  if (project === null) return NOT_FOUND;
  const name = profileNameOf(state);
  const profile = (await readProfile(name)) ?? {};
  const layers = { library: project.library, book: project.book, profile: layerOf(profile) };
  const { values, sources, order } = resolvePreferences(layers);
  const modules = resolveModules(layers);
  const warnings = [];
  if (!modules.receipts.on) warnings.push({ module: 'receipts', code: 'RECEIPTS_GAP', message: 'Receipts are off: nothing new is recorded, so the provenance chain gets a gap: changes made while they are off have no receipts of their own.' });
  if (!modules.ai.on) warnings.push({ module: 'ai', code: 'AI_OFF', message: 'AI is off: StoryForge will never call the AI transport.' });
  return {
    status: 200,
    body: {
      profile: { name, names: await ensureListed(name), customThemes: profile.customThemes ?? {}, layouts: profile.layouts ?? {} },
      layers,
      effective: values,
      sources,
      order,
      modules,
      warnings,
      moduleIds: MODULE_IDS,
    },
  };
}

/** The profile names that exist, plus the one in use (it may not be saved yet). @param {string} name */
async function ensureListed(name) {
  const names = await listProfiles();
  return names.includes(name) ? names : [...names, name].sort();
}

/**
 * The profile write routes: PUT /api/profile (profile-save), POST /api/profile/switch (profile-switch), DELETE /api/profiles/:name (profile-delete).
 * None of them touches a library: they write only the per-machine profile file.
 * @param {{ route: string, name?: string }} match @param {Record<string, any>} body @param {any} state
 */
export async function handleProfileWrite(match, body, state) {
  switch (match.route) {
    case 'profile-save': {
      const name = profileNameOf(state);
      const current = (await readProfile(name)) ?? {};
      const next = { ...current };
      for (const [key, value] of Object.entries(body)) {
        if (value === null) delete next[key];
        else next[key] = value;
      }
      const problems = profileProblems(next);
      if (problems.length > 0) return { status: 400, body: { error: 'bad_request', code: 'BAD_PROFILE', message: `${problems[0].location}: ${problems[0].message}`, problems } };
      const r = await writeProfile(name, { schema: 'storyforge.profile/v1', ...next });
      return r.ok ? { status: 200, body: { ok: true, profile: name } } : badRequest(r.message, r.code);
    }
    case 'profile-switch': {
      if (typeof body.name !== 'string' || !isProfileName(body.name)) return badRequest('name must be a profile name (lower-case letters, digits, hyphen or underscore)');
      if (body.create !== undefined && typeof body.create !== 'boolean') return badRequest('create must be true or false');
      if (!(await listProfiles()).includes(body.name)) {
        if (body.create !== true && body.name !== DEFAULT_PROFILE) return NOT_FOUND;
        const r = await writeProfile(body.name, { schema: 'storyforge.profile/v1' });
        if (!r.ok) return badRequest(r.message, r.code);
      }
      state.profile = body.name;
      return { status: 200, body: { ok: true, profile: body.name } };
    }
    case 'profile-delete': {
      const name = match.name ?? '';
      if (name === profileNameOf(state)) return { status: 409, body: { error: 'conflict', code: 'PROFILE_IN_USE', message: 'switch to another profile before deleting this one' } };
      return (await deleteProfile(name)) ? { status: 200, body: { ok: true } } : NOT_FOUND;
    }
    default:
      return NOT_FOUND;
  }
}

/**
 * M13-J05: the effective `interior` layout of a book (resolved like any project key: built-in < profile < library < book; a layer that names only some keys keeps the defaults for the
 * rest). Null for an unknown book.
 * @param {any} repository @param {any} state @param {string} bookId @returns {Promise<Record<string, any> | null>}
 */
export async function interiorOf(repository, state, bookId) {
  const project = typeof repository.getPreferences === 'function' ? await repository.getPreferences({ bookId }) : null;
  if (project === null) return null;
  const profile = await readProfile(profileNameOf(state));
  const resolved = resolvePreferences({ profile: layerOf(profile), library: project.library, book: project.book }).values?.interior;
  return { ...INTERIOR_DEFAULTS, ...(resolved ?? {}) };
}
