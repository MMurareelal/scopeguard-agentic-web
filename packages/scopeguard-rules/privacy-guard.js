/**
 * Deterministic outbound privacy guard for cross-origin Open Agentic Web calls.
 * Ensures only allowlisted, anonymized metadata crosses from the private workspace
 * (scopeguard_desk) to public peer oracles (scopeguard_rates, scopeguard_clauses).
 * Pure ES module: works in browsers and Node.js 22+ with zero dependencies.
 */

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+?\d[\d\s\-()]{7,}\d)/g;

/**
 * Redacts email addresses, phone-like strings, and any explicit secret tokens from text.
 */
export function redactSensitiveText(text, secrets = []) {
  let output = String(text || "");
  for (const secret of secrets) {
    const token = String(secret || "").trim();
    if (token.length >= 3) {
      output = output.replaceAll(token, "[REDACTED]");
    }
  }
  return output
    .replace(EMAIL_RE, "[REDACTED_EMAIL]")
    .replace(PHONE_RE, "[REDACTED_PHONE]");
}

/**
 * Builds a strict allowlisted payload for an outbound peer query.
 * Raw project titles, client briefs, contract text, and offered budgets are NEVER included.
 */
export function buildSanitizedPeerPayload(audit, targetPeer) {
  if (!audit || !audit.scope || !audit.clauses) {
    throw new Error("A completed ScopeGuard audit object is required.");
  }

  if (targetPeer === "scopeguard_rates") {
    return {
      peer: "scopeguard_rates",
      tool: "get_rate_benchmarks",
      level: String(audit.scope.experienceLevel || "mid"),
      currency: "BOTH",
      moduleIds: (audit.scope.detectedModules || []).map((m) => String(m.id)),
      riskLevel: String(audit.scope.riskLevel || "LOW"),
    };
  }

  if (targetPeer === "scopeguard_clauses") {
    const findings = audit.clauses.findings || [];
    const severities = [...new Set(findings.map((f) => String(f.severity || "medium").toLowerCase()))];
    return {
      peer: "scopeguard_clauses",
      tool: "get_clause_catalog",
      clauseIds: findings.map((f) => String(f.id)),
      severities,
    };
  }

  throw new Error(`Unsupported peer target: ${targetPeer}`);
}

/**
 * Checks whether any forbidden canary/secret string leaked into a serialized outbound payload.
 */
export function assertNoCanaryLeak(payload, forbiddenValues = []) {
  const serialized = JSON.stringify(payload || {}).toLowerCase();
  for (const raw of forbiddenValues) {
    const val = String(raw || "").trim().toLowerCase();
    if (val.length >= 4 && serialized.includes(val)) {
      throw new Error(`Privacy guard blocked outbound leak matching "${raw}".`);
    }
  }
  return true;
}
