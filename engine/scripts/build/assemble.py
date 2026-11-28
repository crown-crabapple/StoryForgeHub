#!/usr/bin/env python3
"""Assemble a book's exported chapters into one Markdown manuscript (S11 Build).

Input (prepared by the orchestrator):
    <root>/.work/<book>/build/chapters/*.md   one file per chapter, any name that
                                               contains the chapter number
    <root>/.work/<book>/build/front/*.md      optional front matter, in name order
    <root>/.work/<book>/build/back/*.md       optional back matter, in name order

Output:
    <root>/.work/<book>/dist/<book>.md        the assembled manuscript
    <root>/.work/<book>/dist/build-report.md  word counts and warnings
    <root>/.work/<book>/dist/<book>.epub/.docx  with --pandoc, if pandoc is on PATH

Standard library only. Exit code 0 on success, 1 on a fatal problem
(no chapters, duplicate chapter numbers), 2 on bad arguments.
"""

from __future__ import annotations

import argparse
import datetime as _dt
import re
import shutil
import subprocess
import sys
from pathlib import Path

# A line that is only a scene-break marker: ***, * * *, ---, - - -, ___, #, ~~~, ⁂, §
SCENE_BREAK_RE = re.compile(r"^\s*(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,}|(?:~\s*){3,}|#|⁂|§|<hr\s*/?>)\s*$")
HEADING_RE = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
NUMBER_RE = re.compile(r"(\d+)")
WORD_RE = re.compile(r"[A-Za-z0-9À-ɏ]+(?:['’\-][A-Za-z0-9À-ɏ]+)*")
CHAPTER_WORD_RE = re.compile(r"^(chapter|chapitre|ch\.?)\s+\d+\b", re.IGNORECASE)


def chapter_number(path: Path) -> int | None:
    """First integer in the file name (chapter-07.md, 07-the-storm.md, ch7.md)."""
    m = NUMBER_RE.search(path.stem)
    return int(m.group(1)) if m else None


def strip_front_matter(text: str) -> str:
    """Remove a leading YAML front-matter block (--- ... ---) if present."""
    lines = text.split("\n")
    if lines and lines[0].strip() == "---":
        for i in range(1, len(lines)):
            if lines[i].strip() in ("---", "..."):
                return "\n".join(lines[i + 1:])
    return text


def normalize_body(text: str) -> tuple[str | None, list[str]]:
    """Return (title from the first heading, body lines with breaks normalized).

    - The first heading (any level) before any prose becomes the chapter title.
    - Other level-1 headings are demoted to level 2.
    - Every scene-break marker becomes `---` with blank lines around it.
    - Breaks at the start or end of the chapter, and repeated breaks, are dropped.
    """
    text = strip_front_matter(text.replace("\r\n", "\n").replace("\r", "\n"))
    out: list[str] = []
    title: str | None = None
    seen_prose = False
    for raw in text.split("\n"):
        line = raw.rstrip()
        hm = HEADING_RE.match(line)
        if hm and not seen_prose and title is None:
            title = hm.group(2).strip()
            continue
        if SCENE_BREAK_RE.match(line):
            out.append("\x00BREAK")
            continue
        if hm and len(hm.group(1)) == 1:
            line = "#" + line
        if line.strip():
            seen_prose = True
        out.append(line)

    # Collapse breaks: drop leading/trailing ones and duplicates.
    cleaned: list[str] = []
    for line in out:
        if line == "\x00BREAK":
            if not any(l.strip() and l != "\x00BREAK" for l in cleaned):
                continue  # break before any prose
            if cleaned and cleaned[-1] == "\x00BREAK":
                continue
            # A break immediately after another break separated only by blanks
            j = len(cleaned) - 1
            while j >= 0 and not cleaned[j].strip():
                j -= 1
            if j >= 0 and cleaned[j] == "\x00BREAK":
                continue
        cleaned.append(line)
    while cleaned and (not cleaned[-1].strip() or cleaned[-1] == "\x00BREAK"):
        cleaned.pop()

    # Rebuild with exactly one blank line around each break and no blank runs.
    result: list[str] = []
    for line in cleaned:
        if line == "\x00BREAK":
            while result and not result[-1].strip():
                result.pop()
            result.extend(["", "---", ""])
            continue
        if not line.strip() and result and not result[-1].strip():
            continue
        if HEADING_RE.match(line):
            # Headings need a blank line on both sides to parse as headings.
            if result and result[-1].strip():
                result.append("")
            result.extend([line, ""])
            continue
        result.append(line)
    while result and not result[0].strip():
        result.pop(0)
    return title, result


def count_words(lines: list[str]) -> int:
    total = 0
    for line in lines:
        if line.strip() == "---" or HEADING_RE.match(line):
            continue
        total += len(WORD_RE.findall(line))
    return total


def chapter_heading(num: int, title: str | None, style: str) -> str:
    if title and CHAPTER_WORD_RE.match(title):
        return f"# {title}"  # already "Chapter 7: ..." or "Chapter 7"
    if style == "title" and title:
        return f"# {title}"
    if style == "number" or not title:
        return f"# Chapter {num}"
    return f"# Chapter {num}: {title}"


def read_matter(folder: Path) -> list[tuple[Path, list[str]]]:
    items = []
    if folder.is_dir():
        for p in sorted(folder.glob("*.md")):
            text = strip_front_matter(p.read_text(encoding="utf-8").replace("\r\n", "\n"))
            lines = [l.rstrip() for l in text.strip("\n").split("\n")]
            items.append((p, lines))
    return items


