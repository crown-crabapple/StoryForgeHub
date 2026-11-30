// The Library's Templates tab: the tabs and the rows listing built-in and library templates. Pure functions.

/** The Library page's views, in order. */
export const LIBRARY_TABS = [
  { key: 'books', label: 'Books' },
  { key: 'universes', label: 'Universes' },
  { key: 'templates', label: 'Templates' },
];

/** What the Library group says when no template has been saved yet. */
export const NO_LIBRARY_TEMPLATES = 'Save a book as a template from its book actions.';

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What a template radio of the New book dialog carries: the plain name for a built-in one, `library:<name>` for the library's. */
export const templateKey = (t) => (t.source === 'library' ? `library:${t.name}` : t.name);

/** What a template keeps, in words, from the counts /api/templates gives ("Structure only" for an empty one). @param {{ acts?: number, chapters?: number, scenes?: number, beats?: string[] }} t */
export function keepsText(t) {
  const parts = [];
  if (t.acts > 0) parts.push(plural(t.acts, 'act'));
  if (t.chapters > 0) parts.push(plural(t.chapters, 'chapter'));
  if (t.scenes > 0) parts.push(plural(t.scenes, 'scene'));
  if (Array.isArray(t.beats) && t.beats.length > 0) parts.push(plural(t.beats.length, 'beat'));
  return parts.length > 0 ? parts.join(' · ') : 'Structure only';
}

/**
 * The rows of the Templates tab, built-in templates first and then the library's, each in the order the API gave them.
 * @param {{ name: string, title?: string, description?: string, beats?: string[], acts?: number, chapters?: number, scenes?: number, source?: 'builtin' | 'library', shadows_builtin?: boolean }[] | null | undefined} templates
 * @returns {{ key: string, name: string, title: string, description: string, source: 'builtin' | 'library', tag: 'Built-in' | 'Library', replacesBuiltin: boolean, keeps: string }[]}
 */
export function templateRows(templates) {
  const rows = (Array.isArray(templates) ? templates : []).map((t) => {
    const source = t.source === 'library' ? 'library' : 'builtin';
    return {
      key: templateKey({ ...t, source }),
      name: t.name,
      title: t.title || t.name,
      description: t.description ?? '',
      source,
      tag: source === 'library' ? 'Library' : 'Built-in',
      replacesBuiltin: source === 'library' && t.shadows_builtin === true,
      keeps: keepsText(t),
    };
  });
  return [...rows.filter((r) => r.source === 'builtin'), ...rows.filter((r) => r.source === 'library')];
}
