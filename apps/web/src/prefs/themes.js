// Themes (M07-J04 contract section 2). `dark` is the reference theme of theme/tokens.css and stays the default; `light` and `high-contrast` replace its colour tokens
// (nothing else: spacing, radii and type stay the same); a custom theme is a map from the same token names to #RRGGBB colours, kept in the profile.
// Every built-in theme passes the contrast pairs below (test/contrast.test.mjs runs them again with its own colour maths). Pure.

/** The colour tokens of theme/tokens.css a theme may set. Same list as @storyforge/format THEME_TOKENS (a test compares them). */
export const THEME_TOKENS = ['--bg', '--surface', '--surface-2', '--divider', '--border', '--text', '--text-2', '--text-3', '--muted', '--accent', '--accent-ink', '--danger', '--warning', '--ok'];

/** The reference dark theme: the values of theme/tokens.css (a test compares them). */
export const DARK = Object.freeze({
  '--bg': '#120F0B',
  '--surface': '#1A1510',
  '--surface-2': '#241C15',
  '--divider': '#2A2119',
  '--border': '#3A2F25',
  '--text': '#F0E7DA',
  '--text-2': '#DDD0BF',
  '--text-3': '#B9AA98',
  '--muted': '#A8998A',
  '--accent': '#E3A466',
  '--accent-ink': '#1A1108',
  '--danger': '#E8665C',
  '--warning': '#E8B050',
  '--ok': '#7CC67F',
});

export const LIGHT = Object.freeze({
  '--bg': '#E7E1D7',
  '--surface': '#F5F0E7',
  '--surface-2': '#EAE3D9',
  '--divider': '#D6CEC1',
  '--border': '#C9BEB0',
  '--text': '#302B25',
  '--text-2': '#3D372F',
  '--text-3': '#574F46',
  '--muted': '#655C52',
  '--accent': '#583511',
  '--accent-ink': '#FFFFFF',
  '--danger': '#A12B2B',
  '--warning': '#6B4700',
  '--ok': '#17592F',
});

export const HIGH_CONTRAST = Object.freeze({
  '--bg': '#000000',
  '--surface': '#0A0A0A',
  '--surface-2': '#161616',
  '--divider': '#8C8C8C',
  '--border': '#8C8C8C',
  '--text': '#FFFFFF',
  '--text-2': '#F5F5F5',
  '--text-3': '#E0E0E0',
  '--muted': '#CFCFCF',
  '--accent': '#FFD400',
  '--accent-ink': '#000000',
  '--danger': '#FF7A7A',
  '--warning': '#FFB454',
  '--ok': '#6EE7A0',
});

/**
 * The v3 tokens that differ per theme besides THEME_TOKENS (a custom theme does not edit these: it keeps the dark values). Every other v3 token (type, space, radius, density,
 * layout, the soft status tints) is the same in all themes and lives in theme/tokens.css only. Values are CSS, not always #RRGGBB (scrim, shadows, the focus ring).
 */
export const EXTRA_TOKENS = [
  '--surface-sunken', '--surface-overlay', '--scrim', '--border-strong', '--selection-text', '--selection-bg',
  '--paper-bg', '--paper-text', '--paper-muted', '--paper-selection', '--paper-focus',
  '--accent-hover', '--active-bg', '--active-border', '--info', '--focus-ring', '--shadow-1', '--shadow-2', '--shadow-3',
];

/** The dark values of the extra tokens: the values of theme/tokens.css (a test compares them). */
export const DARK_EXTRA = Object.freeze({
  '--surface-sunken': '#0E0B08',
  '--surface-overlay': '#2A2119',
  '--scrim': 'rgb(0 0 0 / 0.6)',
  '--border-strong': '#8A7A68',
  '--selection-text': '#F0E7DA',
  '--selection-bg': '#5A3A1D',
  '--paper-bg': '#F3EBDD',
  '--paper-text': '#2A2118',
  '--paper-muted': '#6B5A44',
  '--paper-selection': '#E6CF9F',
  '--paper-focus': '#8A5A00',
  '--accent-hover': '#F3C48E',
  '--active-bg': '#5A3A1D',
  '--active-border': '#A8682F',
  '--info': '#7FB2E5',
  '--focus-ring': 'var(--accent)',
  '--shadow-1': '0 1px 2px rgb(0 0 0 / 0.25)',
  '--shadow-2': '0 6px 24px rgb(0 0 0 / 0.35)',
  '--shadow-3': '0 8px 24px rgb(0 0 0 / 0.5)',
});

