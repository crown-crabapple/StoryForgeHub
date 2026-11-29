# StoryForge v3 semantic token map

Phase 0 design-token map: today's CSS mapped to named semantic tokens for the dark, light and high-contrast themes, with measured WCAG 2.1 contrast. This is a plan document. No source file was changed. Nothing here is shipped until it is ported into `apps/web/src/theme/tokens.css` and `apps/web/src/prefs/themes.js` by a later job.

Sources read: `apps/web/src/theme/tokens.css`, `theme/base.css`, `styles.css`, `responsive.css` and the other CSS files under `apps/web/src`; `apps/web/src/prefs/themes.js` and `appearance.js`; `docs/contracts/M02-J01-visual-system.md`; `docs/plans/v3/phase0/prototype/StoryForgeHub_Prototype_Visual.html` (CSS text only, never executed).

## 1. Inventory of today

### 1.1 Tokens in `tokens.css`

Colour: `--bg --surface --surface-2 --divider --border --text --text-2 --text-3 --muted --accent --accent-soft --accent-ink --danger --warning --ok`. Type: `--font-ui --font-prose --fs-12/13/14/15/17 --fs-h3/h2/h1 --fs-prose --lh-prose --measure`. Space `--s1..--s8`. Radius `--r-control --r-input --r-card`. Focus `--focus --focus-offset`. Layout `--rail --inspector --topbar`. Four `[data-accent]` presets (`#E0A64B`, `#E8743B`, `#6FA8DC`, `#7FB685`); `#E8743B` also swaps `--danger` to `#FF9A9A`.

Used but not defined in `tokens.css`: `--para-space`, `--ls-prose` (set at runtime by `appearance.js`), `--font-mono` (used 3 times with a `monospace` fallback), `--success` (1 use, falls back to `--border`), `--label` (1 use, falls back to `--muted`), `--paper-pad` and `--cv-*` (local to `styles.css` / `canvas.css`).

Most used tokens (`var(--x)` counts across all CSS): `--s2` 360, `--s3` 296, `--s1` 164, `--text` 144, `--s4` 137, `--text-3` 119, `--fs-13` 119, `--border` 119, `--divider` 110, `--accent` 110, `--surface` 83, `--muted` 80, `--warning` 47, `--bg` 42, `--danger` 28, `--ok` 25, `--accent-soft` 22.

### 1.2 Themes that exist (`prefs/themes.js`)

Three built-in themes exist and ship today: `dark` (the reference, equal to `tokens.css`), `light` and `high-contrast`. Each is a map over the same 14 colour tokens (`THEME_TOKENS`); nothing else (space, radius, type) varies. A theme is applied by writing the changed tokens as CSS variables onto the root (`appearance.js` `cssVariables` / `cssText`); there is no `data-theme` attribute and no `prefers-color-scheme` or `prefers-contrast` rule in any CSS file. Custom themes are token maps over the dark reference, checked by `checkTheme` (contrast pairs listed in `themes.js`). There is no density mechanism today (no `data-density`, no row-height token). Manuscript typography (family, size, leading, paragraph spacing, tracking, measure) is already user-settable independent of the theme through `--font-prose --fs-prose --lh-prose --para-space --ls-prose --measure`; manuscript colour is not independent (prose is painted with `--text-2` on `--bg`).

### 1.3 Hard-coded colour literals per CSS file

Counted with `#rgb/#rrggbb/#rrggbbaa`, `rgb()/rgba()`, `hsl()/hsla()`, comments excluded, under `apps/web/src`.

| File | Literals | Distinct |
|---|---|---|
| `theme/tokens.css` (the definitions) | 23 | 18 |
| `styles.css` | 8 | 4 |
| `canvas/canvas.css` | 2 | 2 |
| `planner/synopsis.css` | 2 | 2 |
| `chapter/chapter.css` | 1 | 1 |
| `responsive.css` | 1 | 1 |
| `canvas/plan/plan.css`, `insights/insights.css`, `planner/clue.css`, `planner/series.css`, `planning/plan-badges.css`, `theme/base.css`, `workspace/workspace.css` | 0 each | 0 |
| **Total** | **37** | **26** |

Outside `tokens.css` only 14 literals (8 distinct) remain, so the CSS is already almost entirely token-driven. There are also 12 `color-mix()` calls outside `tokens.css` (`styles.css` 12, `canvas.css` 4, `insights.css` 3 counted by line; they mix tokens, so they are not literals). `themes.js` holds 42 further hex literals (14 tokens x 3 themes) that are JS data, not CSS.

The top 20 literals by frequency, with file counts, are in section 6.

## 2. Prototype extract

From the two `:root` blocks of `StoryForgeHub_Prototype_Visual.html` (the second block overrides the first and is the visible look). The prototype has no explicit ok / warning / danger colours; the only status-like colours are the diff tints `#793d37` (red) and `#527e55` (green) at about 17% alpha with borders `#a46659` / `#6c9874`.

| Prototype var | Dark | Light | Use |
|---|---|---|---|
| `--bg` | `#161718` | `#e7e1d7` | app background |
| `--panel` | `#1e1f20` | `#f5f0e7` | panels |
| `--raised` | `#28292a` | `#eae3d9` | raised / inputs |
| `--line` | `#3b3a38` | `#c9beb0` | borders |
| `--text` | `#eeeae2` | `#302b25` | text |
| `--muted` | `#aaa6a0` | `#6b6259` | secondary text |
| `--accent` | `#e5ad72` | `#935b2e` | accent |
| `--sel` | `#493522` | `#e9d4b9` | selected fill |
| `--paper` | `#f3e7d0` (gradient `#f7ebd5` to `#efe0c6`) | `#fffaf0` | manuscript sheet |
| `--ink` | `#282017` (paper text `#272017`) | `#272017` | prose ink |

Other prototype colours: paper chrome `#d5c5a8` rule, `#ead9bd` pill/toolbar fill, `#69533a`/`#77644c` muted-on-paper, primary button gradient `#725034` to `#493522` with text `#fff0db` and border `#a97645`.

Measured on the prototype's own pairs: dark text on panel 13.76:1, muted on panel 6.82:1, accent on panel 8.30:1; light muted on panel 5.26:1 but light accent `#935b2e` on `--bg` is 4.28:1 (below 4.5:1) and light muted on raised is 4.69:1. Prototype borders (`--line`) are 1.45:1 (dark) and 1.61:1 (light) on the panel, so they are decorative only.

Type scale used by the prototype (px, with use counts): 10 (1), 11 (8, uppercase section labels and rail), 12 (3), 13 (2, base in the second block), 14 (6), 15 (1), 16 (2), 17 (2, prose), 19 (1, prose in block one), 20 (3), 21 (1), 22 (3), 24 (1), 25 (3), 26 (1), 27 (1), 30 (2, h1), 36 (1, hero). Families: chrome `system-ui` / `"Segoe UI"`, serif `Georgia` for brand, headings, stats and prose. Prose leading 1.72 (17px) and 1.8 (19px); chrome 1.42-1.5. Radii used: 4, 5, 6, 7, 8, 9 and 20 (pills). Shadows: `0 6px 20px #0002`, `0 3px 10px #0004` (paper), `0 15px 60px #0008` (dialog). Layout: header 45px, mode bar 48px, tool rail 66px (58 at 1350px, 48 at 1050px), explorer 260px (220, 170), inspector 310px (270, 205).

