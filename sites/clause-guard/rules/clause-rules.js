/**
 * Deterministic contract & SOW clause risk scanner (zero LLM calls).
 * Pure ES module: works in browsers and Node.js 22+ with zero dependencies.
 */

import { findMatch, sentenceAround } from "./text-match.js";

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
    patterns: ["late fees?", "late payments?", "overdue", "interest (?:at|of) \\d", "\\d+(?:\\.\\d+)?% (?:monthly |per month |per annum )?interest", "pause (?:active |all )?work"],
    message: "No late-payment fee or work-pause clause detected.",
    clause: "Invoices are payable within 14 days. Overdue balances accrue a 1.5% monthly late fee, and work pauses after 7 days past due."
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
      missingProtections: [],
      missingProtectionClauses: []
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
        sentence: sentenceAround(text, matched.index),
        explanation: rule.explanation,
        redline: rule.redline
      });
    }
  }

  const missingChecks = PROTECTION_CHECKS.filter((check) => !findMatch(text, check.patterns, { isRegex: true }));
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
