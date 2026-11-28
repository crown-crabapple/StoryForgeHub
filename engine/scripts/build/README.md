# Build (S11)

`assemble.py` joins a book's exported chapters and front/back matter into one
Markdown manuscript, prints word counts, and optionally builds EPUB and DOCX
with pandoc. Python 3.9+, standard library only.

## Layout

The orchestrator exports before running the script:

```
.work/<book>/build/
  chapters/   one file per chapter (codex_get_chapter body); the first number
              in the file name is the chapter number: chapter-07.md, 07-storm.md
  front/      optional front matter (Workspace matter/*), included in name order
  back/       optional back matter, included in name order
```

Output:

```
.work/<book>/dist/
  <book>.md              assembled manuscript
  <book>.metadata.yaml   title / author / lang for pandoc
  build-report.md        per-chapter word counts and notes (Quill reads it)
  <book>.epub, .docx     only with --pandoc and pandoc on PATH
```

## Usage

```
python scripts/build/assemble.py <book> [--root .] [--title "Title"] [--author "Name"]
       [--lang en-US] [--headings number-title|title|number] [--pandoc]
```

Run from the Story Engine root, or pass `--root`.

## What it normalizes

- Strips a leading YAML front-matter block from each file.
- The chapter's first heading (any level, before prose) becomes its title.
  Headings: `# Chapter N: Title` by default; `title` keeps only the title;
  `number` keeps only `Chapter N`. A title already starting "Chapter N" is kept.
- Other level-1 headings inside a chapter become level 2.
- Every scene-break marker (`***`, `* * *`, `---`, `___`, `#`, `~~~`, `⁂`, `§`,
  `<hr>`) becomes `---` with a blank line on each side. Breaks at the start or
  end of a chapter and repeated breaks are dropped.
- CRLF line endings become LF; runs of blank lines collapse to one.

Exit codes: 0 done; 1 no chapters or a duplicate chapter number. A gap in the
numbering and an empty chapter are reported as notes, not errors.

## Atticus

For an Atticus-ready Word file (Heading 1 chapters, page breaks, left-aligned
`***` scene breaks, front matter stripped), run the `md-to-atticus-docx` skill
on `dist/<book>.md` instead of relying on the pandoc DOCX.

## Test

```
mkdir -p /tmp/t/.work/demo/build/chapters
printf '# One\n\nText.\n\n* * *\n\nMore.\n' > /tmp/t/.work/demo/build/chapters/chapter-01.md
python scripts/build/assemble.py demo --root /tmp/t --pandoc
```
