/**
 * Deterministic contract & SOW clause risk scanner (zero LLM calls).
 * Pure ES module: works in browsers and Node.js 22+ with zero dependencies.
 */

import { findMatch } from "./text-match.js";

// A protection only counts when it is stated, not when it is negated ("no deposit").
export const PROTECTION_CHECKS = [
  {
    patterns: ["deposit", "upfront", "up-front", "advance payment", "milestones?"],
    message: "No upfront deposit or milestone schedule detected — add 40/30/30 milestones before starting."
  },
  {
    patterns: ["change orders?", "change requests?", "out[- ]of[- ]scope"],
    message: "No change-order clause detected — clarify how out-of-scope requests are quoted."
  },
  {
    patterns: ["late fees?", "late payments?", "overdue", "interest (?:at|of) \\d", "\\d+(?:\\.\\d+)?% (?:monthly |per month |per annum )?interest", "pause (?:active |all )?work"],
    message: "No late-payment fee or work-pause clause detected."
  }
];

export function scanContractClauses(contractText, rulePack) {
  if (!rulePack) throw new Error("rulePack is required");
  const text = String(contractText || "").trim();

  if (!text) {
    return {
      rulePackId: rulePack.id,
      clauseRiskScore: 0,
      riskLevel: "NONE",
      findings: [],
      missingProtections: []
    };
  }

  const findings = [];
  for (const rule of rulePack.clauseRules || []) {
    const matched = findMatch(text, rule.patterns, { isRegex: true });
    if (matched) {
      findings.push({
        id: rule.id,
        title: rule.title,
        severity: rule.severity,
        points: rule.points,
        matchedPhrase: matched.term,
        evidence: matched.snippet,
        explanation: rule.explanation,
        redline: rule.redline
      });
    }
  }

  const missingProtections = PROTECTION_CHECKS
    .filter((check) => !findMatch(text, check.patterns, { isRegex: true }))
    .map((check) => check.message);

  const rawScore = findings.reduce((acc, f) => acc + f.points, 0) + missingProtections.length * 4;
  const clauseRiskScore = Math.min(100, rawScore);

  return {
    rulePackId: rulePack.id,
    clauseRiskScore,
    riskLevel: clauseRiskScore >= 50 ? "HIGH" : clauseRiskScore >= 25 ? "MEDIUM" : "LOW",
    findings,
    missingProtections
  };
}
