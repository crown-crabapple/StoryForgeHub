"""
Style checker for chapter drafts (Story Engine).

Measures a chapter and writes a technical report for the style-reviewer agent.
Numbers are WARNINGS unless the book's settings doc (book.md, section
"Hard limits") marks the metric as a hard limit. Only hard-limit findings are
blocking, and only they make the script exit with code 1.

Hard-limit metrics (book.md "## Hard limits"):
  word_range: on              chapter word range from "Chapter word range" is binding
  max_sentence_words: <int>   sentences longer than this block
  min_dialogue_pct: <int>     dialogue share below this percent blocks
  forbidden_words: on         banned-word hits block (list from rules/anti-patterns.md)

Usage:
  python3 style_checker.py --book-settings .work/<book>/context/book.md \
      --report-dir .work/<book> .work/<book>/chapter-07-humanized.md

Stdlib only. Python 3.10+.
"""

import argparse
import re
import sys
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

# Force UTF-8 output on Windows
if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass

# --- Constants ---

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_ANTI_PATTERNS = REPO_ROOT / "rules" / "anti-patterns.md"

# Advisory thresholds. These only ever produce warnings.
SENTENCE_AVG_MIN = 12
SENTENCE_AVG_MAX = 20
SENTENCE_WARN = 35            # long-sentence warning when no hard limit is set
PARAGRAPH_MAX_SENTENCES = 15
WORDS_PER_PAGE = 250
REPETITION_THRESHOLD = 3

# Fallback banned-word list, used only when rules/anti-patterns.md has no
# "Banned words" section.
BUILTIN_BANNED_WORDS = [
    "delve", "delves", "delved", "delving",
    "showcasing", "showcases",
    "boasts",
    "underscores", "underscore", "underscoring",
    "comprehending",
    "intricacies", "intricate",
    "surpassing", "surpasses",
    "garnered",
    "emphasizing",
    "realm",
    "groundbreaking",
    "advancements",
    "aligns",
]

# Common words to exclude from repetition analysis
COMMON_WORDS = {
    "a", "an", "the",
    "i", "me", "my", "mine", "myself",
    "you", "your", "yours", "yourself",
    "he", "him", "his", "himself",
    "she", "her", "hers", "herself",
    "it", "its", "itself",
    "we", "us", "our", "ours", "ourselves",
    "they", "them", "their", "theirs", "themselves",
    "at", "by", "for", "from", "in", "into", "of", "on", "to", "with",
    "about", "after", "before", "between", "through", "during", "without",
    "and", "but", "or", "nor", "so", "yet", "because", "although", "if", "when", "while",
    "is", "are", "was", "were", "be", "been", "being",
    "have", "has", "had", "having",
    "do", "does", "did", "doing",
    "will", "would", "could", "should", "may", "might", "must", "can",
    "said", "asked",
    "not", "no", "yes", "just", "like", "that", "this", "what", "which", "who",
    "all", "some", "any", "each", "every", "both", "few", "more", "most", "other",
    "than", "then", "now", "here", "there", "where", "how", "why",
    "up", "down", "out", "off", "over", "under", "again", "back",
    "very", "too", "also", "only", "even", "still",
}

TELLING_EMOTIONS = [
    "angry", "furious", "frustrated",
    "sad", "miserable", "devastated", "hurt", "broken",
    "terrified", "scared", "afraid", "panicked", "horrified",
    "nervous", "anxious", "worried", "overwhelmed",
    "happy", "excited", "ecstatic", "hopeful", "relieved", "proud",
    "confused", "embarrassed", "ashamed", "jealous", "lonely",
    "desperate", "guilty", "betrayed", "numb", "empty",
]

TELLING_PATTERNS = [
    (r"\b(She|He|I|They|We)\s+felt\s+({emotions})\b", "felt [emotion]"),
    (r"\bwas\s+({emotions})\b", "was [emotion]"),
    (r"\bfelt\s+(a\s+)?(wave|surge|rush|pang|stab|jolt)\s+of\s+", "felt [noun] of [emotion]"),
]


# --- Data structures ---

@dataclass
class Issue:
    line: int
    text: str
    rule: str
    suggestion: str = ""


