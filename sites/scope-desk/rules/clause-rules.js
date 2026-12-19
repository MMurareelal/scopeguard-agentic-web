/**
 * Deterministic contract & SOW clause risk scanner (zero LLM calls).
 * Pure ES module: works in browsers and Node.js 22+ with zero dependencies.
 */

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
    const matched = rule.patterns.find((p) => new RegExp(p, "i").test(text));
    if (matched) {
      findings.push({
        id: rule.id,
        title: rule.title,
        severity: rule.severity,
        points: rule.points,
        matchedPhrase: matched,
        explanation: rule.explanation,
        redline: rule.redline
      });
    }
  }

  const missingProtections = [];
  if (!/(deposit|upfront|milestone)/i.test(text)) {
    missingProtections.push("No upfront deposit or milestone schedule detected — add 40/30/30 milestones before starting.");
  }
  if (!/(change order|out of scope|out-of-scope)/i.test(text)) {
    missingProtections.push("No change-order clause detected — clarify how out-of-scope requests are quoted.");
  }
  if (!/(late fee|overdue|interest)/i.test(text)) {
    missingProtections.push("No late-payment fee or work-pause clause detected.");
  }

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