export const LIGHT_EXTRA = Object.freeze({
  '--surface-sunken': '#DDD6CA',
  '--surface-overlay': '#FBF8F2',
  '--scrim': 'rgb(32 28 24 / 0.45)',
  '--border-strong': '#7A7165',
  '--selection-text': '#302B25',
  '--selection-bg': '#E9D4B9',
  '--paper-bg': '#FFFAF0',
  '--paper-text': '#272017',
  '--paper-muted': '#6B5A44',
  '--paper-selection': '#EBD3A3',
  '--paper-focus': '#8A5A00',
  '--accent-hover': '#44290C',
  '--active-bg': '#E9D4B9',
  '--active-border': '#8A5A2C',
  '--info': '#174E85',
  '--focus-ring': '#583511',
  '--shadow-1': '0 1px 2px rgb(48 43 37 / 0.12)',
  '--shadow-2': '0 6px 24px rgb(48 43 37 / 0.16)',
  '--shadow-3': '0 8px 24px rgb(48 43 37 / 0.22)',
});

export const HIGH_CONTRAST_EXTRA = Object.freeze({
  '--surface-sunken': '#000000',
  '--surface-overlay': '#1A1A1A',
  '--scrim': 'rgb(0 0 0 / 0.85)',
  '--border-strong': '#BDBDBD',
  '--selection-text': '#000000',
  '--selection-bg': '#FFD400',
  '--paper-bg': '#FFFFFF',
  '--paper-text': '#000000',
  '--paper-muted': '#3A3A3A',
  '--paper-selection': '#FFD400',
  '--paper-focus': '#0033B3',
  '--accent-hover': '#FFE45C',
  '--active-bg': '#2A2A00',
  '--active-border': '#FFD400',
  '--info': '#7DC4FF',
  '--focus-ring': '#FFD400',
  '--shadow-1': '0 0 0 1px var(--border-strong)',
  '--shadow-2': '0 0 0 2px var(--border-strong)',
  '--shadow-3': '0 0 0 2px var(--text)',
});

/**
 * The dark paper (`typography.paper: dark`): every paper colour, marks included, for a dark sheet behind the manuscript. High contrast keeps black and white; every other
 * theme (light and custom ones too) gets the warm dark sheet. Pairs: text and muted text 4.5:1 on the paper, text 4.5:1 on the selection, the focus ring 3:1, and the marks
 * (danger, warning, ok) 4.5:1 (test/paper-color.test.mjs).
 */
export const DARK_PAPER = Object.freeze({
  warm: Object.freeze({
    '--paper-bg': '#1C1611',
    '--paper-text': '#EDE3D4',
    '--paper-muted': '#B8A892',
    '--paper-selection': '#5A3A1D',
    '--paper-focus': '#E3A466',
    '--paper-danger': '#F2948A',
    '--paper-warning': '#E6B85C',
    '--paper-ok': '#86CF98',
  }),
  'high-contrast': Object.freeze({
    '--paper-bg': '#000000',
    '--paper-text': '#FFFFFF',
    '--paper-muted': '#D6D6D6',
    '--paper-selection': '#0033B3',
    '--paper-focus': '#FFD400',
    '--paper-danger': '#FF8A80',
    '--paper-warning': '#FFD400',
    '--paper-ok': '#7CFC9A',
  }),
});

/** The dark paper's colours for a theme (its resolved name). @param {string} themeName @returns {Record<string, string>} */
export const darkPaper = (themeName) => ({ ...(themeName === 'high-contrast' ? DARK_PAPER['high-contrast'] : DARK_PAPER.warm) });

/** The built-in themes by name, with their label and the `color-scheme` the browser should assume. `extra` is the per-theme v3 tokens beyond `tokens`. */
export const BUILTIN_THEMES = [
  { name: 'dark', label: 'Dark (reference)', scheme: 'dark', tokens: DARK, extra: DARK_EXTRA },
  { name: 'light', label: 'Light', scheme: 'light', tokens: LIGHT, extra: LIGHT_EXTRA },
  { name: 'high-contrast', label: 'High contrast', scheme: 'dark', tokens: HIGH_CONTRAST, extra: HIGH_CONTRAST_EXTRA },
];

const HEX = /^#[0-9A-Fa-f]{6}$/;

