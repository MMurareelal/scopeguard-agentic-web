/**
 * ScopeGuard's scope check as a service: the estimate and clause scan run on text the
 * caller gives, not on this page's fields. Registered on the page (site-actions.js) and
 * shared with other agent sites (bridge/bridge-actions.js), so a marketplace or agency
 * site's assistant can check a brief or a contract with ScopeGuard's rules.
 * Changes nothing, stores nothing, and keeps no copy of the text it is given.
 */
import { analyzeScope } from "./rules/scope-rules.js";
import { scanContractClauses } from "./rules/clause-rules.js";
import { buildCounterProposal } from "./rules/counter-proposal.js";
import { MAX_SOW_CHARS, verifySow } from "./rules/sow-integrity.js";

export const RULE_PACK_URL = new URL("./rules/default-web-dev.json", import.meta.url).href;
export const PAGE_URL = new URL("./", import.meta.url).href;

/** The longest brief and contract text accepted, to keep partner calls small. */
export const MAX_BRIEF_CHARS = 8000;
export const MAX_CONTRACT_CHARS = 20000;
export const MAX_TITLE_CHARS = 120;

const LEVELS = ["junior", "mid", "senior"];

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
 * Check a text argument.
 *
 * :param value: The argument.
 * :param label: Its name in the reason.
 * :param max: The longest length allowed.
 * :return: {text} or {reason}.
 */
function checkText(value, label, max) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) {
    return { reason: `Give the ${label} to check.` };
  }
  if (text.length > max) {
    return { reason: `The ${label} is ${text.length} characters; at most ${max} are accepted.` };
  }
  return { text };
}

/**
 * Estimate hours, a fair fee and milestones for a project brief. Pure, so tests can call it.
 *
 * :param pack: The rule pack object.
 * :param args: brief (required), level (junior, mid or senior; default mid) and budgetUsd.
 * :return: The estimate, or {ok: false, reason} when the input is refused or the brief
 *   can't be priced (not web work, or not in English).
 */
export function estimateScope(pack, args = {}) {
  const brief = checkText(args.brief, "project brief", MAX_BRIEF_CHARS);
  if (brief.reason) {
    return { ok: false, reason: brief.reason };
  }
  if (args.level !== undefined && !LEVELS.includes(args.level)) {
    return { ok: false, reason: `level must be one of ${LEVELS.join(", ")}.` };
  }
  const scope = analyzeScope(brief.text, { level: args.level || "mid", budgetUsd: args.budgetUsd, usdToInr: args.usdToInr }, pack);
  if (!scope.briefFit.priced) {
    // No made-up web estimate for work ScopeGuard doesn't price.
    return { ok: false, reason: scope.briefFit.reason, briefFit: scope.briefFit, source: PAGE_URL };
  }
  return {
    ok: true,
    rulePackId: scope.rulePackId,
    briefFit: scope.briefFit,
    experienceLevel: scope.experienceLevel,
    detectedModules: scope.detectedModules.map((m) => ({
      label: m.label,
      hoursMin: m.hoursMin,
      hoursMax: m.hoursMax,
      evidence: m.evidence || "",
    })),
    riskSignals: scope.riskSignals.map((s) => ({
      label: s.label,
      weight: s.weight,
      evidence: s.evidence,
      advice: s.advice,
    })),
    riskScore: scope.riskScore,
    riskLevel: scope.riskLevel,
    bufferMultiplier: scope.bufferMultiplier,
    estimatedHours: scope.estimatedHours,
    hourlyRateUsd: scope.hourlyRateUsd,
    fairFeeUsd: scope.fairFeeUsd,
    fairFeeInr: scope.fairFeeInr,
    usdToInr: scope.usdToInr,
    exchangeRate: scope.exchangeRate,
    budgetUsd: scope.budgetUsd,
    budgetAssessment: scope.budgetAssessment,
    milestoneBasis: scope.milestoneBasis,
    recommendedMilestones: scope.recommendedMilestones,
    source: PAGE_URL,
  };
}

/**
 * Scan contract text for risky clauses and missing protections. Pure, so tests can call it.
 *
 * :param pack: The rule pack object.
 * :param args: contractText (required).
 * :return: The scan, or {ok: false, reason} when the input is refused.
 */
export function scanContract(pack, args = {}) {
  const contract = checkText(args.contractText, "contract text", MAX_CONTRACT_CHARS);
  if (contract.reason) {
    return { ok: false, reason: contract.reason };
  }
  return {
    ok: true,
    disclaimer: "Educational templates, not legal advice.",
    ...scanContractClauses(contract.text, pack),
    source: PAGE_URL,
  };
}

/**
 * Draft a counter-proposal for a brief, an offered budget and optional contract text.
 * Pure, so tests can call it.
 *
 * :param pack: The rule pack object.
 * :param args: brief (required), level, budgetUsd, contractText and title.
 * :return: The counter-proposal, or {ok: false, reason} when the input is refused.
 */