@dataclass
class Statistics:
    word_count: int = 0
    sentence_count: int = 0
    avg_sentence_length: float = 0.0
    max_sentence_length: int = 0
    max_sentence_line: int = 0
    dialogue_ratio: float = 0.0
    dialogue_words: int = 0
    paragraphs_over_limit: int = 0
    banned_hits: int = 0


@dataclass
class Limits:
    """What the run measures against, and which metrics are hard limits."""
    word_min: int | None = None
    word_max: int | None = None
    word_range_hard: bool = False
    max_sentence_words: int | None = None   # set only when it is a hard limit
    min_dialogue_pct: float | None = None   # set only when it is a hard limit
    forbidden_hard: bool = False
    book_settings: str = "none"
    banned_source: str = "built-in list"
    notes: list[str] = field(default_factory=list)


@dataclass
class Report:
    filename: str
    statistics: Statistics = field(default_factory=Statistics)
    blocking_errors: list[Issue] = field(default_factory=list)
    warnings: list[Issue] = field(default_factory=list)


# --- Settings parsing ---

def _clean_value(raw: str) -> str:
    """Strip an inline comment and surrounding whitespace from a setting value."""
    value = raw.split("#", 1)[0].strip()
    return value.strip("`*").strip()


def _is_placeholder(value: str) -> bool:
    return value.startswith("[") or value == ""


def _as_bool(value: str) -> bool:
    return value.lower() in {"on", "true", "yes", "1"}


def _as_number(value: str) -> float | None:
    if value.lower() in {"none", "off", "no", "false"}:
        return None
    match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*%?", value)
    return float(match.group(1)) if match else None


def parse_book_settings(path: Path, limits: Limits) -> None:
    """Read the word range and the "Hard limits" section from book.md."""
    text = path.read_text(encoding="utf-8")
    limits.book_settings = str(path)

    range_match = re.search(
        r"Chapter word range:?\**:?\s*(\d[\d,]*)\s*[-–—]\s*(\d[\d,]*)",
        text, re.IGNORECASE)
    if range_match:
        limits.word_min = int(range_match.group(1).replace(",", ""))
        limits.word_max = int(range_match.group(2).replace(",", ""))
    else:
        limits.notes.append("book.md has no numeric 'Chapter word range'.")

    section = re.search(r"^#{1,6}\s*Hard limits\s*$(.*?)(?=^#{1,6}\s|\Z)",
                        text, re.IGNORECASE | re.MULTILINE | re.DOTALL)
    if not section:
        limits.notes.append("book.md has no 'Hard limits' section: every metric is a warning.")
        return

    for line in section.group(1).splitlines():
        m = re.match(r"^\s*[-*]\s*`?([a-z_]+)`?\s*:\s*(.*)$", line.strip(), re.IGNORECASE)
        if not m:
            continue
        key, value = m.group(1).lower(), _clean_value(m.group(2))
        if _is_placeholder(value):
            continue  # unfilled template value means "not a hard limit"
        if key == "word_range":
            limits.word_range_hard = _as_bool(value)
        elif key == "max_sentence_words":
            num = _as_number(value)
            limits.max_sentence_words = int(num) if num else None
        elif key == "min_dialogue_pct":
            num = _as_number(value)
            limits.min_dialogue_pct = num if num else None
        elif key == "forbidden_words":
            limits.forbidden_hard = _as_bool(value)
        else:
            limits.notes.append(f"Unknown hard limit '{key}' ignored.")


def load_banned_words(path: Path, limits: Limits) -> list[str]:
    """Banned words from the '## Banned words' section, else the built-in list."""
    if path.exists():
        text = path.read_text(encoding="utf-8")
        section = re.search(r"^#{1,6}\s*Banned words\b[^\n]*$(.*?)(?=^#{1,6}\s|\Z)",
                            text, re.IGNORECASE | re.MULTILINE | re.DOTALL)
        if section:
            words = []
            for line in section.group(1).splitlines():
                m = re.match(r"^\s*[-*]\s+(.+)$", line)
                if not m:
                    continue
                item = m.group(1).replace("**", "").strip("`\"' ")
                # Keep only the word/phrase; drop any trailing explanation.
                item = re.split(r"\s+[—–]\s+|\s+-\s+|\s+\(|:\s", item)[0]
                item = item.strip("`\"' .,;").strip()
                if item:
                    words.append(item)
            if words:
                limits.banned_source = f"{path} (Banned words)"
                return words
            limits.notes.append(f"{path} has an empty 'Banned words' section; using built-in list.")
        else:
            limits.notes.append(f"{path} has no 'Banned words' section; using built-in list.")
    return list(BUILTIN_BANNED_WORDS)


