/**
 * Shared, zero-dependency text matching helpers for the Fairscope rules engine.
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

// "Out of scope: a, b, c" rules out the whole list, however long, up to the sentence end.
const LIST_NEGATION_RE = /\b(?:out of scope|not in scope|not included|excluded|exclusions|excluding|not needed|not required)\s*:/i;

// "Payments are not needed", "a mobile app is not required": a negation just after the term.
const TRAILING_NEGATION_RE =
  /^\W*(?:\S+\s+){0,3}?(?:(?:is|are|will|would|should)\s+)?(?:not|\w+n't)\s+(?:be\s+)?(?:needed|required|necessary|included|wanted|in scope|part of)\b|^\W*(?:\S+\s+){0,3}?(?:is|are)\s+out of scope\b/i;

// How far past the match (in characters) a trailing negation is looked for.
const TRAILING_WINDOW_CHARS = 60;

// A negation stops at "and"/"or"/"while" when a new subject and verb follow it: in "Client
// is not a reseller and Contractor provides unlimited revisions" the "not" is about the
// reseller, not the revisions. "Does not include payments and chat" has no verb after the
// "and", so the "not" still covers "chat".
const NEGATION_GLOBAL_RE = new RegExp(NEGATION_RE.source, "gi");
const NEW_CLAUSE_RE =
  /\b(?:and|or|while|whereas|although|though)\s+(?:\S+\s+){0,3}?(?:shall|will|must|may|can|could|would|should|is|are|was|were|has|have|had|does|do|did|provides?|offers?|includes?|agrees?|retains?|owns?|pays?|receives?|gets?|grants?|keeps?|delivers?|supplies|supply|requires?|accepts?|gives?|needs?|wants?|appl(?:y|ies))\b(?!\S*\s*n't)/i;

/**
 * True when the last negation word in `window` is followed by a conjunction that opens a
 * new clause (a new subject and verb), so the negation does not reach past it.
 *
 * The new clause's subject and verb may be part of the match itself: in "Work starts
 * without a deposit, and Client owns all pre-existing tools" the match starts at "Client
 * owns", so `ahead`, the matched text, is read too. The verb has to be inside the match:
 * in "No penalties or liquidated damages apply" the match "liquidated damages" is the
 * subject of a verb the negation still covers.
 *
 * :param window: The few words just before a match.
 * :param ahead: The matched text. Optional.
 * :returns: Whether the match sits in a new clause after the negation.
 */
function startsNewClause(window, ahead = "") {
  const last = [...window.matchAll(NEGATION_GLOBAL_RE)].pop();
  if (!last) return false;
  const tail = window.slice(last.index + last[0].length);
  if (NEGATION_RE.test(tail)) return false;
  if (NEW_CLAUSE_RE.test(tail)) return true;
  const joined = `${tail} ${ahead}`;
  const clause = NEW_CLAUSE_RE.exec(joined);
  // The conjunction must come before the match, and nothing up to the verb may negate it.
  return Boolean(clause) && clause.index < tail.length && !NEGATION_RE.test(joined.slice(0, clause.index + clause[0].length));
}

/**
 * Returns true when the match at `index` is ruled out: a negation word sits within a few
 * words before it ("no payments"), it is listed after "Out of scope:", or a negation
 * follows it ("payments are not needed"). Never crosses a sentence boundary, and "but"
 * starts a new clause, so "No rush, but we need payments" still counts payments.
 *
 * :param text: The full text being scanned.
 * :param index: The start index of the match.
 * :param length: The length of the match, to look just past it. Optional.
 * :returns: Whether the match is negated.
 */
export function isNegated(text, index, length = 0) {
  const before = text.slice(Math.max(0, index - 120), index);
  const sentenceStart = Math.max(before.lastIndexOf("."), before.lastIndexOf("\n"), before.lastIndexOf(";"));
  const sentence = sentenceStart >= 0 ? before.slice(sentenceStart + 1) : before;
  if (LIST_NEGATION_RE.test(sentence)) {
    return true;
  }
  const contrast = [...sentence.matchAll(/\bbut\b/gi)].pop();
  const clause = contrast ? sentence.slice(contrast.index + contrast[0].length) : sentence;
  const words = clause.replace(/\bnot only\b/gi, " ").trim().split(/\s+/).filter(Boolean);
  const window = words.slice(-NEGATION_WINDOW_WORDS).join(" ");
  if (NEGATION_RE.test(window) && !startsNewClause(window, text.slice(index, index + length))) {
    return true;
  }
  if (length > 0) {
    const after = text.slice(index + length, index + length + TRAILING_WINDOW_CHARS).split(/[.;!?\n,]|\bbut\b/i)[0];
    if (TRAILING_NEGATION_RE.test(after)) {
      return true;
    }
  }
  return false;
}

/**
 * Finds the first non-negated whole-word match of any term.
 *
 * :param text: The text to scan.
 * :param terms: Keywords or regex sources to look for.
 * :param options: `{ isRegex }` — treat terms as regex source.
 * :returns: `{ term, index, text, snippet }` for the first live match, or null.
 */
export function findMatch(text, terms, { isRegex = false } = {}) {
  for (const term of terms || []) {
    const re = wholeWordRegex(term, isRegex);
    let m;
    while ((m = re.exec(text)) !== null) {
      if (!isNegated(text, m.index, m[0].length)) {
        return { term, index: m.index, text: m[0], snippet: snippetAround(text, m.index, m[0].length) };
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
