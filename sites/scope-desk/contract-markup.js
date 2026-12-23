// Mark up the visitor's own contract: find each flagged sentence in the text they pasted
// and pair it with its replacement. Pure functions, no DOM.
//
// The scanner reads a tidied copy of the contract (straight quotes, single spaces, hard
// wraps joined), so its sentences are matched back to the original loosely on spaces and
// quote marks, and strictly on everything else. A sentence that isn't found exactly is
// handed back as "unplaced": the page shows it apart and never strikes the wrong words.

const QUOTES = { "'": "['\u2018\u2019\u2032]", '"': "[\"\u201C\u201D]" };

/** A pattern for one whole sentence as the visitor may have typed or pasted it. */
function sentencePattern(sentence) {
  const words = sentence.trim().split(/\s+/).map((word) =>
    word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/['"]/g, (q) => QUOTES[q])
  );
  // It must start where a sentence starts and end where one ends, so a short sentence is
  // never found inside a longer one.
  return new RegExp(`(?<=^\\s*|[.;!?]\\s+|[\\n\\r]\\s*)${words.join("\\s+")}(?=\\s|$)`, "u");
}

/**
 * Split a contract into the text that stays and the sentences that change.
 *
 * :param contractText: The contract as the visitor pasted it.
 * :param clauses: The scanContractClauses result for it.
 * :return: {parts, unplaced, additions}. parts, in order, are {text} or
 *   {text, replacement, findings}; joining every text gives the contract back. unplaced
 *   are findings whose sentence wasn't found whole. additions are {id, message, clause}
 *   for each missing protection.
 */
export function markUpContract(contractText, clauses) {
  // One sentence can trip several rules: it is struck once and gets all their wording.
  const bySentence = new Map();
  for (const f of clauses.findings) {
    bySentence.set(f.sentence, [...(bySentence.get(f.sentence) || []), f]);
  }

  const changes = [];
  const unplaced = [];
  for (const [sentence, findings] of bySentence) {
    // "…" marks a very long sentence the scanner cut, so its real ends aren't known.
    const cut = !sentence || sentence.startsWith("…") || sentence.endsWith("…");
    const match = cut ? null : sentencePattern(sentence).exec(contractText);
    if (match) changes.push({ start: match.index, end: match.index + match[0].length, findings });
    else unplaced.push(...findings);
  }
  changes.sort((a, b) => a.start - b.start);

  const parts = [];
  let at = 0;
  for (const { start, end, findings } of changes) {
    if (start > at) parts.push({ text: contractText.slice(at, start) });
    parts.push({ text: contractText.slice(start, end), replacement: findings.map((f) => f.redline).join(" "), findings });
    at = end;
  }
  if (at < contractText.length) parts.push({ text: contractText.slice(at) });
  return { parts, unplaced, additions: clauses.missingProtectionClauses || [] };
}
