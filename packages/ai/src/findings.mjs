// Review findings (V3-P5 contract section 4): parse a review reply into findings that cite story objects. Pure. Nothing is dropped silently:
// lines that do not match the form go to `unparsed`.

export const MAX_FINDINGS = 100;
const LINE_RE = /^\s*FINDING:\s*(.+?)\s*\|\s*EVIDENCE:\s*(.*?)\s*\|\s*CONFIDENCE:\s*(high|medium|low)\s*$/i;

/**
 * @param {string} reply the model's reply @param {Iterable<string>} allowedRefs refs whose files were included in the sent context
 * @returns {{ findings: { text: string, evidence: { ref: string, cited: boolean }[], confidence: 'high' | 'medium' | 'low' }[], unparsed: string[] }}
 */
export function parseFindings(reply, allowedRefs) {
  const allowed = new Set(allowedRefs ?? []);
  /** @type {{ text: string, evidence: { ref: string, cited: boolean }[], confidence: 'high' | 'medium' | 'low' }[]} */
  const findings = [];
  /** @type {string[]} */
  const unparsed = [];
  for (const line of String(reply ?? '').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const m = LINE_RE.exec(line);
    if (!m || findings.length >= MAX_FINDINGS) {
      unparsed.push(line.trim());
      continue;
    }
    const refs = [...new Set(m[2].split(',').map((r) => r.trim()).filter((r) => r !== ''))];
    findings.push({
      text: m[1],
      evidence: refs.map((ref) => ({ ref, cited: allowed.has(ref) })),
      confidence: /** @type {'high' | 'medium' | 'low'} */ (m[3].toLowerCase()),
    });
  }
  return { findings, unparsed };
}
