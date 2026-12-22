/**
 * Typed results for agents: turn an estimate and a clause scan into flags with stable
 * reason codes, and give one verdict an agent can branch on. Results carry them as
 * "flags", because a clause scan's own "findings" already holds its detailed matches.
 *
 * Codes come from the rule pack's own IDs, so they stay the same while those IDs do:
 * a clause rule "premature_ip_transfer" becomes CLAUSE_PREMATURE_IP_TRANSFER. The full
 * shape is published as JSON Schema in result-v1.schema.json.
 *
 * Pure ES module, zero dependencies.
 */

/** The version of the result shape described by result-v1.schema.json. */
export const RESULT_SCHEMA_VERSION = 1;

/** Finding severities, most serious first. */
export const SEVERITIES = Object.freeze(["critical", "warning", "info"]);

/** The verdicts, and what each tells the calling agent to do. */
export const RECOMMENDATIONS = Object.freeze({
  accept: "Nothing blocks this offer as written.",
  negotiate: "Workable, but fix the listed points before signing.",
  decline: "Don't accept the offer as made: its price is far outside the fair range. A counter-proposal can turn it into a fair offer."
});

/** The fixed codes. Rule-based codes add the rule pack ID after a prefix. */
export const CODES = Object.freeze({
  BUDGET_NOT_GIVEN: "BUDGET_NOT_GIVEN",
  BUDGET_LOWBALL: "BUDGET_LOWBALL",
  BUDGET_BELOW_FLOOR: "BUDGET_BELOW_FLOOR",
  BUDGET_FAIR: "BUDGET_FAIR",
  BUDGET_ABOVE_CEILING: "BUDGET_ABOVE_CEILING",
  BUDGET_OVERPRICED: "BUDGET_OVERPRICED",
  BUDGET_CHECK_FIGURE: "BUDGET_CHECK_FIGURE",
  BUDGET_NO_BRIEF: "BUDGET_NO_BRIEF",
  SCOPE_UNSCOPED_BRIEF: "SCOPE_UNSCOPED_BRIEF"
});

/** Prefixes for codes made from rule pack IDs. */
export const CODE_PREFIXES = Object.freeze({
  scopeRisk: "SCOPE_RISK_",
  clause: "CLAUSE_",
  clientClause: "CLIENT_CLAUSE_",
  missingProtection: "MISSING_",
  change: "CHANGE_"
});

const BUDGET_FINDINGS = {
  none: { code: CODES.BUDGET_NOT_GIVEN, severity: "info" },
  lowball: { code: CODES.BUDGET_LOWBALL, severity: "critical" },
  tight: { code: CODES.BUDGET_BELOW_FLOOR, severity: "warning" },
  fair: { code: CODES.BUDGET_FAIR, severity: "info" },
  above: { code: CODES.BUDGET_ABOVE_CEILING, severity: "info" },
  // More than 3x the ceiling: often a typo, or a brief that leaves out most of the work.
  check: { code: CODES.BUDGET_CHECK_FIGURE, severity: "warning" },
  no_brief: { code: CODES.BUDGET_NO_BRIEF, severity: "info" }
};

const CLAUSE_SEVERITY = { high: "critical", medium: "warning", low: "info" };

/**
 * Make a code from a rule pack ID.
 *
 * :param prefix: One of CODE_PREFIXES.
 * :param id: The rule pack ID, such as "unlimited_revisions_clause".
 * :return: Such as "CLAUSE_UNLIMITED_REVISIONS_CLAUSE".
 */
export function ruleCode(prefix, id) {
  return prefix + String(id).toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

/**
 * Findings for an estimate from analyzeScope.
 *
 * :param scope: The analyzeScope result.
 * :return: [{code, severity, source: "scope", ruleId, message, evidence}].
 */
export function scopeFindings(scope) {
  const findings = [];
  const budget = BUDGET_FINDINGS[scope.budgetStatus] || BUDGET_FINDINGS.none;
  findings.push({ ...budget, source: "budget", ruleId: null, message: scope.budgetAssessment, evidence: "" });
  if (scope.detectedModules.some((m) => m.id === "general_mvp")) {
    findings.push({
      code: CODES.SCOPE_UNSCOPED_BRIEF,
      severity: "warning",
      source: "scope",
      ruleId: "general_mvp",
      message: "No known feature was found in the brief, so the estimate is a generic MVP. Ask for a feature list.",
      evidence: ""
    });
  }
  for (const signal of scope.riskSignals) {
    findings.push({
      code: ruleCode(CODE_PREFIXES.scopeRisk, signal.id),
      severity: "warning",
      source: "scope",
      ruleId: signal.id,
      message: signal.advice,
      evidence: signal.evidence || ""
    });
  }
  return findings;
}

/**
 * Findings for a clause scan from scanContractClauses.
 *
 * :param clauses: The scanContractClauses result.
 * :return: [{code, severity, source: "clause" | "missing_protection", ruleId, message, evidence}].
 */
export function clauseFindings(clauses) {
  const findings = [];
  for (const f of clauses.findings || []) {
    findings.push({
      code: ruleCode(CODE_PREFIXES.clause, f.id),
      severity: CLAUSE_SEVERITY[f.severity] || "warning",
      source: "clause",
      ruleId: f.id,
      message: f.redline,
      evidence: f.evidence || ""
    });
  }
  for (const m of clauses.missingProtectionClauses || []) {
    findings.push({
      code: ruleCode(CODE_PREFIXES.missingProtection, m.id),
      severity: "warning",
      source: "missing_protection",
      ruleId: m.id,
      message: m.message,
      evidence: ""
    });
  }
  return findings;
}

/**
 * One verdict from a list of findings.
 *
 * decline: the offered budget is a lowball (under 75% of the fair floor) or, when the
 *   referee judges an offer, overpriced (over 125% of the fair ceiling).
 * negotiate: any other critical or warning finding.
 * accept: only informational findings.
 *
 * :param findings: Findings from scopeFindings and/or clauseFindings.
 * :return: {recommendation, reasonCodes, summary}. reasonCodes lists the findings that
 *   decided it, most serious first.
 */
export function verdictFor(findings) {
  const rank = (f) => SEVERITIES.indexOf(f.severity);
  const blocking = findings.filter((f) => f.severity !== "info").sort((a, b) => rank(a) - rank(b));
  const recommendation = findings.some((f) => f.code === CODES.BUDGET_LOWBALL || f.code === CODES.BUDGET_OVERPRICED)
    ? "decline"
    : blocking.length
      ? "negotiate"
      : "accept";
  return {
    recommendation,
    reasonCodes: blocking.map((f) => f.code),
    summary: RECOMMENDATIONS[recommendation]
  };
}
