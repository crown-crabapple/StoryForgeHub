# Style Checker

Technical measurements for a chapter draft, written as a report for the
`style-reviewer` agent. Standard library only (Python 3.10+).

## What blocks and what doesn't

Every number is a **warning** unless the book's settings doc (`book.md`,
section `## Hard limits`) marks that metric as a hard limit. Only hard-limit
findings are blocking, and only they make the script exit with code 1. This
follows DESIGN.md principle 7: rules are defaults, not quotas.

| Hard limit in `book.md` | Value | Blocks when |
|---|---|---|
| `word_range` | `on` / `off` | word count is outside `Chapter word range` |
| `max_sentence_words` | integer or `none` | a sentence is longer than the number |
| `min_dialogue_pct` | integer or `none` | dialogue share is below the percent |
| `forbidden_words` | `on` / `off` | a banned word or phrase appears |

Unfilled template values (`[none | 45]`) and `none`/`off` mean "not a hard
limit". Inline `# comments` are ignored. Unknown keys are noted in the report.

Always advisory (never block): long sentences above 35 words when no hard
limit is set, paragraphs over 15 sentences, average sentence length, adverb
dialogue tags, possible telling patterns, guillemets / single-quote dialogue,
word repetition, and banned words when `forbidden_words` is not `on`.

There is no built-in dialogue minimum and no built-in word range.

## Banned words

Loaded from `rules/anti-patterns.md`, section `## Banned words`, one word or
phrase per bullet (`- word`). Text after ` — `, ` - `, ` (` or `: ` on a bullet
is treated as an explanation and dropped. If the file or section is missing,
the script falls back to its built-in AI-signal list and says so in the report.
Use `--anti-patterns <path>` to point elsewhere.

## Usage

```bash
python3 scripts/style/style_checker.py \
  --book-settings .work/<book>/context/book.md \
  --report-dir .work/<book> \
  .work/<book>/chapter-NN-humanized.md
```

`uv run style_checker.py ...` from this folder also works.

| Option | Default | Meaning |
|---|---|---|
| `files` (required) | — | one or more chapter files |
| `--report-dir <dir>` | the chapter file's folder | where the report is written |
| `--book-settings <book.md>` | none (everything is a warning) | reads `Chapter word range` and `## Hard limits` |
| `--anti-patterns <path>` | `rules/anti-patterns.md` | banned-word source |
| `--min-words`, `--max-words` | from `book.md` | override the word range |

## Output

`<report-dir>/chapter-NN-tech-report.md` (NN from the file name; `XX` if none).
The file is overwritten on each run. It starts with a small front-matter block:

```
---
tool: style_checker
file: chapter-07-humanized.md
hard_limit_verdict: PASS | FAIL
hard_limit_blockers: <int>
warnings: <int>
---
```

This is script output, not an agent report: it does not use the standard
report header. The style-reviewer reads it and writes the gated report.

Sections: Settings used, Statistics (each metric marked `ok`, `warning`,
`BLOCKING` or `measured only`), Blocking (hard limits only), Warnings
(advisory), Left to the style-reviewer, Verdict.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | no hard-limit blocker |
| 1 | at least one hard-limit blocker |
| 2 | usage error, or a chapter or book settings file not found |

## Not checked here

POV, tense, thought formatting, chapter endings, voice and register. The
book's style doc decides them and the style-reviewer judges them.

## Tuning

Advisory thresholds are constants at the top of `style_checker.py`
(`SENTENCE_WARN`, `PARAGRAPH_MAX_SENTENCES`, `REPETITION_THRESHOLD`, ...).
To make something block, add it to the book's `Hard limits`, not to the script.