export function draftCounterProposal(pack, args = {}) {
  const brief = checkText(args.brief, "project brief", MAX_BRIEF_CHARS);
  if (brief.reason) {
    return { ok: false, reason: brief.reason };
  }
  if (args.level !== undefined && !LEVELS.includes(args.level)) {
    return { ok: false, reason: `level must be one of ${LEVELS.join(", ")}.` };
  }
  let clauses = null;
  if (args.contractText !== undefined && String(args.contractText).trim()) {
    const contract = checkText(args.contractText, "contract text", MAX_CONTRACT_CHARS);
    if (contract.reason) {
      return { ok: false, reason: contract.reason };
    }
    clauses = scanContractClauses(contract.text, pack);
  }
  const title = typeof args.title === "string" ? args.title.trim().slice(0, MAX_TITLE_CHARS) : "";
  const scope = analyzeScope(brief.text, { level: args.level || "mid", budgetUsd: args.budgetUsd, usdToInr: args.usdToInr }, pack);
  return { ...buildCounterProposal({ scope, clauses, title }), source: PAGE_URL };
}

/**
 * The read actions both the page and the bridge register. The bridge adds its own
 * availability and callerOrigins.
 *
 * :param fromPage: On Scope Desk's own page only, a function that drafts from the page's
 *   fields and shows the result there. Called when draft_counter_proposal gets no brief.
 * :return: The action definitions.
 */
export function serviceActions({ fromPage } = {}) {
  return [
    {
      name: "estimate_scope",
      description:
        "Estimates a freelance web/full-stack project from the brief you give (not this page's fields): detected feature modules, scope-creep risk signals, hours, a likely fee with its USD/INR range, a verdict on the offered budget, and 40/30/30 milestones. Deterministic, changes nothing and keeps no copy. Leave out names, emails and other personal details.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          brief: { type: "string", description: "What the client wants built, in plain words.", maxLength: MAX_BRIEF_CHARS },
          level: { type: "string", enum: LEVELS, description: "The freelancer's experience tier. Default mid." },
          budgetUsd: { type: "number", minimum: 0, description: "The client's offered budget in USD, if known." },
          usdToInr: { type: "number", minimum: 1, maximum: 1000, description: "The USD to INR rate to use for INR figures. Default: the rule pack's." },
        },
        required: ["brief"],
      },
      execute: async (args) => estimateScope(await loadRulePack(), args || {}),
    },
    {
      name: "scan_contract",
      description:
        "Scans the contract or SOW text you give (not this page's field) for risky clauses and missing protections, with the matching text, a plain-English explanation and a redline for each, and a 0-100 clause risk score. Deterministic, changes nothing and keeps no copy. Leave out names, emails and other personal details.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          contractText: { type: "string", description: "The contract or SOW clauses to scan.", maxLength: MAX_CONTRACT_CHARS },
        },
        required: ["contractText"],
      },
      execute: async (args) => scanContract(await loadRulePack(), args || {}),
    },
    {
      name: "draft_counter_proposal",
      description:
        "Drafts a ready-to-send reply to the client: a phased v1 offer that fits their budget, a revised quote with 40/30/30 milestones, scope clarifications, and contract redlines as a diff, plus the protections to add. Deterministic, changes nothing and keeps no copy. On ScopeGuard Scope Desk's own page, leave out brief to draft from the page's fields and show it there. From another site, give the brief. Leave out names, emails and other personal details.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          brief: { type: "string", description: "What the client wants built. Leave out on Scope Desk's page to use its fields.", maxLength: MAX_BRIEF_CHARS },
          level: { type: "string", enum: LEVELS, description: "The freelancer's experience tier. Default mid." },
          budgetUsd: { type: "number", minimum: 0, description: "The client's offered budget in USD, if known." },
          usdToInr: { type: "number", minimum: 1, maximum: 1000, description: "The USD to INR rate to use for INR figures. Default: the rule pack's." },
          contractText: { type: "string", description: "The contract or SOW clauses to redline, if any.", maxLength: MAX_CONTRACT_CHARS },
          title: { type: "string", description: "A short project title for the message.", maxLength: MAX_TITLE_CHARS },
        },
      },
      execute: async (args) => {
        const given = args || {};
        if (!given.brief && fromPage) {
          return fromPage();
        }
        return draftCounterProposal(await loadRulePack(), given);
      },
    },
    {
      name: "verify_sow",
      description:
        "Checks a sealed ScopeGuard Statement of Work: recomputes the SHA-256 of the text above its Integrity Receipt and compares it with the receipt and, if given, the short code the visitor kept. Reports intact, edited, code_mismatch or no_receipt. Changes nothing and keeps no copy. A checksum, not a digital signature.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          sowText: { type: "string", description: "The whole SOW file, including its Integrity Receipt.", maxLength: MAX_SOW_CHARS },
          expectedCode: { type: "string", description: "The short code or full hash the visitor kept apart from the file, if any.", maxLength: 64 },
        },
        required: ["sowText"],
      },
      execute: async (args) => verifySow(args?.sowText, args?.expectedCode),
    },
  ];
}
