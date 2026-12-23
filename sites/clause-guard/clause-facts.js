/**
 * Clause Guard's clause catalog and contract scan, from the rule pack and the clause engine.
 * Used by the page (index.html), its own assistant (site-actions.js) and other sites'
 * assistants (bridge/bridge-actions.js). Changes nothing, stores nothing, and keeps no
 * copy of any contract text it is given.
 */
import { PROTECTION_CHECKS, scanContractClauses } from "./rules/clause-rules.js";
import { clauseFindings, verdictFor } from "./rules/result-codes.js";

export const RULE_PACK_URL = new URL("./rules/default-web-dev.json", import.meta.url).href;
export const PAGE_URL = new URL("./", import.meta.url).href;

/** The longest contract text the scan accepts, to keep partner calls small. */
export const MAX_CONTRACT_CHARS = 20000;

export const DISCLAIMER = "Educational templates, not legal advice.";

/**
 * Fetch the published rule pack.
 *
 * :return: A promise of the rule pack object.
 * :raises Error: When the rule pack cannot be read.
 */
export async function loadRulePack() {
  const response = await fetch(RULE_PACK_URL);
  if (!response.ok) {
    throw new Error(`The rule pack answered ${response.status}.`);
  }
  return response.json();
}

/**
 * Build the clause catalog from a rule pack. Pure, so tests can call it.
 *
 * :param pack: The rule pack object.
 * :return: Each risky clause with its severity, points, explanation and redline, and the
 *   protections a contract should state.
 */
export function clauseCatalog(pack) {
  return {
    rulePackId: pack.id,
    disclaimer: DISCLAIMER,
    riskyClauses: (pack.clauseRules || []).map((rule) => ({
      id: rule.id,
      title: rule.title,
      severity: rule.severity,
      points: rule.points,
      explanation: rule.explanation,
      redline: rule.redline,
    })),
    expectedProtections: PROTECTION_CHECKS.map((check) => check.message),
    source: { page: PAGE_URL, rulePack: RULE_PACK_URL },
  };
}

/**
 * Scan contract text with the clause engine. Pure, so tests can call it.
 *
 * :param pack: The rule pack object.
 * :param contractText: The contract or SOW text to scan.
 * :return: The scan result, or {ok: false, reason} when the text is missing or too long.
 */
export function scanContract(pack, contractText) {
  const text = typeof contractText === "string" ? contractText.trim() : "";
  if (!text) {
    return { ok: false, reason: "Give the contract or SOW text to scan." };
  }
  if (text.length > MAX_CONTRACT_CHARS) {
    return { ok: false, reason: `The text is ${text.length} characters; the scan takes at most ${MAX_CONTRACT_CHARS}. Send the payment, IP, revision and termination clauses only.` };
  }
  const clauses = scanContractClauses(text, pack);
  // The same reason codes and verdict as Scope Desk's scan_contract.
  const flags = clauseFindings(clauses);
  return { ok: true, disclaimer: DISCLAIMER, ...clauses, verdict: verdictFor(flags), flags };
}

/**
 * The read actions both the page and the bridge register. The bridge adds its own
 * availability and callerOrigins.
 *
 * :param loadPack: How to read the rule pack. Default: fetch the one this site serves.
 * :return: The action definitions.
 */
export function clauseActions({ loadPack = loadRulePack } = {}) {
  return [
    {
      name: "get_clause_catalog",
      description:
        "Reads Clause Guard's catalog of risky freelance contract clauses (severity, risk points, plain-English explanation and suggested redline for each) and the protections a contract should state. Changes nothing. Call it before explaining a clause or suggesting a redline.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => clauseCatalog(await loadPack()),
    },
    {
      name: "scan_contract",
      description:
        "Scans contract or SOW text for risky clauses and missing protections with Clause Guard's deterministic rules, and returns each finding with the matching text, explanation and redline, plus a 0-100 clause risk score, a verdict (accept or negotiate, with reasonCodes) and flags with stable codes such as CLAUSE_PREMATURE_IP_TRANSFER. Changes nothing and keeps no copy of the text. Leave out names, emails, addresses and other personal details.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {
          contractText: {
            type: "string",
            description: "The contract or SOW clauses to scan, without names or personal details.",
            maxLength: MAX_CONTRACT_CHARS,
          },
        },
        required: ["contractText"],
        additionalProperties: false,
      },
      execute: async (args) => scanContract(await loadPack(), args?.contractText),
    },
  ];
}
