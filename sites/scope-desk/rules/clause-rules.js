/**
 * Deterministic contract & SOW clause risk scanner (zero LLM calls).
 * Pure ES module: works in browsers and Node.js 22+ with zero dependencies.
 */

import { isNegated, sentenceAround, snippetAround, wholeWordRegex } from "./text-match.js";

// After "late payment" or "overdue": the rest of the sentence waives any charge, as in
// "carry no interest or fee", "are not subject to a fee" or "free of penalty".
const NO_CHARGE_AFTER =
  "(?![^.;]{0,60}\\b(?:no|not|never|without|free of|waive[sd]?)\\b[^.;]{0,30}\\b(?:interest|fees?|penalt(?:y|ies)|charges?|surcharges?))";

// A protection only counts when it is stated, not when it is negated ("no deposit").
export const PROTECTION_CHECKS = [
  {
    id: "deposit_schedule",
    patterns: ["deposit", "upfront", "up-front", "advance payment", "milestones?"],
    message: "No upfront deposit or milestone schedule detected — add 40/30/30 milestones before starting.",
    clause: "Client pays a 40% deposit before work starts, 30% on acceptance of the working staging demo, and 30% on final delivery."
  },
  {
    id: "change_orders",
    patterns: ["change orders?", "change requests?", "out[- ]of[- ]scope"],
    message: "No change-order clause detected — clarify how out-of-scope requests are quoted.",
    clause: "Work outside this Statement of Work is quoted in writing as a change order and starts only after Client approves it in writing."
  },
  {
    id: "late_fees",
    // "Late payments" and "overdue" count only when the sentence doesn't waive the charge:
    // "Late payments carry no interest or fee" states no protection.
    patterns: ["late fees?", `late payments?${NO_CHARGE_AFTER}`, `overdue${NO_CHARGE_AFTER}`, "interest (?:at|of) \\d", "\\d+(?:\\.\\d+)?% (?:monthly |per month |per annum )?interest", "pause (?:active |all )?work"],
    message: "No late-payment fee or work-pause clause detected.",
    clause: "Invoices are payable within 14 days. Overdue balances accrue a 1.5% monthly late fee, and work pauses after 7 days past due."
  }
];

/**
 * Tidy pasted contract text so wording copied from a PDF or a word processor still matches:
 * curly apostrophes become straight, non-breaking spaces and runs of spaces become one
 * space, and a line break inside a sentence (a PDF's hard wrap) becomes a space. A line
 * break after sentence punctuation, before a list item or numbered clause, or at a blank
 * line is kept, so it still ends the sentence.
 *
 * :param text: The contract text.
 * :returns: The tidied text.
 */
export function normalizeContractText(text) {
  return text
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\u00A0\u2007\u202F]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/([^\n.;:!?])\n(?!\n|[-*•]|\d+(?:\.\d+)+\s|\d+[.)]\s|\(?[a-z]\)\s|\(?[ivx]+\)\s)/gi, "$1 ");
}

// Phrases with "no"/"not" that never negate what follows: "no later than 90 days". They
// are masked, letter for letter, before the negation check, so indexes stay the same.
const NON_NEGATING_RE = /\b(?:no|not) (?:later|less|fewer) than\b/gi;

// A double negative states the thing: "will not start without a deposit", "work does not
// begin until the deposit is paid". A plain negation word, then "without", "until" or
// "unless", with no further negation after it.
const DOUBLE_NEGATION_RE =
  /(?:\b(?:not|no|never|cannot)\b|n't\b)[^]*?\b(?:without|until|unless)\b(?![^]*(?:\b(?:not|no|never|nor|cannot|excluding|except)\b|n't\b))/i;

/**
 * True when a clause match is negated, with contract wording in mind: "no later than" is
 * not a negation, and a double negative ("not ... without") states the thing.
 *
 * :param masked: The contract text with non-negating phrases masked.
 * :param index: The start index of the match.
 * :param length: The length of the match.
 * :returns: Whether the match is negated.
 */
function isClauseNegated(masked, index, length) {
  if (!isNegated(masked, index, length)) return false;
  const before = masked.slice(Math.max(0, index - 120), index);
  const sentenceStart = Math.max(before.lastIndexOf(". "), before.lastIndexOf("\n"), before.lastIndexOf(";"));
  return !DOUBLE_NEGATION_RE.test(sentenceStart >= 0 ? before.slice(sentenceStart + 1) : before);
}

/**
 * Finds the first match of any pattern that is not negated.
 *
 * :param text: The normalized contract text.
 * :param masked: The same text with non-negating phrases masked.
 * :param patterns: Regex sources from the rule pack.
 * :returns: `{ term, index, snippet }`, or null.
 */
function findClauseMatch(text, masked, patterns) {
  for (const term of patterns || []) {
    const re = wholeWordRegex(term, true);
    let m;
    while ((m = re.exec(text)) !== null) {
      if (!isClauseNegated(masked, m.index, m[0].length)) {
        return { term, index: m.index, snippet: snippetAround(text, m.index, m[0].length) };
      }
      if (m[0].length === 0) re.lastIndex += 1;
    }
  }
  return null;
}

export function scanContractClauses(contractText, rulePack) {
  if (!rulePack) throw new Error("rulePack is required");
  const text = typeof contractText === "string" ? normalizeContractText(contractText).trim() : "";

  if (!text) {
    return {
      rulePackId: rulePack.id,
      clauseRiskScore: 0,
      riskLevel: "NONE",
      findings: [],
      missingProtections: [],
      missingProtectionClauses: []
    };
  }

  const masked = text.replace(NON_NEGATING_RE, (phrase) => phrase.replace(/[a-z]/gi, "x"));
  const findings = [];
  for (const rule of rulePack.clauseRules || []) {
    const matched = findClauseMatch(text, masked, rule.patterns);
    if (matched) {
      findings.push({
        id: rule.id,
        title: rule.title,
        severity: rule.severity,
        points: rule.points,
        matchedPhrase: matched.term,
        evidence: matched.snippet,
        sentence: sentenceAround(text, matched.index),
        explanation: rule.explanation,
        redline: rule.redline
      });
    }
  }

  const missingChecks = PROTECTION_CHECKS.filter((check) => !findClauseMatch(text, masked, check.patterns));
  const missingProtections = missingChecks.map((check) => check.message);
  const missingProtectionClauses = missingChecks.map((check) => ({ id: check.id, message: check.message, clause: check.clause }));

  // Each missing protection adds points: a contract with no deposit, no change-order process
  // and no late fee is risky even when no single clause is predatory.
  const missingPoints = Number.isFinite(rulePack.missingProtectionPoints) ? rulePack.missingProtectionPoints : 4;
  const rawScore = findings.reduce((acc, f) => acc + f.points, 0) + missingProtections.length * missingPoints;
  const clauseRiskScore = Math.min(100, rawScore);

  return {
    rulePackId: rulePack.id,
    clauseRiskScore,
    riskLevel: clauseRiskScore >= 50 ? "HIGH" : clauseRiskScore >= 25 ? "MEDIUM" : "LOW",
    findings,
    missingProtections,
    missingProtectionClauses
  };
}