/** @param {string} hex @returns {[number, number, number]} */
const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const lin = (c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const luminance = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
/** WCAG contrast ratio between two #RRGGBB colours. @param {string} a @param {string} b */
export function contrastRatio(a, b) {
  const x = luminance(rgb(a));
  const y = luminance(rgb(b));
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const lightness = (hex) => {
  const y = luminance(rgb(hex));
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (y * 24389) / 27;
};
/** `fg` at `alpha` over `bg`, as a hex colour. */
const overHex = (fg, alpha, bg) => {
  const f = rgb(fg);
  const b = rgb(bg);
  return `#${f.map((v, i) => Math.round(v * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`;
};

const SURFACES = ['--bg', '--surface', '--surface-2'];

/**
 * The colour pairs a theme must satisfy (the M02-J01 token reference and the M06-J03 rules): text 4.5:1 on every surface, --muted 4.5:1 on --bg and --surface,
 * the accent as text 4.5:1 (also on its own 16% tint), ink on the accent 4.5:1, state colours 4.5:1, and danger at least 10 L* away from the accent (never hue alone).
 * @param {Record<string, string>} tokens a full token map
 * @returns {{ pair: string, ratio: number, min: number }[]} the pairs that fail, with the ratio they reach (empty = the theme passes)
 */
export function checkTheme(tokens) {
  /** @type {{ pair: string, ratio: number, min: number }[]} */
  const fails = [];
  const need = (fg, bgName, bg, min) => {
    const ratio = contrastRatio(fg.value, bg);
    if (ratio < min) fails.push({ pair: `${fg.name} on ${bgName}`, ratio: Math.round(ratio * 100) / 100, min });
  };
  const t = (name) => ({ name, value: tokens[name] });
  for (const name of ['--text', '--text-2', '--text-3']) for (const s of SURFACES) need(t(name), s, tokens[s], 4.5);
  for (const s of ['--bg', '--surface']) need(t('--muted'), s, tokens[s], 4.5);
  need(t('--accent-ink'), '--accent', tokens['--accent'], 4.5);
  for (const s of SURFACES) need(t('--accent'), s, tokens[s], 4.5);
  for (const s of ['--bg', '--surface']) {
    const tint = overHex(tokens['--accent'], 0.16, tokens[s]);
    need(t('--accent'), `the accent tint over ${s}`, tint, 4.5);
    need(t('--text-3'), `the accent tint over ${s}`, tint, 4.5);
  }
  for (const name of ['--danger', '--warning', '--ok']) for (const s of SURFACES) need(t(name), s, tokens[s], 4.5);
  const diff = Math.abs(lightness(tokens['--danger']) - lightness(tokens['--accent']));
  if (diff < 10) fails.push({ pair: '--danger differs from --accent by lightness', ratio: Math.round(diff * 10) / 10, min: 10 });
  return fails;
}

/**
 * The v3 pairs of a built-in theme (token map section 5): the manuscript paper (text and muted text 4.5:1 on the paper, text on the paper selection 4.5:1, the paper focus ring 3:1)
 * and every status colour on its own 14% soft background over --bg and --surface (text 4.5:1, mark 3:1; --info is checked on the surfaces too).
 * @param {Record<string, string>} tokens a full token map @param {Record<string, string>} extra the theme's extra tokens (EXTRA_TOKENS)
 * @returns {{ pair: string, ratio: number, min: number }[]} the pairs that fail (empty = the theme passes)
 */
export function checkThemeExtras(tokens, extra) {
  /** @type {{ pair: string, ratio: number, min: number }[]} */
  const fails = [];
  const need = (pair, fg, bg, min) => {
    const ratio = contrastRatio(fg, bg);
    if (ratio < min) fails.push({ pair, ratio: Math.round(ratio * 100) / 100, min });
  };
  need('--paper-text on --paper-bg', extra['--paper-text'], extra['--paper-bg'], 4.5);
  need('--paper-muted on --paper-bg', extra['--paper-muted'], extra['--paper-bg'], 4.5);
  need('--paper-text on --paper-selection', extra['--paper-text'], extra['--paper-selection'], 4.5);
  need('--paper-focus on --paper-bg', extra['--paper-focus'], extra['--paper-bg'], 3);
  const status = { '--danger': tokens['--danger'], '--warning': tokens['--warning'], '--ok': tokens['--ok'], '--info': extra['--info'] };
  for (const [name, fg] of Object.entries(status)) {
    for (const s of ['--bg', '--surface']) {
      const soft = overHex(fg, 0.14, tokens[s]);
      need(`${name} on its soft background over ${s}`, fg, soft, 4.5);
      need(`${name} mark on its soft background over ${s}`, fg, soft, 3);
      need(`--text on the ${name} soft background over ${s}`, tokens['--text'], soft, 4.5);
    }
    need(`${name} on --surface-overlay`, fg, extra['--surface-overlay'], 4.5);
  }
  need('--selection-text on --selection-bg', extra['--selection-text'], extra['--selection-bg'], 4.5);
  for (const s of ['--bg', '--surface', '--surface-2', '--surface-overlay', '--surface-sunken']) need(`--border-strong on ${s}`, extra['--border-strong'], tokens[s] ?? extra[s], 3);
  return fails;
}

/**
 * A full token map for a theme name: a built-in, or `custom:<name>` looked up in the profile's custom themes (laid over the dark reference, so a theme may set only some tokens).
 * An unknown name gives the dark reference.
 * @param {string} name @param {Record<string, Record<string, string>>} [custom]
 * @returns {{ name: string, scheme: 'dark' | 'light', tokens: Record<string, string>, extra: Record<string, string> }}
 */
export function resolveTheme(name, custom = {}) {
  const builtin = BUILTIN_THEMES.find((t) => t.name === name);
  if (builtin) return { name: builtin.name, scheme: /** @type {'dark' | 'light'} */ (builtin.scheme), tokens: { ...builtin.tokens }, extra: { ...builtin.extra } };
  // `custom:<name>` is the profile's own theme; `ext:<extension>:<name>` is one an approved extension contributes (the caller adds it to `custom` under that whole key)
  if (typeof name === 'string' && (name.startsWith('custom:') || name.startsWith('ext:'))) {
    const own = custom[name.startsWith('ext:') ? name : name.slice('custom:'.length)];
    if (own && typeof own === 'object') {
      const tokens = { ...DARK };
      for (const [k, v] of Object.entries(own)) if (THEME_TOKENS.includes(k) && HEX.test(v)) tokens[k] = v;
      // a custom theme draws as light when its page colour is
      return { name, scheme: lightness(tokens['--bg']) > 50 ? 'light' : 'dark', tokens, extra: { ...DARK_EXTRA } };
    }
  }
  return { name: 'dark', scheme: 'dark', tokens: { ...DARK }, extra: { ...DARK_EXTRA } };
}

/**
 * Check a custom theme before it can be applied: bad token names or colours, and every failing contrast pair with its ratio.
 * @param {Record<string, unknown>} map token name -> colour
 * @returns {{ problems: string[], fails: { pair: string, ratio: number, min: number }[], tokens: Record<string, string> }}
 */
export function checkCustomTheme(map) {
  const problems = [];
  const tokens = { ...DARK };
  for (const [k, v] of Object.entries(map ?? {})) {
    if (!THEME_TOKENS.includes(k)) problems.push(`${k} is not a theme token`);
    else if (typeof v !== 'string' || !HEX.test(v)) problems.push(`${k} must be a colour like #1A2B3C`);
    else tokens[k] = v.toUpperCase();
  }
  return { problems, fails: problems.length > 0 ? [] : checkTheme(tokens), tokens };
}

/** The text of an exported custom theme (a `.json` file the author can share). @param {string} name @param {Record<string, string>} tokens */
export function exportTheme(name, tokens) {
  const own = Object.fromEntries(THEME_TOKENS.filter((k) => tokens[k] !== undefined).map((k) => [k, tokens[k]]));
  return `${JSON.stringify({ schema: 'storyforge.theme/v1', name, tokens: own }, null, 2)}\n`;
}

/**
 * Read an exported theme. Nothing is applied here: the caller runs checkCustomTheme on `tokens` and shows any failing pair first.
 * @param {string} text @returns {{ ok: true, name: string, tokens: Record<string, string> } | { ok: false, message: string }}
 */
export function importTheme(text) {
  let v;
  try {
    v = JSON.parse(text);
  } catch {
    return { ok: false, message: 'That file is not valid JSON.' };
  }
  if (v === null || typeof v !== 'object' || v.schema !== 'storyforge.theme/v1') return { ok: false, message: 'That file is not a StoryForge theme (schema storyforge.theme/v1).' };
  if (typeof v.name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 _-]{0,39}$/.test(v.name)) return { ok: false, message: 'The theme needs a name of 1 to 40 letters, digits, spaces, hyphens or underscores.' };
  if (v.tokens === null || typeof v.tokens !== 'object' || Array.isArray(v.tokens)) return { ok: false, message: 'The theme needs a "tokens" object.' };
  const checked = checkCustomTheme(v.tokens);
  if (checked.problems.length > 0) return { ok: false, message: checked.problems[0] };
  return { ok: true, name: v.name, tokens: Object.fromEntries(Object.entries(v.tokens).map(([k, c]) => [k, String(c).toUpperCase()])) };
}
