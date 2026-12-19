/**
 * Shared, zero-dependency text matching helpers for the ScopeGuard rules engine.
 *
 * - Whole-word matching: "ai" no longer matches "maintain", "live" no longer matches "deliver".
 *   A trailing plural "s"/"es" is allowed, so "payment" still matches "payments".
 * - Negation awareness: a match is skipped when a negation word appears shortly before it in
 *   the same sentence, e.g. "shall NOT be required to provide unlimited revisions" or
 *   "Out of scope: payments, chat".
 */

const NEGATION_RE =
  /\b(?:not|no|never|without|nor|excluding|exclude[sd]?|except|neither|out of scope|not included)\b|n't\b/i;

// How far back (in words) a negation word can sit and still negate the match.
const NEGATION_WINDOW_WORDS = 6;

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Builds a case-insensitive regex that only matches the term as a whole word or phrase.
 *
 * :param term: The keyword or pattern source.
 * :param isRegex: True when `term` is already regex source (rule-pack patterns).
 * :returns: A global, case-insensitive RegExp.
 */
export function wholeWordRegex(term, isRegex = false) {
  const body = isRegex ? term : escapeRegExp(term);
  const plural = isRegex ? "" : "(?:s|es)?";
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${body})${plural}(?![\\p{L}\\p{N}])`, "giu");
}

/**
 * Returns true when a negation word appears within a few words before `index`,
 * without crossing a sentence boundary.
 *
 * :param text: The full text being scanned.
 * :param index: The start index of the match.
 * :returns: Whether the match is negated.
 */
export function isNegated(text, index) {
  const before = text.slice(Math.max(0, index - 120), index);
  const sentenceStart = Math.max(before.lastIndexOf("."), before.lastIndexOf("\n"), before.lastIndexOf(";"));
  const clause = sentenceStart >= 0 ? before.slice(sentenceStart + 1) : before;
  const words = clause.trim().split(/\s+/).filter(Boolean);
  const window = words.slice(-NEGATION_WINDOW_WORDS).join(" ");
  return NEGATION_RE.test(window);
}

/**
 * Finds the first non-negated whole-word match of any term.
 *
 * :param text: The text to scan.
 * :param terms: Keywords or regex sources to look for.
 * :param options: `{ isRegex }` — treat terms as regex source.
 * :returns: `{ term, index, snippet }` for the first live match, or null.
 */
export function findMatch(text, terms, { isRegex = false } = {}) {
  for (const term of terms || []) {
    const re = wholeWordRegex(term, isRegex);
    let m;
    while ((m = re.exec(text)) !== null) {
      if (!isNegated(text, m.index)) {
        return { term, index: m.index, snippet: snippetAround(text, m.index, m[0].length) };
      }
      if (m[0].length === 0) re.lastIndex += 1;
    }
  }
  return null;
}

/**
 * Returns every term that has at least one non-negated whole-word match.
 *
 * :param text: The text to scan.
 * :param terms: Keywords or regex sources to look for.
 * :param options: `{ isRegex }` — treat terms as regex source.
 * :returns: The matched terms, in input order.
 */
export function findAllTerms(text, terms, options = {}) {
  return (terms || []).filter((term) => findMatch(text, [term], options) !== null);
}

/**
 * Returns a short excerpt around a match, for showing the evidence behind a finding.
 */
export function snippetAround(text, index, length, pad = 40) {
  const start = Math.max(0, index - pad);
  const end = Math.min(text.length, index + length + pad);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).replace(/\s+/g, " ").trim()}${end < text.length ? "…" : ""}`;
}

/**
 * The longest sentence sentenceAround quotes whole. A longer one, such as contract text
 * pasted with no full stops or line breaks, is cut to this many characters around the
 * match, so each finding stays small and a shared scan stays under the runtime's 64 KB
 * limit on action results.
 */
export const MAX_SENTENCE_CHARS = 400;

/**
 * Returns the whole sentence or clause that contains `index`, so a redline can quote the
 * text it replaces. Sentences end at ". ", "; ", "! ", "? " or a line break; a decimal
 * point such as "1.5%" does not end one. A sentence longer than MAX_SENTENCE_CHARS is cut
 * around `index`, with "…" where it was cut.
 *
 * :param text: The full text.
 * :param index: An index inside the sentence.
 * :returns: The trimmed sentence, with its closing punctuation.
 */
export function sentenceAround(text, index) {
  const boundary = /[.;!?](?=\s|$)|\n/g;
  let start = 0;
  let end = text.length;
  let m;
  while ((m = boundary.exec(text)) !== null) {
    if (m.index < index) {
      start = m.index + 1;
    } else {
      end = m[0] === "\n" ? m.index : m.index + 1;
      break;
    }
  }
  if (end - start > MAX_SENTENCE_CHARS) {
    const from = Math.max(start, Math.min(index - MAX_SENTENCE_CHARS / 2, end - MAX_SENTENCE_CHARS));
    const to = from + MAX_SENTENCE_CHARS;
    return `${from > start ? "…" : ""}${text.slice(from, to).replace(/\s+/g, " ").trim()}${to < end ? "…" : ""}`;
  }
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}