# --- Analysis functions ---

def count_words(text: str) -> int:
    return len(re.findall(r"\b\w+\b", text))


def split_sentences(text: str) -> list[tuple[int, str]]:
    """Split text into (line_number, sentence) pairs."""
    sentences = []
    for line_num, line in enumerate(text.split("\n"), 1):
        stripped = line.strip()
        if not stripped or re.match(r"^#{1,6}\s", stripped) or re.match(r"^[-*]{3,}$", stripped):
            continue
        parts = re.split(r'([.!?]["\'”’]?)\s+(?=[A-Z"“])', stripped)
        current = ""
        for i, part in enumerate(parts):
            current += part
            if i % 2 == 1:
                if current.strip():
                    sentences.append((line_num, current.strip()))
                current = ""
        if current.strip():
            sentences.append((line_num, current.strip()))
    return sentences


def split_paragraphs(text: str) -> list[tuple[int, str]]:
    """Split text into (start_line, paragraph) pairs."""
    paragraphs, current, start = [], [], 1
    for line_num, line in enumerate(text.split("\n"), 1):
        stripped = line.strip()
        is_break = (not stripped or re.match(r"^#{1,6}\s", stripped)
                    or re.match(r"^[-*]{3,}$", stripped))
        if is_break:
            if current:
                paragraphs.append((start, "\n".join(current)))
                current = []
            continue
        if not current:
            start = line_num
        current.append(stripped)
    if current:
        paragraphs.append((start, "\n".join(current)))
    return paragraphs


def count_sentences_in_paragraph(para_text: str) -> int:
    endings = re.findall(r'[.!?]+["\'”’]?(?:\s|$)', para_text)
    return len(endings) if endings else 1


def calculate_dialogue_ratio(text: str) -> tuple[float, int, int]:
    """Share of words inside double quotes (straight or curly)."""
    total = count_words(text)
    if total == 0:
        return 0.0, 0, 0
    dialogue_words = 0
    for line in text.split("\n"):
        for match in re.findall(r'"([^"]*)"|“([^”]*)”', line):
            dialogue_words += count_words(match[0] or match[1])
    return dialogue_words / total, dialogue_words, total


def _short(text: str, n: int = 80) -> str:
    return text[:n] + "..." if len(text) > n else text


def find_adverb_tags(text: str) -> list[Issue]:
    issues = []
    for line_num, line in enumerate(text.split("\n"), 1):
        for match in re.finditer(r"\b(said|asked)\s+(\w+ly)\b", line, re.IGNORECASE):
            verb, adverb = match.groups()
            issues.append(Issue(line_num, match.group(0), f'Adverb dialogue tag: "{verb} {adverb}"',
                                "Check the book's style doc; an action beat may carry it better"))
    return issues


def find_telling_patterns(text: str) -> list[Issue]:
    issues = []
    emotions = "|".join(TELLING_EMOTIONS)
    for line_num, line in enumerate(text.split("\n"), 1):
        for template, name in TELLING_PATTERNS:
            for match in re.finditer(template.format(emotions=emotions), line, re.IGNORECASE):
                issues.append(Issue(line_num, match.group(0), f"Possible telling: {name}",
                                    "Judge by purpose (WR rules); not every naming of an emotion is a fault"))
    return issues


def find_banned_words(text: str, banned: list[str]) -> list[Issue]:
    issues = []
    patterns = []
    for term in banned:
        body = r"\s+".join(re.escape(part) for part in term.split())
        patterns.append((term, re.compile(rf"(?<!\w){body}(?!\w)", re.IGNORECASE)))
    for line_num, line in enumerate(text.split("\n"), 1):
        for term, pattern in patterns:
            if pattern.search(line):
                issues.append(Issue(line_num, _short(line.strip()), f'Banned word: "{term}"',
                                    "Replace with a plain alternative"))
    return issues