Mapping decisions taken from it: the near-black warm neutrals and the cream paper are adopted for dark chrome and paper; sizes below 12px are not adopted (the prototype's 10 and 11px labels would be the smallest text in the app; the existing floor `--fs-12` is kept); odd radii and spacings snap to the existing 4px grid and the three existing radii plus two new ones.

## 3. Legend

| Status | Meaning |
|---|---|
| Existing | The name is in `tokens.css` today and the value in the table equals today's value. |
| Existing, value Accepted (owner 2026-11-28) | The name is kept; the value in one or more themes is new. The "Current token" column shows what it replaces. The owner accepted these values on 2026-11-28. |
| Accepted (owner 2026-11-28) | A new colour name for a gap, including the `--paper-*` tokens. The owner accepted the warmer dark palette and the cream paper behind manuscript prose on 2026-11-28. |
| Proposed | A new name for a gap that is not a colour (border width, shadow, font, type size, line height, radius, row height, layout width). New names are grouped by prefix: `--surface-*`, `--paper-*`, `--border-*`, `--accent-*`, `--<status>-soft`, `--selection-*`, `--focus-ring`, `--shadow-N`, `--row-h-*`, `--font-*`, `--r-*`, `--fs-*`, `--lh-*`. |

Rules the map follows: existing names are never renamed; the palette is the same set of names in all three themes so `THEME_TOKENS` in `themes.js` only needs the new names appended; manuscript tokens (`--paper-*`, `--font-prose`, `--fs-prose`, `--lh-prose`, `--measure`, `--para-space`, `--ls-prose`) are separate from chrome tokens and are never derived from a chrome token at runtime; non-colour tokens (type, space, radius, density, layout) are identical in all three themes. A `soft` background is the foreground at 14% alpha (`--accent-soft` stays at 16%) with `transparent`, which is why the contrast table measures each text colour over the real composite on `--bg` and on `--surface`.

## 4. Token map

| Semantic token | Role | Current token it replaces | Dark | Light | High contrast | Status |
|---|---|---|---|---|---|---|
| **Surface** | | | | | | |
| `--bg` | app background, page behind panels | `--bg` | `#161718` | `#E7E1D7` | `#000000` | Existing, value Accepted (owner 2026-11-28) |
| `--surface` | panel (rail, inspector, cards, top bar) | `--surface` | `#1E1F20` | `#F5F0E7` | `#0A0A0A` | Existing, value Accepted (owner 2026-11-28) |
| `--surface-2` | raised / hover fill | `--surface-2` | `#28292A` | `#EAE3D9` | `#161616` | Existing, value Accepted (owner 2026-11-28) |
| `--surface-sunken` | inset wells: inputs, code, editor gutter | none (inputs use `--bg`) | `#101112` | `#DDD6CA` | `#000000` | Accepted (owner 2026-11-28) |
| `--surface-overlay` | dialogs, menus, popovers | none (uses `--surface`) | `#2C2E2F` | `#FBF8F2` | `#1A1A1A` | Accepted (owner 2026-11-28) |
| `--scrim` | backdrop behind modal / drawer | literals `rgb(0 0 0 / 0.6)` and `55%` | `rgb(0 0 0 / 0.6)` | `rgb(32 28 24 / 0.45)` | `rgb(0 0 0 / 0.85)` | Accepted (owner 2026-11-28) |
| **Text (chrome)** | | | | | | |
| `--text` | primary text, headings | `--text` | `#EEEAE2` | `#302B25` | `#FFFFFF` | Existing, value Accepted (owner 2026-11-28) |
| `--text-2` | reading text on chrome surfaces (not manuscript paper) | `--text-2` | `#D9D4CA` | `#3D372F` | `#F5F5F5` | Existing, value Accepted (owner 2026-11-28) |
| `--text-3` | secondary text | `--text-3` | `#B5B0A7` | `#574F46` | `#E0E0E0` | Existing, value Accepted (owner 2026-11-28) |
| `--muted` | labels, captions, placeholders | `--muted` | `#A8A39A` | `#655C52` | `#CFCFCF` | Existing, value Accepted (owner 2026-11-28) |
| `--accent-ink` | text on accent fill (text on accent) | `--accent-ink` | `#141414` | `#FFFFFF` | `#000000` | Existing |
| `--selection-text` | text inside a selection in chrome | none | `#EEEAE2` | `#302B25` | `#000000` | Accepted (owner 2026-11-28) |
| **Manuscript paper (independent of chrome theme)** | | | | | | |
| `--paper-bg` | paper sheet behind prose | none (prose sits on `--bg`) | `#F3EBDD` | `#FFFAF0` | `#FFFFFF` | Accepted (owner 2026-11-28) |
| `--paper-text` | prose ink | none (`--text-2` today) | `#2A2118` | `#272017` | `#000000` | Accepted (owner 2026-11-28) |
| `--paper-muted` | comments, notes, dimmed markup on paper | none | `#6B5A44` | `#6B5A44` | `#3A3A3A` | Accepted (owner 2026-11-28) |
| `--paper-selection` | selection highlight on paper | none | `#E6CF9F` | `#EBD3A3` | `#FFD400` | Accepted (owner 2026-11-28) |
| `--paper-focus` | focus ring on paper (the accent fails 3:1 on cream) | none | `#8A5A00` | `#8A5A00` | `#0033B3` | Accepted (owner 2026-11-28) |
| **Accent** | | | | | | |
| `--accent` | brand, links, active state, filled buttons | `--accent` | `#E0A64B` | `#583511` | `#FFD400` | Existing, value Accepted (owner 2026-11-28) |
| `--accent-hover` | hover of accent fill / link | none | `#EDB963` | `#44290C` | `#FFE45C` | Accepted (owner 2026-11-28) |
| `--accent-soft` | tinted fill: selected row, active tab | `--accent-soft` | `color-mix(in srgb, var(--accent) 16%, transparent)` | `color-mix(in srgb, var(--accent) 16%, transparent)` | `color-mix(in srgb, var(--accent) 16%, transparent)` | Existing |
| `--accent-ink` | text on accent (listed under Text) | `--accent-ink` | `#141414` | `#FFFFFF` | `#000000` | Existing |
| **Status (fg and soft background)** | | | | | | |
| `--ok` | success, saved, healthy: foreground, icon, outline | `--ok` (and undefined `--success`) | `#6FCF8E` | `#17592F` | `#6EE7A0` | Existing, value Accepted (owner 2026-11-28) |
| `--ok-soft` | success, saved, healthy: background tint | ad-hoc `color-mix` at 10-16% and `rgb(...)` literals | `color-mix(in srgb, var(--ok) 14%, transparent)` | `color-mix(in srgb, var(--ok) 14%, transparent)` | `color-mix(in srgb, var(--ok) 14%, transparent)` | Accepted (owner 2026-11-28) |
| `--warning` | caution, needs attention: foreground, icon, outline | `--warning` | `#F0C27A` | `#6B4700` | `#FFB454` | Existing, value Accepted (owner 2026-11-28) |
| `--warning-soft` | caution, needs attention: background tint | ad-hoc `color-mix` at 10-16% and `rgb(...)` literals | `color-mix(in srgb, var(--warning) 14%, transparent)` | `color-mix(in srgb, var(--warning) 14%, transparent)` | `color-mix(in srgb, var(--warning) 14%, transparent)` | Accepted (owner 2026-11-28) |
| `--danger` | error, destructive, failed: foreground, icon, outline | `--danger` | `#F06B6F` | `#A12B2B` | `#FF7A7A` | Existing, value Accepted (owner 2026-11-28) |
| `--danger-soft` | error, destructive, failed: background tint | ad-hoc `color-mix` at 10-16% and `rgb(...)` literals | `color-mix(in srgb, var(--danger) 14%, transparent)` | `color-mix(in srgb, var(--danger) 14%, transparent)` | `color-mix(in srgb, var(--danger) 14%, transparent)` | Accepted (owner 2026-11-28) |
| `--info` | neutral notice, help, link-to-docs: foreground, icon, outline | none | `#7FB2E5` | `#174E85` | `#7DC4FF` | Accepted (owner 2026-11-28) |
| `--info-soft` | neutral notice, help, link-to-docs: background tint | ad-hoc `color-mix` at 10-16% and `rgb(...)` literals | `color-mix(in srgb, var(--info) 14%, transparent)` | `color-mix(in srgb, var(--info) 14%, transparent)` | `color-mix(in srgb, var(--info) 14%, transparent)` | Accepted (owner 2026-11-28) |
| **Border / divider** | | | | | | |
| `--divider` | hairline between regions (decorative, exempt from 3:1) | `--divider` | `#2E2E2C` | `#D6CEC1` | `#8C8C8C` | Existing, value Accepted (owner 2026-11-28) |
| `--border` | card and panel edge (decorative) | `--border` | `#3B3A38` | `#C9BEB0` | `#8C8C8C` | Existing, value Accepted (owner 2026-11-28) |
| `--border-strong` | edge of an input, checkbox, outline button (needs 3:1) | none (`--border` fails 3:1 today) | `#8A857D` | `#7A7165` | `#BDBDBD` | Accepted (owner 2026-11-28) |
| `--bw` | default border width | literal `1px` | `1px` | `1px` | `1px` | Proposed |
| `--bw-strong` | selected / emphasised border width | literal `2px` | `2px` | `2px` | `2px` | Proposed |
| **Focus ring** | | | | | | |
| `--focus-ring` | focus ring colour | `--accent` (inside `--focus`) | `#E0A64B` | `#583511` | `#FFD400` | Accepted (owner 2026-11-28) |
| `--focus` | focus shorthand for `outline` (value now refers to `--focus-ring`) | `--focus` = `2px solid var(--accent)` | `2px solid var(--focus-ring)` | `2px solid var(--focus-ring)` | `2px solid var(--focus-ring)` | Existing, value Accepted (owner 2026-11-28) |
| `--focus-offset` | ring offset | `--focus-offset` | `2px` | `2px` | `2px` | Existing |
| **Selection** | | | | | | |
| `--selection-bg` | text selection and `::selection` in chrome | none | `#5A4326` | `#E9D4B9` | `#FFD400` | Accepted (owner 2026-11-28) |
| **Elevation** | | | | | | |
| `--shadow-1` | raised card, canvas node | literal `0 1px 2px rgb(0 0 0 / .25)` (canvas.css) | `0 1px 2px rgb(0 0 0 / .25)` | `0 1px 2px rgb(48 43 37 / .12)` | `0 0 0 1px var(--border-strong)` | Proposed |
| `--shadow-2` | floating card, sticky bar | literal `0 6px 24px rgb(0 0 0 / .35)` (canvas.css) | `0 6px 24px rgb(0 0 0 / .35)` | `0 6px 24px rgb(48 43 37 / .16)` | `0 0 0 2px var(--border-strong)` | Proposed |
| `--shadow-3` | dialog, menu, popover | literal `0 8px 24px rgb(0 0 0 / .5)` (x3 in styles.css) | `0 8px 24px rgb(0 0 0 / .5)` | `0 8px 24px rgb(48 43 37 / .22)` | `0 0 0 2px var(--text)` | Proposed |
| **Type families and scale** | | | | | | |
| `--font-ui` | chrome UI font | `--font-ui` | `'Inter Variable', Inter, system-ui, sans-serif` | `'Inter Variable', Inter, system-ui, sans-serif` | `'Inter Variable', Inter, system-ui, sans-serif` | Existing |
| `--font-prose` | manuscript prose font (user-overridable by M07 typography) | `--font-prose` | `'Literata Variable', Literata, Georgia, serif` | `'Literata Variable', Literata, Georgia, serif` | `'Literata Variable', Literata, Georgia, serif` | Existing |
| `--font-heading` | chrome headings (fixed, NOT user-overridable) | `--font-prose` (base.css `h1` borrows it) | `'Literata Variable', Literata, Georgia, serif` | `'Literata Variable', Literata, Georgia, serif` | `'Literata Variable', Literata, Georgia, serif` | Proposed |
| `--font-mono` | code, counts, ids | referenced as `var(--font-mono, monospace)`, never defined | `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` | `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` | `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` | Proposed |
| `--fs-12 / --fs-13 / --fs-14 / --fs-15 / --fs-17` | chrome UI sizes (caption, small, body, large, lead) | same names | `12 / 13 / 14 / 15 / 17 px` | `12 / 13 / 14 / 15 / 17 px` | `12 / 13 / 14 / 15 / 17 px` | Existing |
| `--fs-h3 / --fs-h2 / --fs-h1` | headings (serif) | same names | `22 / 28 / 30 px` | `22 / 28 / 30 px` | `22 / 28 / 30 px` | Existing |
| `--fs-display` | hero / empty-state title (prototype hero is 36px) | none | `36px` | `36px` | `36px` | Proposed |
| `--fs-prose, --lh-prose, --measure` | manuscript size, leading, line length (runtime-set by `typographyVars`) | same names | `18px, 1.7, 72ch` | `18px, 1.7, 72ch` | `18px, 1.7, 72ch` | Existing |
| `--para-space, --ls-prose` | manuscript paragraph spacing, tracking (set by appearance.js only) | same names, not in tokens.css | `0em, 0em` | `0em, 0em` | `0em, 0em` | Existing |
| `--lh-ui` | chrome line height | literal `1.5` in base.css body | `1.5` | `1.5` | `1.5` | Proposed |
| `--lh-heading` | heading line height | none | `1.25` | `1.25` | `1.25` | Proposed |
| **Spacing (4px base)** | | | | | | |
| `--s1 ... --s8` | spacing steps | same names | `4 / 8 / 12 / 16 / 20 / 24 / 28 / 32 px` | `4 / 8 / 12 / 16 / 20 / 24 / 28 / 32 px` | `4 / 8 / 12 / 16 / 20 / 24 / 28 / 32 px` | Existing |
| **Radius** | | | | | | |
| `--r-control / --r-input / --r-card` | button, input, card | same names | `8 / 10 / 12 px` | `8 / 10 / 12 px` | `8 / 10 / 12 px` | Existing |
| `--r-sm` | chips, thumbnails, code | none (prototype uses 4-5px) | `4px` | `4px` | `4px` | Proposed |
| `--r-pill` | pills, tags (prototype 20px) | none | `999px` | `999px` | `999px` | Proposed |
| **Density (row heights)** | | | | | | |
| `--row-h-compact` | dense lists, tree rows | none | `28px` | `28px` | `28px` | Proposed |
| `--row-h-standard` | default list rows (prototype object-link 36px) | none | `36px` | `36px` | `36px` | Proposed |
| `--row-h-comfortable` | touch, accessibility preset | none | `44px` | `44px` | `44px` | Proposed |
| `--row-h` | active row height; `[data-density=compact|comfortable]` on `<html>` re-points it | none | `var(--row-h-standard)` | `var(--row-h-standard)` | `var(--row-h-standard)` | Proposed |
| **Layout widths** | | | | | | |
| `--rail` | explorer panel (manuscript outline) width; user-resizable 180-480 | `--rail` | `260px` | `260px` | `260px` | Existing |
| `--inspector` | inspector width; user-resizable 240-560 (prototype 310) | `--inspector` | `340px` | `340px` | `340px` | Existing |
| `--tool-rail` | icon tool rail width (prototype 66px, 58/48 when narrow) | none | `66px` | `66px` | `66px` | Proposed |
| `--topbar` | top bar height (prototype header 45px) | `--topbar` | `56px` | `56px` | `56px` | Existing |
| `--modebar` | mode bar height (prototype 48px) | none | `48px` | `48px` | `48px` | Proposed |

Notes on the table:

- `--rail` is the existing name for the manuscript outline panel; in the v3 shell this is the "explorer". No `--explorer` alias is added, to avoid two names for one width. The prototype's 310px inspector is not adopted: the existing 340px is kept (the Planning and Review presets already go wider).
- Density is applied by `[data-density='compact']` / `[data-density='comfortable']` on `<html>` re-pointing `--row-h`; today nothing sets a density, so this is new behaviour, not a rename. 28px compact rows stay above the 24px minimum target size of WCAG 2.2 (informational; the spec targets 2.1 AA).
- `--text-2` keeps its current role (reading text on chrome surfaces). Moving manuscript prose onto `--paper-bg` with `--paper-text` is a visible design change from today (prose on `--bg`). The owner accepted it on 2026-11-28.
- Paper values are given per theme but are a separate set: a future "paper" preference (cream / white / dark) can override the three `--paper-*` colours without touching chrome. In the dark theme the paper stays cream, as in the prototype.
- `--border` and `--divider` are decorative hairlines and are exempt from 3:1 (WCAG 1.4.11 applies to boundaries needed to identify a control). Any control that relies on its border to be found (inputs, checkboxes, outline buttons) must use `--border-strong`.
- Status is never colour alone: each status foreground is paired with an icon and text, and `--danger` is at least 10 L* away from `--accent` in every theme (checked in the table).
- In the light theme `--warning` (`#6B4700`) and `--accent` (`#583511`) are both dark browns. They pass contrast, but they are close in hue, so a warning must always carry its icon and label. The same is true of today's light theme (`#6B4E00` vs `#805200`).

## 5. Contrast

Method: WCAG 2.1 relative luminance, ratio = (L1 + 0.05) / (L2 + 0.05). Thresholds: text 4.5:1; large text and non-text UI (focus ring, control borders, status marks) 3:1. Soft backgrounds are composited at their alpha over the surface they sit on. Pairs are the text tokens on every surface they may appear on, accent as text, ink on accent, each status on every surface and on its own soft tint (with `--text` also on that tint), the manuscript pair set, plus focus ring and `--border-strong` against each surface. Script source is in Appendix A; run `node contrast.mjs` (add `--initial` for the first draft, `--current` for today's values).

```
SUMMARYmode=final theme-pairs evaluated=258 failing=0 table-rows=86
```

| Foreground | On background | Min | dark | light | high-contrast |
|---|---|---|---|---|---|
| `--text` | `--bg` | 4.5 | 14.96 PASS | 10.78 PASS | 21.00 PASS |
| `--text` | `--surface` | 4.5 | 13.76 PASS | 12.35 PASS | 19.80 PASS |
| `--text` | `--surface-2` | 4.5 | 12.15 PASS | 11.01 PASS | 18.10 PASS |
| `--text` | `--surface-sunken` | 4.5 | 15.75 PASS | 9.71 PASS | 21.00 PASS |
| `--text` | `--surface-overlay` | 4.5 | 11.37 PASS | 13.23 PASS | 17.40 PASS |
| `--text-2` | `--bg` | 4.5 | 12.16 PASS | 9.04 PASS | 19.26 PASS |
| `--text-2` | `--surface` | 4.5 | 11.18 PASS | 10.36 PASS | 18.16 PASS |
| `--text-2` | `--surface-2` | 4.5 | 9.87 PASS | 9.23 PASS | 16.60 PASS |
| `--text-2` | `--surface-sunken` | 4.5 | 12.80 PASS | 8.14 PASS | 19.26 PASS |
| `--text-2` | `--surface-overlay` | 4.5 | 9.24 PASS | 11.09 PASS | 15.96 PASS |
| `--text-3` | `--bg` | 4.5 | 8.32 PASS | 6.18 PASS | 15.91 PASS |
| `--text-3` | `--surface` | 4.5 | 7.65 PASS | 7.08 PASS | 15.00 PASS |
| `--text-3` | `--surface-2` | 4.5 | 6.76 PASS | 6.31 PASS | 13.71 PASS |
| `--text-3` | `--surface-sunken` | 4.5 | 8.76 PASS | 5.57 PASS | 15.91 PASS |
| `--text-3` | `--surface-overlay` | 4.5 | 6.32 PASS | 7.58 PASS | 13.18 PASS |
| `--muted` | `--bg` | 4.5 | 7.16 PASS | 5.04 PASS | 13.48 PASS |
| `--muted` | `--surface` | 4.5 | 6.58 PASS | 5.77 PASS | 12.71 PASS |
| `--muted` | `--surface-2` | 4.5 | 5.81 PASS | 5.14 PASS | 11.62 PASS |
| `--muted` | `--surface-sunken` | 4.5 | 7.53 PASS | 4.54 PASS | 13.48 PASS |
| `--muted` | `--surface-overlay` | 4.5 | 5.44 PASS | 6.18 PASS | 11.17 PASS |
| `--selection-text` | `--selection-bg` | 4.5 | 7.73 PASS | 9.74 PASS | 14.67 PASS |
| `--text` | `--accent` 16% tint over `--surface` | 4.5 | 10.08 PASS | 9.39 PASS | 14.33 PASS |
| `--text-3` | `--accent` 16% tint over `--surface` | 4.5 | 5.60 PASS | 5.39 PASS | 10.86 PASS |
| `--text-3` | `--accent` 16% tint over `--bg` | 4.5 | 6.21 PASS | 4.73 PASS | 12.02 PASS |
| `--accent-ink` | `--accent` | 4.5 | 8.53 PASS | 10.87 PASS | 14.67 PASS |
| `--accent-ink` | `--accent-hover` | 4.5 | 10.28 PASS | 13.39 PASS | 16.50 PASS |
| `--accent` | `--bg` | 4.5 | 8.31 PASS | 8.36 PASS | 14.67 PASS |
| `--accent` | `--surface` | 4.5 | 7.65 PASS | 9.57 PASS | 13.83 PASS |
| `--accent` | `--surface-2` | 4.5 | 6.75 PASS | 8.53 PASS | 12.64 PASS |
| `--accent` | `--surface-overlay` | 4.5 | 6.32 PASS | 10.25 PASS | 12.16 PASS |
| `--accent` | `--accent` 16% tint over `--surface` | 4.5 | 5.60 PASS | 7.28 PASS | 10.01 PASS |
| `--accent` | `--accent` 16% tint over `--bg` | 4.5 | 6.20 PASS | 6.39 PASS | 11.09 PASS |
| `--danger` | `--bg` | 4.5 | 6.02 PASS | 5.58 PASS | 8.32 PASS |
| `--danger` | `--surface` | 4.5 | 5.53 PASS | 6.39 PASS | 7.84 PASS |
| `--danger` | `--surface-2` | 4.5 | 4.88 PASS | 5.69 PASS | 7.17 PASS |
| `--danger` | `--surface-overlay` | 4.5 | 4.57 PASS | 6.84 PASS | 6.89 PASS |
| `--danger` | `--danger` 14% tint over `--surface` | 4.5 | 4.53 PASS | 5.10 PASS | 6.55 PASS |
| `--text` | `--danger` 14% tint over `--surface` | 4.5 | 11.28 PASS | 9.86 PASS | 16.54 PASS |
| `--danger` | `--danger` 14% tint over `--bg` | 4.5 | 4.97 PASS | 4.52 PASS | 7.15 PASS |
| `--text` | `--danger` 14% tint over `--bg` | 4.5 | 12.35 PASS | 8.74 PASS | 18.05 PASS |
| `--warning` | `--bg` | 4.5 | 10.86 PASS | 6.39 PASS | 11.91 PASS |
| `--warning` | `--surface` | 4.5 | 9.99 PASS | 7.32 PASS | 11.23 PASS |
| `--warning` | `--surface-2` | 4.5 | 8.82 PASS | 6.53 PASS | 10.26 PASS |
| `--warning` | `--surface-overlay` | 4.5 | 8.25 PASS | 7.84 PASS | 9.87 PASS |
| `--warning` | `--warning` 14% tint over `--surface` | 4.5 | 7.25 PASS | 5.89 PASS | 8.85 PASS |
| `--text` | `--warning` 14% tint over `--surface` | 4.5 | 9.99 PASS | 9.93 PASS | 15.60 PASS |
| `--warning` | `--warning` 14% tint over `--bg` | 4.5 | 8.01 PASS | 5.19 PASS | 9.77 PASS |
| `--text` | `--warning` 14% tint over `--bg` | 4.5 | 11.04 PASS | 8.75 PASS | 17.22 PASS |
| `--ok` | `--bg` | 4.5 | 9.40 PASS | 6.44 PASS | 13.60 PASS |
| `--ok` | `--surface` | 4.5 | 8.64 PASS | 7.38 PASS | 12.82 PASS |
| `--ok` | `--surface-2` | 4.5 | 7.63 PASS | 6.58 PASS | 11.72 PASS |
| `--ok` | `--surface-overlay` | 4.5 | 7.14 PASS | 7.90 PASS | 11.27 PASS |
| `--ok` | `--ok` 14% tint over `--surface` | 4.5 | 6.46 PASS | 5.93 PASS | 9.89 PASS |
| `--text` | `--ok` 14% tint over `--surface` | 4.5 | 10.29 PASS | 9.93 PASS | 15.26 PASS |
| `--ok` | `--ok` 14% tint over `--bg` | 4.5 | 7.14 PASS | 5.22 PASS | 10.98 PASS |
| `--text` | `--ok` 14% tint over `--bg` | 4.5 | 11.37 PASS | 8.74 PASS | 16.96 PASS |
| `--info` | `--bg` | 4.5 | 8.04 PASS | 6.55 PASS | 11.21 PASS |
| `--info` | `--surface` | 4.5 | 7.39 PASS | 7.51 PASS | 10.57 PASS |
| `--info` | `--surface-2` | 4.5 | 6.53 PASS | 6.69 PASS | 9.66 PASS |
| `--info` | `--surface-overlay` | 4.5 | 6.11 PASS | 8.04 PASS | 9.29 PASS |
| `--info` | `--info` 14% tint over `--surface` | 4.5 | 5.65 PASS | 6.00 PASS | 8.41 PASS |
| `--text` | `--info` 14% tint over `--surface` | 4.5 | 10.52 PASS | 9.87 PASS | 15.76 PASS |
| `--info` | `--info` 14% tint over `--bg` | 4.5 | 6.25 PASS | 5.28 PASS | 9.28 PASS |
| `--text` | `--info` 14% tint over `--bg` | 4.5 | 11.63 PASS | 8.69 PASS | 17.38 PASS |
| `--paper-text` | `--paper-bg` | 4.5 | 13.35 PASS | 15.46 PASS | 21.00 PASS |
| `--paper-muted` | `--paper-bg` | 4.5 | 5.59 PASS | 6.37 PASS | 11.37 PASS |
| `--paper-text` | `--paper-selection` | 4.5 | 10.38 PASS | 11.02 PASS | 14.67 PASS |
| `--focus-ring` | `--bg` | 3 | 8.31 PASS | 8.36 PASS | 14.67 PASS |
| `--border-strong` | `--bg` | 3 | 4.90 PASS | 3.69 PASS | 11.18 PASS |
| `--focus-ring` | `--surface` | 3 | 7.65 PASS | 9.57 PASS | 13.83 PASS |
| `--border-strong` | `--surface` | 3 | 4.51 PASS | 4.23 PASS | 10.54 PASS |
| `--focus-ring` | `--surface-2` | 3 | 6.75 PASS | 8.53 PASS | 12.64 PASS |
| `--border-strong` | `--surface-2` | 3 | 3.98 PASS | 3.77 PASS | 9.63 PASS |
| `--focus-ring` | `--surface-overlay` | 3 | 6.32 PASS | 10.25 PASS | 12.16 PASS |
| `--border-strong` | `--surface-overlay` | 3 | 3.72 PASS | 4.53 PASS | 9.26 PASS |
| `--focus-ring` | `--surface-sunken` | 3 | 8.75 PASS | 7.53 PASS | 14.67 PASS |
| `--border-strong` | `--surface-sunken` | 3 | 5.16 PASS | 3.32 PASS | 11.18 PASS |
| `--paper-focus` | `--paper-bg` | 3 | 5.01 PASS | 5.70 PASS | 9.88 PASS |
| `--danger` | `--danger` 14% tint over `--bg` | 3 | 4.97 PASS | 4.52 PASS | 7.15 PASS |
| `--danger` | `--danger` 14% tint over `--surface` | 3 | 4.53 PASS | 5.10 PASS | 6.55 PASS |
| `--warning` | `--warning` 14% tint over `--bg` | 3 | 8.01 PASS | 5.19 PASS | 9.77 PASS |
| `--warning` | `--warning` 14% tint over `--surface` | 3 | 7.25 PASS | 5.89 PASS | 8.85 PASS |
| `--ok` | `--ok` 14% tint over `--bg` | 3 | 7.14 PASS | 5.22 PASS | 10.98 PASS |
| `--ok` | `--ok` 14% tint over `--surface` | 3 | 6.46 PASS | 5.93 PASS | 9.89 PASS |
| `--info` | `--info` 14% tint over `--bg` | 3 | 6.25 PASS | 5.28 PASS | 9.28 PASS |
| `--info` | `--info` 14% tint over `--surface` | 3 | 5.65 PASS | 6.00 PASS | 8.41 PASS |
| `--danger` vs `--accent` (L* difference) | lightness | 10 | 10.2 PASS | 11.1 PASS | 19.2 PASS |


All rows pass in all three themes (`node contrast.mjs` exits 0).

### 5.1 Before adjustment

First draft of the proposed values: `SUMMARY mode=initial theme-pairs evaluated=258 failing=51 table-rows=86`. Failures at that point:

- --text-3 on --surface-sunken [light] 4.14 < 4.5
- --muted on --surface-sunken [light] 4.14 < 4.5
- --text-3 on accent-soft(--accent)@--surface [light] 4.26 < 4.5
- --text-3 on accent-soft(--accent)@--bg [light] 3.79 < 4.5
- --accent on --bg [light] 4.28 < 4.5
- --accent on --surface-2 [light] 4.37 < 4.5
- --accent on accent-soft(--accent)@--surface [light] 3.97 < 4.5
- --accent on accent-soft(--accent)@--bg [light] 3.53 < 4.5
- --danger on --bg [light] 4.18 < 4.5
- --danger on --surface-2 [dark] 4.13 < 4.5
- --danger on --surface-2 [light] 4.27 < 4.5
- --danger on --surface-overlay [dark] 3.87 < 4.5
- --danger on soft(--danger)@--surface [dark] 3.96 < 4.5
- --danger on soft(--danger)@--surface [light] 3.92 < 4.5
- --danger on soft(--danger)@--bg [dark] 4.34 < 4.5
- --danger on soft(--danger)@--bg [light] 3.45 < 4.5
- --warning on --bg [light] 3.64 < 4.5
- --warning on --surface [light] 4.17 < 4.5
- --warning on --surface-2 [light] 3.72 < 4.5
- --warning on --surface-overlay [light] 4.47 < 4.5
- --warning on soft(--warning)@--surface [light] 3.52 < 4.5
- --warning on soft(--warning)@--bg [light] 3.10 < 4.5
- --ok on --bg [light] 3.26 < 4.5
- --ok on --surface [light] 3.74 < 4.5
- --ok on --surface-2 [light] 3.33 < 4.5
- --ok on --surface-overlay [light] 4.00 < 4.5
- --ok on soft(--ok)@--surface [light] 3.19 < 4.5
- --ok on soft(--ok)@--bg [light] 2.81 < 4.5
- --info on --bg [light] 3.48 < 4.5
- --info on --surface [light] 3.98 < 4.5
- --info on --surface-2 [light] 3.55 < 4.5
- --info on --surface-overlay [light] 4.26 < 4.5
- --info on soft(--info)@--surface [light] 3.37 < 4.5
- --info on soft(--info)@--bg [light] 2.98 < 4.5
- --paper-muted on --paper-bg [dark] 3.51 < 4.5
- --paper-muted on --paper-bg [light] 4.00 < 4.5
- --border-strong on --bg [dark] 2.46 < 3
- --border-strong on --bg [light] 2.13 < 3
- --border-strong on --surface [dark] 2.27 < 3
- --border-strong on --surface [light] 2.45 < 3
- --border-strong on --surface-2 [dark] 2.00 < 3
- --border-strong on --surface-2 [light] 2.18 < 3
- --border-strong on --surface-overlay [dark] 1.87 < 3
- --border-strong on --surface-overlay [light] 2.62 < 3
- --border-strong on --surface-sunken [dark] 2.59 < 3
- --border-strong on --surface-sunken [light] 1.92 < 3
- --paper-focus on --paper-bg [dark] 1.82 < 3
- --paper-focus on --paper-bg [light] 2.08 < 3
- --ok on soft(--ok)@--bg [light] 2.81 < 3
- --info on soft(--info)@--bg [light] 2.98 < 3

### 5.2 Adjustments made

| Token | Theme | First draft | Final | Reason |
|---|---|---|---|---|
| `--border-strong` | dark | `#5A5650` | `#8A857D` | control edge must reach 3:1 on every surface |
| `--border-strong` | light | `#A39A8D` | `#7A7165` | control edge must reach 3:1 on every surface |
| `--border-strong` | high-contrast | `#8C8C8C` | `#BDBDBD` | control edge must reach 3:1 on every surface |
| `--text-3` | light | `#6B6259` | `#574F46` | secondary text on sunken and tinted fills |
| `--muted` | dark | `#9A958D` | `#A8A39A` | muted text on `--surface-sunken` / tint |
| `--muted` | light | `#6B6259` | `#655C52` | muted text on `--surface-sunken` / tint |
| `--accent` | light | `#935B2E` | `#583511` | accent text on tints and `--surface-2`; also needs 10+ L* separation from danger |
| `--accent-hover` | light | `#7A4E1D` | `#44290C` | kept darker than `--accent` so hover stays visible |
| `--danger` | dark | `#E8575C` | `#F06B6F` | must reach 4.5:1 on `--surface-overlay`/`--surface-2` and on its own tint; dark kept 10+ L* from accent |
| `--danger` | light | `#C0392B` | `#A12B2B` | must reach 4.5:1 on `--surface-overlay`/`--surface-2` and on its own tint; dark kept 10+ L* from accent |
| `--warning` | light | `#9A6A00` | `#6B4700` | text on its own tint over `--bg` |
| `--ok` | light | `#2E8B57` | `#17592F` | text on its own tint over `--bg` |
| `--info` | light | `#3A78C2` | `#174E85` | text on its own tint over `--bg` |
| `--focus-ring` | light | `#935B2E` | `#583511` | follows `--accent` |
| `--paper-muted` | dark | `#8A7A64` | `#6B5A44` | muted ink on cream needs 4.5:1 |
| `--paper-muted` | light | `#8A7A64` | `#6B5A44` | muted ink on cream needs 4.5:1 |
| `--paper-focus` | dark | `#E0A64B` | `#8A5A00` | accent gold is only 1.8:1 on cream, so paper gets its own ring colour |
| `--paper-focus` | light | `#E0A64B` | `#8A5A00` | accent gold is only 1.8:1 on cream, so paper gets its own ring colour |

One structural change besides values: selected prose on paper used `--selection-bg`, and dark `--selection-bg` (`#5A4326`) under dark paper ink is 1.70:1, so paper got its own `--paper-selection` token instead of reusing the chrome one.

### 5.3 What fails today (existing tokens, values from `themes.js`)

`SUMMARY mode=current theme-pairs evaluated=162 failing=9 table-rows=54`

- --danger on soft(--danger)@--surface [dark] 4.37 < 4.5
- --border-strong on --bg [dark] 1.35 < 3
- --border-strong on --bg [light] 1.34 < 3
- --border-strong on --surface [dark] 1.27 < 3
- --border-strong on --surface [light] 1.47 < 3
- --border-strong on --surface [high-contrast] 2.96 < 3
- --border-strong on --surface-2 [dark] 1.19 < 3
- --border-strong on --surface-2 [light] 1.22 < 3
- --border-strong on --surface-2 [high-contrast] 2.71 < 3

Reading: today's text tokens all pass on the surfaces `themes.js` checks, in all three themes. What fails is (a) `--danger` text on its own tint in the dark theme: at the 14% tint used here it is 4.37:1, and at the tints actually used in `styles.css` it is 4.47:1 at 12% over `--surface` (line 1717), 4.37:1 at 14% over `--surface` (line 4168) and 4.24:1 at 16% over `--surface` (lines 1489, 1931), so any danger-coloured text on those fills is below 4.5:1; (b) `--border` used as the edge of a control: 1.2 to 1.5:1 against `--bg`, `--surface` and `--surface-2` in dark and light, and 2.7 to 3.0:1 on `--surface` and `--surface-2` in high contrast, against the 3:1 non-text rule. (b) is measured by treating `--border` as a control edge, which only matters where a control has no other boundary.

## 6. Migration notes: top 20 literals

Count is occurrences in comment-stripped CSS under `apps/web/src`; Files is the number of CSS files containing it. Ties at count 1 are listed with literals outside `tokens.css` first.

| # | Literal | Count | Files | Where | Maps to | Note |
|---|---|---|---|---|---|---|
| 1 | `rgb(220 70 70 / 0.22)` | 3 | 2 | styles.css (x2: 4114, 4637), planner/synopsis.css:114 (`del` in diff view) | `--danger-soft` | Strike-through carries the meaning, not colour. Text on it measured 12.1:1 (dark). |
| 2 | `rgb(70 170 90 / 0.25)` | 3 | 2 | styles.css (x2: 4118, 4641), planner/synopsis.css:118 (`ins`) | `--ok-soft` | Underline carries the meaning. 10.3:1 (dark). |
| 3 | `rgb(0 0 0 / 0.5)` | 3 | 1 | styles.css 1317, 1553, 3512 (box-shadow) | `--shadow-3` | Shadow is theme-aware in the proposal (lighter on light, outline on high contrast). |
| 4 | `#e0a64b` | 3 | 1 | theme/tokens.css (`--accent` and the gold `[data-accent]` override, repeated) | `--accent` | Define once; the gold preset override is redundant. |
| 5 | `#e8743b` | 2 | 1 | theme/tokens.css (accent preset, in the selector and the value) | `--accent` preset | Presets need a per-theme value; see NOTES (not computed here). |
| 6 | `#6fa8dc` | 2 | 1 | theme/tokens.css (accent preset) | `--accent` preset | As above. |
| 7 | `#7fb685` | 2 | 1 | theme/tokens.css (accent preset) | `--accent` preset | As above. |
| 8 | `rgb(0 0 0 / 0.25)` | 1 | 1 | canvas/canvas.css:257 (box-shadow) | `--shadow-1` |  |
| 9 | `rgb(0 0 0 / 0.35)` | 1 | 1 | canvas/canvas.css:541 (box-shadow) | `--shadow-2` |  |
| 10 | `#888` | 1 | 1 | chapter/chapter.css:347 (fallback in `var(--muted, #888)`) | `--muted` | Delete the fallback: a fixed grey ignores the theme (5.1:1 on dark `--surface`, but 3.25:1 on the light `--bg`). |
| 11 | `rgb(0 0 0 / 55%)` | 1 | 1 | responsive.css:58 (backdrop) | `--scrim` | Reconcile with the 0.6 below to one value. |
| 12 | `rgb(0 0 0 / 0.6)` | 1 | 1 | styles.css:724 (backdrop) | `--scrim` |  |
| 13 | `#0e0e10` | 1 | 1 | theme/tokens.css `--bg` | `--bg` (dark) | Definition; value proposed to change to `#161718`. |
| 14 | `#16161a` | 1 | 1 | theme/tokens.css `--surface` | `--surface` (dark) | Definition; `#1E1F20`. |
| 15 | `#1c1c21` | 1 | 1 | theme/tokens.css `--surface-2` | `--surface-2` (dark) | Definition; `#28292A`. |
| 16 | `#26262c` | 1 | 1 | theme/tokens.css `--divider` | `--divider` (dark) | Definition; `#2E2E2C`. |
| 17 | `#2a2a31` | 1 | 1 | theme/tokens.css `--border` | `--border` (dark) | Definition; `#3B3A38`. |
| 18 | `#ececef` | 1 | 1 | theme/tokens.css `--text` | `--text` (dark) | Definition; `#EEEAE2`. |
| 19 | `#d4d4d8` | 1 | 1 | theme/tokens.css `--text-2` | `--text-2` (dark) | Definition; `#D9D4CA`. |
| 20 | `#a1a1aa` | 1 | 1 | theme/tokens.css `--text-3` | `--text-3` (dark) | Definition; `#B5B0A7`. |

Not in the top 20 (count 1 each, all `theme/tokens.css` definitions): `#8b8b95` (`--muted`), `#141414` (`--accent-ink`), `#e8575c` (`--danger`), `#f0c27a` (`--warning`), `#6fcf8e` (`--ok`), plus the `--accent` literal above. After migration, no CSS file outside `tokens.css` should contain a colour literal; the only places a literal may appear are the three theme blocks.

Other fixes the migration should make, found while reading: define `--font-mono` (used with a fallback in `styles.css` 4690 and 5264 and `workspace.css` 9); replace `var(--success, var(--border))` (`styles.css` 4712) with `--ok`; replace `var(--label, var(--muted))` (`styles.css` 4952) with `--muted`; give `h1` in `base.css` `--font-heading` instead of `--font-prose` so a reader's manuscript font choice no longer changes UI headings; point `--focus` at `--focus-ring`; replace the ad-hoc `color-mix(... 10%/12%/14%/16%/28% ...)` status tints in `styles.css` with `--ok-soft`, `--warning-soft`, `--danger-soft` (the 10 to 16% variations would collapse to one 14% value).

## Appendix A. Contrast script

Save as `contrast.mjs`; run with Node 18 or later, no packages. It evaluates the final proposed values by default, `--initial` for the first draft, `--current` for today's values, `--json` for raw output.

```js
// StoryForge v3 token contrast check (WCAG 2.1 relative luminance). Node >= 18, no dependencies.
// Usage: node contrast.mjs [--initial|--current] [--json]
//   (default)   final proposed values
//   --initial   first-draft proposed values, before adjustment
//   --current   values shipped today (themes.js DARK/LIGHT/HIGH_CONTRAST), existing tokens only
const THEMES = ['dark', 'light', 'high-contrast'];

// Token values per theme, in THEMES order. Soft backgrounds are a foreground colour at SOFT alpha over the surface they sit on.
const FINAL = {
  '--bg':               ['#161718', '#E7E1D7', '#000000'],
  '--surface':          ['#1E1F20', '#F5F0E7', '#0A0A0A'],
  '--surface-2':        ['#28292A', '#EAE3D9', '#161616'],
  '--surface-sunken':   ['#101112', '#DDD6CA', '#000000'],
  '--surface-overlay':  ['#2C2E2F', '#FBF8F2', '#1A1A1A'],
  '--divider':          ['#2E2E2C', '#D6CEC1', '#8C8C8C'],
  '--border':           ['#3B3A38', '#C9BEB0', '#8C8C8C'],
  '--border-strong':    ['#8A857D', '#7A7165', '#BDBDBD'],
  '--text':             ['#EEEAE2', '#302B25', '#FFFFFF'],
  '--text-2':           ['#D9D4CA', '#3D372F', '#F5F5F5'],
  '--text-3':           ['#B5B0A7', '#574F46', '#E0E0E0'],
  '--muted':            ['#A8A39A', '#655C52', '#CFCFCF'],
  '--accent':           ['#E0A64B', '#583511', '#FFD400'],
  '--accent-hover':     ['#EDB963', '#44290C', '#FFE45C'],
  '--accent-ink':       ['#141414', '#FFFFFF', '#000000'],
  '--danger':           ['#F06B6F', '#A12B2B', '#FF7A7A'],
  '--warning':          ['#F0C27A', '#6B4700', '#FFB454'],
  '--ok':               ['#6FCF8E', '#17592F', '#6EE7A0'],
  '--info':             ['#7FB2E5', '#174E85', '#7DC4FF'],
  '--focus-ring':       ['#E0A64B', '#583511', '#FFD400'],
  '--selection-bg':     ['#5A4326', '#E9D4B9', '#FFD400'],
  '--selection-text':   ['#EEEAE2', '#302B25', '#000000'],
  '--paper-bg':         ['#F3EBDD', '#FFFAF0', '#FFFFFF'],
  '--paper-text':       ['#2A2118', '#272017', '#000000'],
  '--paper-selection':  ['#E6CF9F', '#EBD3A3', '#FFD400'],
  '--paper-muted':      ['#6B5A44', '#6B5A44', '#3A3A3A'],
  '--paper-focus':      ['#8A5A00', '#8A5A00', '#0033B3'],
};
// First draft, before any adjustment: differences from FINAL only.
const INITIAL_DIFF = {
  '--border-strong':    ['#5A5650', '#A39A8D', '#8C8C8C'],
  '--muted':            ['#9A958D', '#6B6259', '#CFCFCF'],
  '--text-3':           ['#B5B0A7', '#6B6259', '#E0E0E0'],
  '--accent':           ['#E0A64B', '#935B2E', '#FFD400'],
  '--accent-hover':     ['#EDB963', '#7A4E1D', '#FFE45C'],
  '--focus-ring':       ['#E0A64B', '#935B2E', '#FFD400'],
  '--danger':           ['#E8575C', '#C0392B', '#FF7A7A'],
  '--warning':          ['#F0C27A', '#9A6A00', '#FFB454'],
  '--ok':               ['#6FCF8E', '#2E8B57', '#6EE7A0'],
  '--info':             ['#7FB2E5', '#3A78C2', '#7DC4FF'],
  '--paper-muted':      ['#8A7A64', '#8A7A64', '#3A3A3A'],
  '--paper-focus':      ['#E0A64B', '#E0A64B', '#0033B3'],
  '--paper-selection':  ['#E6CF9F', '#EBD3A3', '#FFD400'],
};
// Values in themes.js today (existing tokens only).
const CURRENT = {
  '--bg': ['#0E0E10', '#F6F5F1', '#000000'], '--surface': ['#16161A', '#FFFFFF', '#0A0A0A'], '--surface-2': ['#1C1C21', '#ECEAE4', '#161616'],
  '--divider': ['#26262C', '#DDDAD2', '#7A7A7A'], '--border': ['#2A2A31', '#D9D5CB', '#5C5C5C'],
  '--text': ['#ECECEF', '#17171A', '#FFFFFF'], '--text-2': ['#D4D4D8', '#2B2B31', '#F5F5F5'], '--text-3': ['#A1A1AA', '#46464F', '#E0E0E0'], '--muted': ['#8B8B95', '#5A5A64', '#CFCFCF'],
  '--accent': ['#E0A64B', '#805200', '#FFD400'], '--accent-ink': ['#141414', '#FFFFFF', '#000000'],
  '--danger': ['#E8575C', '#7A1212', '#FF7A7A'], '--warning': ['#F0C27A', '#6B4E00', '#FFB454'], '--ok': ['#6FCF8E', '#1B6E3A', '#6EE7A0'],
};
const SOFT = 0.14;        // status soft backgrounds (--ok-soft etc.)
const ACCENT_SOFT = 0.16; // --accent-soft, as shipped today

const args = process.argv.slice(2);
const mode = args.includes('--current') ? 'current' : args.includes('--initial') ? 'initial' : 'final';
const table = mode === 'current' ? { ...CURRENT } : mode === 'initial' ? { ...FINAL, ...INITIAL_DIFF } : FINAL;
if (mode === 'current') { table['--focus-ring'] = table['--accent']; table['--border-strong'] = table['--border']; } // today: ring = accent, control edge = --border

const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (h) => { const [r, g, b] = rgb(h); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const over = (fg, a, bg) => '#' + rgb(fg).map((v, i) => Math.round(v * a + rgb(bg)[i] * (1 - a)).toString(16).padStart(2, '0')).join('').toUpperCase();
const lstar = (h) => { const y = lum(h); return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (y * 24389) / 27; };

const val = (name, ti) => table[name]?.[ti];
// A colour spec: '--token', or 'soft(--fg)@--surface' (fg at SOFT alpha over a surface), or 'accent-soft(--accent)@--surface'.
function resolve(spec, ti) {
  const m = /^(soft|accent-soft)\((--[a-z0-9-]+)\)@(--[a-z0-9-]+)$/.exec(spec);
  if (m) { const f = val(m[2], ti), s = val(m[3], ti); return f && s ? over(f, m[1] === 'soft' ? SOFT : ACCENT_SOFT, s) : undefined; }
  return val(spec, ti);
}
const T = 4.5, N = 3; // text, non-text/large
const SURF = ['--bg', '--surface', '--surface-2', '--surface-sunken', '--surface-overlay'];
const STATUS = ['--danger', '--warning', '--ok', '--info'];
const pairs = []; // [fg, bg, min, kind]
const add = (fg, bg, min, kind) => pairs.push([fg, bg, min, kind]);
for (const f of ['--text', '--text-2', '--text-3', '--muted']) for (const s of SURF) add(f, s, T, 'text');
add('--selection-text', '--selection-bg', T, 'text');
add('--text', 'accent-soft(--accent)@--surface', T, 'text'); add('--text-3', 'accent-soft(--accent)@--surface', T, 'text'); add('--text-3', 'accent-soft(--accent)@--bg', T, 'text');
add('--accent-ink', '--accent', T, 'text'); add('--accent-ink', '--accent-hover', T, 'text');
for (const s of ['--bg', '--surface', '--surface-2', '--surface-overlay']) add('--accent', s, T, 'text');
add('--accent', 'accent-soft(--accent)@--surface', T, 'text'); add('--accent', 'accent-soft(--accent)@--bg', T, 'text');
for (const f of STATUS) {
  for (const s of ['--bg', '--surface', '--surface-2', '--surface-overlay']) add(f, s, T, 'text');
  for (const s of ['--surface', '--bg']) { add(f, `soft(${f})@${s}`, T, 'text'); add('--text', `soft(${f})@${s}`, T, 'text'); }
}
add('--paper-text', '--paper-bg', T, 'text'); add('--paper-muted', '--paper-bg', T, 'text');
add('--paper-text', '--paper-selection', T, 'text');
// non-text, 3:1
for (const s of ['--bg', '--surface', '--surface-2', '--surface-overlay', '--surface-sunken']) { add('--focus-ring', s, N, 'non-text'); add('--border-strong', s, N, 'non-text'); }
add('--paper-focus', '--paper-bg', N, 'non-text');
for (const f of STATUS) for (const s of ['--bg', '--surface']) add(f, `soft(${f})@${s}`, N, 'non-text');

const rows = [];
let fails = 0, evaluated = 0;
for (const [fg, bg, min, kind] of pairs) {
  const cells = THEMES.map((_, ti) => {
    const a = resolve(fg, ti), b = resolve(bg, ti);
    if (!a || !b) return null;
    const r = ratio(a, b); const ok = r >= min; evaluated++; if (!ok) fails++;
    return { r, ok, a, b };
  });
  if (cells.every((c) => c === null)) continue;
  rows.push({ fg, bg, min, kind, cells });
}
// Danger must differ from accent in lightness (never hue alone): >= 10 L*.
const lrows = THEMES.map((_, ti) => { const d = val('--danger', ti), a = val('--accent', ti); return d && a ? Math.abs(lstar(d) - lstar(a)) : null; });
fails += lrows.filter((x) => x !== null && x < 10).length;

if (args.includes('--json')) { console.log(JSON.stringify({ mode, evaluated, fails, table }, null, 1)); process.exit(0); }
const cell = (c) => (c === null ? 'n/a' : `${c.r.toFixed(2)} ${c.ok ? 'PASS' : '**FAIL**'}`);
const bgName = (s) => {
  const m = /^(soft|accent-soft)\((--[a-z0-9-]+)\)@(--[a-z0-9-]+)$/.exec(s);
  if (!m) return `\`${s}\``;
  return `\`${m[1] === 'soft' ? m[2] : '--accent'}\` ${Math.round((m[1] === 'soft' ? SOFT : ACCENT_SOFT) * 100)}% tint over \`${m[3]}\``;
};
console.log(`| Foreground | On background | Min | ${THEMES.join(' | ')} |`);
console.log('|---|---|---|---|---|---|');
for (const r of rows) console.log(`| \`${r.fg}\` | ${bgName(r.bg)} | ${r.min} | ${r.cells.map(cell).join(' | ')} |`);
console.log(`| \`--danger\` vs \`--accent\` (L* difference) | lightness | 10 | ${lrows.map((x) => (x === null ? 'n/a' : `${x.toFixed(1)} ${x >= 10 ? 'PASS' : '**FAIL**'}`)).join(' | ')} |`);
console.log(`\nSUMMARY mode=${mode} theme-pairs evaluated=${evaluated} failing=${fails} table-rows=${rows.length}`);
if (mode !== 'final') {
  const bad = [];
  for (const r of rows) r.cells.forEach((c, i) => { if (c && !c.ok) bad.push(`${r.fg} on ${r.bg} [${THEMES[i]}] ${c.r.toFixed(2)} < ${r.min}`); });
  console.log(bad.join('\n'));
}
if (mode === 'final' && fails > 0) process.exitCode = 1;
```