def write_metadata(path: Path, title: str, author: str | None, lang: str) -> None:
    def q(s: str) -> str:
        return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'
    rows = [f"title: {q(title)}", f"lang: {q(lang)}"]
    if author:
        rows.append(f"author: {q(author)}")
    path.write_text("---\n" + "\n".join(rows) + "\n...\n", encoding="utf-8")


def run_pandoc(md: Path, meta: Path, out_dir: Path, book: str) -> list[str]:
    notes = []
    pandoc = shutil.which("pandoc")
    if not pandoc:
        return ["pandoc not found on PATH: skipped .epub and .docx"]
    for ext, extra in (("epub", ["--toc", "--split-level=1"]), ("docx", [])):
        target = out_dir / f"{book}.{ext}"
        cmd = [pandoc, str(md), "--from", "markdown", "--metadata-file", str(meta),
               "-o", str(target), *extra]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0 and ext == "epub" and "split-level" in res.stderr:
            cmd = [c for c in cmd if c != "--split-level=1"] + ["--epub-chapter-level=1"]
            res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode == 0:
            notes.append(f"built {target.name}")
        else:
            notes.append(f"pandoc failed for {ext}: {res.stderr.strip()[:300]}")
    return notes


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Assemble exported chapters into dist/<book>.md")
    ap.add_argument("book", help="StoryForge book id (folder name under .work/)")
    ap.add_argument("--root", default=".", help="Story Engine root (default: current directory)")
    ap.add_argument("--title", help="Book title (default: the book id)")
    ap.add_argument("--author", help="Author name for the metadata block")
    ap.add_argument("--lang", default="en-US", help="Language code (default en-US)")
    ap.add_argument("--headings", choices=["number-title", "title", "number"], default="number-title",
                    help="Chapter heading style (default: 'Chapter N: Title')")
    ap.add_argument("--pandoc", action="store_true", help="Also build .epub and .docx with pandoc if available")
    args = ap.parse_args(argv)

    base = Path(args.root).resolve() / ".work" / args.book
    build = base / "build"
    chapters_dir = build / "chapters"
    out_dir = base / "dist"
    if not chapters_dir.is_dir():
        print(f"error: {chapters_dir} not found", file=sys.stderr)
        return 1

    warnings: list[str] = []
    numbered: dict[int, Path] = {}
    for p in sorted(chapters_dir.glob("*.md")):
        n = chapter_number(p)
        if n is None:
            warnings.append(f"skipped {p.name}: no chapter number in the name")
            continue
        if n in numbered:
            print(f"error: chapter {n} appears twice: {numbered[n].name}, {p.name}", file=sys.stderr)
            return 1
        numbered[n] = p
    if not numbered:
        print(f"error: no chapter files in {chapters_dir}", file=sys.stderr)
        return 1
    nums = sorted(numbered)
    missing = sorted(set(range(nums[0], nums[-1] + 1)) - set(nums))
    if missing:
        warnings.append("gap in chapter numbers: missing " + ", ".join(map(str, missing)))

    parts: list[str] = []
    report_rows: list[tuple[str, str, int]] = []

    for p, lines in read_matter(build / "front"):
        parts.append("\n".join(lines))
        report_rows.append(("front", p.name, count_words(lines)))

    chapter_total = 0
    for n in nums:
        p = numbered[n]
        title, body = normalize_body(p.read_text(encoding="utf-8"))
        if not any(l.strip() for l in body):
            warnings.append(f"chapter {n} ({p.name}) is empty")
        words = count_words(body)
        chapter_total += words
        parts.append(chapter_heading(n, title, args.headings) + "\n\n" + "\n".join(body))
        report_rows.append((f"{n:02d}", title or f"(untitled: {p.name})", words))

    for p, lines in read_matter(build / "back"):
        parts.append("\n".join(lines))
        report_rows.append(("back", p.name, count_words(lines)))

    out_dir.mkdir(parents=True, exist_ok=True)
    md_path = out_dir / f"{args.book}.md"
    md_path.write_text("\n\n".join(x.strip("\n") for x in parts) + "\n", encoding="utf-8")
    meta_path = out_dir / f"{args.book}.metadata.yaml"
    write_metadata(meta_path, args.title or args.book, args.author, args.lang)

    notes = run_pandoc(md_path, meta_path, out_dir, args.book) if args.pandoc else []
    all_words = sum(r[2] for r in report_rows)

    stamp = _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    rep = [f"# Build report: {args.book}", "", f"Built: {stamp}", f"Output: {md_path.name}",
           f"Chapters: {len(nums)} ({nums[0]}-{nums[-1]})",
           f"Chapter words: {chapter_total}", f"All words (with matter): {all_words}", "",
           "| Part | Title / file | Words |", "|---|---|---|"]
    rep += [f"| {a} | {b} | {c} |" for a, b, c in report_rows]
    if warnings or notes:
        rep += ["", "## Notes"] + [f"- {w}" for w in warnings + notes]
    (out_dir / "build-report.md").write_text("\n".join(rep) + "\n", encoding="utf-8")

    print(f"Wrote {md_path}")
    for a, b, c in report_rows:
        print(f"  {a:>5}  {c:>7}  {b}")
    print(f"Chapters: {len(nums)}  chapter words: {chapter_total}  all words: {all_words}")
    for w in warnings + notes:
        print(f"note: {w}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