def find_wrong_quotes(text: str) -> list[Issue]:
    issues = []
    single_quote_dialogue = r"(?<![a-zA-Z])'[^']{10,}'(?![a-zA-Z])"
    for line_num, line in enumerate(text.split("\n"), 1):
        if re.search(r"[«»]", line):
            issues.append(Issue(line_num, _short(line.strip()), "Guillemets detected",
                                "Check the quotation style in the book's style doc"))
        if re.search(single_quote_dialogue, line):
            issues.append(Issue(line_num, _short(line.strip()), "Single quotes around a long span",
                                "Check the quotation style in the book's style doc"))
    return issues


def analyze_repetitions(text: str) -> list[Issue]:
    issues = []
    clean = re.sub(r"^#{1,6}\s.*$", "", text, flags=re.MULTILINE)
    clean = re.sub(r"^[-*]{3,}$", "", clean, flags=re.MULTILINE)
    words = re.findall(r"\b[a-zA-Z']+\b", clean.lower())
    filtered = [w for w in words if w not in COMMON_WORDS and len(w) > 2]
    num_pages = max(1, len(words) // WORDS_PER_PAGE)
    for word, count in Counter(filtered).most_common(20):
        per_page = count / num_pages
        if per_page > REPETITION_THRESHOLD:
            issues.append(Issue(0, f'"{word}" appears {count} times',
                                f"Repetition: {per_page:.1f} per page (>{REPETITION_THRESHOLD})",
                                "Character names and key terms repeat by design; vary the rest"))
    return issues


def analyze_chapter(text: str, filename: str, limits: Limits, banned: list[str]) -> Report:
    report = Report(filename=filename)
    stats = report.statistics
    stats.word_count = count_words(text)

    # Sentences
    sentences = split_sentences(text)
    stats.sentence_count = len(sentences)
    if sentences:
        lengths = [(line, count_words(sent), sent) for line, sent in sentences]
        stats.avg_sentence_length = sum(n for _, n, _ in lengths) / len(lengths)
        longest = max(lengths, key=lambda item: item[1])
        stats.max_sentence_length, stats.max_sentence_line = longest[1], longest[0]
        hard = limits.max_sentence_words
        for line, n, sent in lengths:
            if hard is not None and n > hard:
                report.blocking_errors.append(Issue(
                    line, _short(sent), f"Sentence exceeds hard limit of {hard} words ({n} words)",
                    "Split the sentence"))
            elif n > SENTENCE_WARN:
                report.warnings.append(Issue(line, _short(sent), f"Long sentence ({n} words)",
                                             "Check against the book's style doc"))

    # Dialogue share
    ratio, dialogue_words, total = calculate_dialogue_ratio(text)
    stats.dialogue_ratio, stats.dialogue_words = ratio, dialogue_words
    if limits.min_dialogue_pct is not None and ratio * 100 < limits.min_dialogue_pct:
        report.blocking_errors.append(Issue(
            0, f"{ratio * 100:.1f}% dialogue ({dialogue_words}/{total} words)",
            f"Dialogue below hard limit of {limits.min_dialogue_pct:g}%",
            "Raise the dialogue share or ask Stephen to change the limit"))

    # Paragraphs (always a warning)
    for line, para in split_paragraphs(text):
        sent_count = count_sentences_in_paragraph(para)
        if sent_count > PARAGRAPH_MAX_SENTENCES:
            stats.paragraphs_over_limit += 1
            report.warnings.append(Issue(line, _short(para),
                                         f"Paragraph has {sent_count} sentences (>{PARAGRAPH_MAX_SENTENCES})",
                                         "Consider splitting"))

    # Word count
    if limits.word_min is not None and limits.word_max is not None:
        if not limits.word_min <= stats.word_count <= limits.word_max:
            side = "below" if stats.word_count < limits.word_min else "above"
            issue = Issue(0, f"{stats.word_count} words",
                          f"Word count {side} range {limits.word_min}-{limits.word_max}",
                          "Expand or trim" if limits.word_range_hard else "Advisory: range is not a hard limit")
            (report.blocking_errors if limits.word_range_hard else report.warnings).append(issue)

    # Patterns (warnings)
    report.warnings.extend(find_adverb_tags(text))
    report.warnings.extend(find_telling_patterns(text))
    report.warnings.extend(find_wrong_quotes(text))
    report.warnings.extend(analyze_repetitions(text))

    # Banned words: blocking only when forbidden_words is a hard limit
    banned_issues = find_banned_words(text, banned)
    stats.banned_hits = len(banned_issues)
    (report.blocking_errors if limits.forbidden_hard else report.warnings).extend(banned_issues)

    return report


# --- Report ---

def _mark(ok: bool, hard: bool) -> str:
    if ok:
        return "ok"
    return "BLOCKING" if hard else "warning"


def _issue_lines(issues: list[Issue]) -> list[str]:
    if not issues:
        return ["None.", ""]
    out = []
    for issue in issues:
        where = f"line {issue.line}" if issue.line > 0 else "CHAPTER"
        out.append(f"- [{where}] {issue.rule}")
        out.append(f'  - Text: "{issue.text}"')
        if issue.suggestion:
            out.append(f"  - Note: {issue.suggestion}")
    out.append("")
    return out


def format_report(report: Report, limits: Limits) -> str:
    s = report.statistics
    verdict = "FAIL" if report.blocking_errors else "PASS"
    lines = [
        "---",
        "tool: style_checker",
        f"file: {report.filename}",
        f"hard_limit_verdict: {verdict}",
        f"hard_limit_blockers: {len(report.blocking_errors)}",
        f"warnings: {len(report.warnings)}",
        "---",
        "",
        f"# Technical style measurements: {report.filename}",
        "",
        "Script output for the style-reviewer. Only metrics listed under",
        "'Hard limits' in book.md can block; everything else is advisory.",
        "",
        "## Settings used",
        "",
        f"- Book settings: {limits.book_settings}",
        f"- Word range: {limits.word_min}-{limits.word_max} "
        f"({'hard limit' if limits.word_range_hard else 'advisory'})"
        if limits.word_min is not None else "- Word range: not set (not checked)",
        f"- Max sentence words: {limits.max_sentence_words} (hard limit)"
        if limits.max_sentence_words is not None else f"- Max sentence words: no hard limit (warn above {SENTENCE_WARN})",
        f"- Min dialogue: {limits.min_dialogue_pct:g}% (hard limit)"
        if limits.min_dialogue_pct is not None else "- Min dialogue: no limit (measured only)",
        f"- Banned words: {'hard limit' if limits.forbidden_hard else 'advisory'}; source: {limits.banned_source}",
    ]
    lines += [f"- Note: {n}" for n in limits.notes]
    lines += ["", "## Statistics", ""]

    wc_ok = limits.word_min is None or limits.word_min <= s.word_count <= limits.word_max
    lines.append(f"- Word count: {s.word_count} [{_mark(wc_ok, limits.word_range_hard)}]")
    lines.append(f"- Sentence count: {s.sentence_count}")
    avg_ok = SENTENCE_AVG_MIN <= s.avg_sentence_length <= SENTENCE_AVG_MAX
    lines.append(f"- Avg sentence length: {s.avg_sentence_length:.1f} words "
                 f"(reference {SENTENCE_AVG_MIN}-{SENTENCE_AVG_MAX}) [{'ok' if avg_ok else 'info'}]")
    max_cap = limits.max_sentence_words if limits.max_sentence_words is not None else SENTENCE_WARN
    max_ok = s.max_sentence_length <= max_cap
    lines.append(f"- Max sentence length: {s.max_sentence_length} words (line {s.max_sentence_line}) "
                 f"[{_mark(max_ok, limits.max_sentence_words is not None)}]")
    if limits.min_dialogue_pct is None:
        dial_mark = "measured only"
    else:
        dial_mark = _mark(s.dialogue_ratio * 100 >= limits.min_dialogue_pct, True)
    lines.append(f"- Dialogue share: {s.dialogue_ratio * 100:.1f}% ({s.dialogue_words} words) [{dial_mark}]")
    lines.append(f"- Paragraphs > {PARAGRAPH_MAX_SENTENCES} sentences: {s.paragraphs_over_limit}")
    lines.append(f"- Banned-word hits: {s.banned_hits} [{_mark(s.banned_hits == 0, limits.forbidden_hard)}]")
    lines.append("")

    lines += ["## Blocking (hard limits only)", ""] + _issue_lines(report.blocking_errors)
    lines += ["## Warnings (advisory)", ""] + _issue_lines(report.warnings)
    lines += [
        "## Left to the style-reviewer",
        "",
        "POV, tense, thought formatting, chapter endings, voice and register are",
        "decided by the book's style doc (context/style.md), not by this script.",
        "",
        "## Verdict",
        "",
        f"**{verdict}** - {len(report.blocking_errors)} hard-limit blocker(s), "
        f"{len(report.warnings)} warning(s)",
        "",
    ]
    return "\n".join(lines)


def extract_chapter_number(filename: str) -> str:
    match = re.search(r"chap(?:ter|itre)[_ -]?(\d+)", filename, re.IGNORECASE)
    return match.group(1).zfill(2) if match else "XX"


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Technical style checker for chapter drafts (warnings unless book.md sets hard limits)",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Example:
  python3 style_checker.py --book-settings .work/echo/context/book.md \\
      --report-dir .work/echo .work/echo/chapter-15-humanized.md

Exit codes: 0 no hard-limit blocker, 1 a hard-limit blocker fired, 2 usage or file error.
        """,
    )
    parser.add_argument("files", nargs="+", help="Chapter file(s) to analyze")
    parser.add_argument("--report-dir", type=Path, default=None,
                        help="Where to write chapter-NN-tech-report.md (default: the chapter file's folder)")
    parser.add_argument("--book-settings", type=Path, default=None,
                        help="Path to book.md; reads 'Chapter word range' and the 'Hard limits' section")
    parser.add_argument("--anti-patterns", type=Path, default=DEFAULT_ANTI_PATTERNS,
                        help=f"Banned-word source (default: {DEFAULT_ANTI_PATTERNS})")
    parser.add_argument("--min-words", type=int, default=None, help="Override the word range minimum")
    parser.add_argument("--max-words", type=int, default=None, help="Override the word range maximum")
    args = parser.parse_args()

    limits = Limits()
    if args.book_settings is not None:
        if not args.book_settings.exists():
            print(f"Error: book settings not found: {args.book_settings}")
            return 2
        parse_book_settings(args.book_settings, limits)
    else:
        limits.notes.append("No --book-settings given: every metric is a warning.")
    if args.min_words is not None:
        limits.word_min = args.min_words
    if args.max_words is not None:
        limits.word_max = args.max_words
    if (limits.word_min is None) != (limits.word_max is None):
        limits.notes.append("Only one end of the word range is set; word count not checked.")
        limits.word_min = limits.word_max = None
    if limits.word_range_hard and limits.word_min is None:
        limits.notes.append("word_range is a hard limit but no range is set; not checked.")
        limits.word_range_hard = False

    banned = load_banned_words(args.anti_patterns, limits)

    exit_code = 0
    for filepath in (Path(f) for f in args.files):
        if not filepath.exists():
            print(f"Error: file not found: {filepath}")
            return 2
        text = filepath.read_text(encoding="utf-8")
        report = analyze_chapter(text, filepath.name, limits, banned)

        report_dir = args.report_dir if args.report_dir is not None else filepath.resolve().parent
        report_dir.mkdir(parents=True, exist_ok=True)
        report_path = report_dir / f"chapter-{extract_chapter_number(filepath.name)}-tech-report.md"
        report_path.write_text(format_report(report, limits), encoding="utf-8")

        print(f"Analyzing: {filepath.name}")
        if report.blocking_errors:
            exit_code = 1
            print(f"  FAIL - {len(report.blocking_errors)} hard-limit blocker(s)")
        else:
            print("  PASS - no hard-limit blockers")
        print(f"  {len(report.warnings)} warning(s)")
        print(f"  Report: {report_path}")
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
