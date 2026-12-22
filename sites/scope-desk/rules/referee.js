/**
 * The neutral referee: judge an offer, or two sides' offers for the same brief, by one
 * public set of rules, so a freelancer's assistant and a client's assistant get the same
 * answer and can settle on it.
 *
 * Neutral means both sides' risks count. The clause rules in the rule pack protect the
 * freelancer; its clientClauseRules protect the client. Price is judged against the fair
 * fee range: under it harms the freelancer, over it harms the client.
 *
 * Pure ES module, zero dependencies, no clock and no randomness.
 */
import { analyzeScope, MILESTONE_SPLIT } from "./scope-rules.js";
import { scanContractClauses } from "./clause-rules.js";
import { QUOTE_STEP_USD } from "./counter-proposal.js";
import { findMatch, sentenceAround } from "./text-match.js";
import { CODES, CODE_PREFIXES, clauseFindings, ruleCode, scopeFindings } from "./result-codes.js";

/** Who a flag harms. */
export const SIDES = Object.freeze(["freelancer", "client"]);

/** A price above the fair ceiling by more than this share is overpriced (critical). */
export const OVERPRICED_SHARE = 0.25;

/** Points taken off the terms score per flag. */
export const TERMS_PENALTY = Object.freeze({ critical: 15, warning: 8, missing_protection: 5 });

/** The price score is 60% of the fairness score, and the terms score 40%. */
export const PRICE_WEIGHT = 0.6;

/** An offer with no critical flag, its price inside the range and a score this high is fair. */
export const FAIR_SCORE = 75;

/** One side is favoured when the other side's harm is larger by more than this. */
const FAVOR_MARGIN = 10;

const CLAUSE_SEVERITY = { high: "critical", medium: "warning", low: "info" };

const roundDown = (usd) => Math.floor(usd / QUOTE_STEP_USD) * QUOTE_STEP_USD;
const roundUp = (usd) => Math.ceil(usd / QUOTE_STEP_USD) * QUOTE_STEP_USD;
const roundNear = (usd) => Math.round(usd / QUOTE_STEP_USD) * QUOTE_STEP_USD;

/**
 * Scan contract text for clauses that are unfair to the client.
 *
 * :param text: The contract text.
 * :param rulePack: The rule pack.
 * :return: [{id, title, severity, evidence, sentence, explanation, redline}].
 */
export function scanClientClauses(text, rulePack) {
  const body = String(text || "").trim();
  if (!body) return [];
  const findings = [];
  for (const rule of rulePack.clientClauseRules || []) {
    const matched = findMatch(body, rule.patterns, { isRegex: true });
    if (matched) {
      findings.push({
        id: rule.id,
        title: rule.title,
        severity: rule.severity,
        evidence: matched.snippet,
        sentence: sentenceAround(body, matched.index),
        explanation: rule.explanation,
        redline: rule.redline
      });
    }
  }
  return findings;
}

/**
 * The price flag for an offer, judged from both sides.
 *
 * :return: {code, severity, source, ruleId, message, evidence, harms}.
 */
function priceFlag(budgetUsd, fee) {
  const range = `the $${fee.min.toLocaleString("en-US")}–$${fee.max.toLocaleString("en-US")} fair range`;
  const usd = `$${budgetUsd.toLocaleString("en-US")}`;
  const flag = (code, severity, harms, message) => ({ code, severity, source: "budget", ruleId: null, message, evidence: "", harms });
  if (budgetUsd < fee.min * 0.75) {
    return flag(CODES.BUDGET_LOWBALL, "critical", "freelancer", `${usd} is far below ${range}.`);
  }
  if (budgetUsd < fee.min) {
    return flag(CODES.BUDGET_BELOW_FLOOR, "warning", "freelancer", `${usd} is below ${range}.`);
  }
  if (budgetUsd > fee.max * (1 + OVERPRICED_SHARE)) {
    return flag(CODES.BUDGET_OVERPRICED, "critical", "client", `${usd} is far above ${range}.`);
  }
  if (budgetUsd > fee.max) {
    return flag(CODES.BUDGET_ABOVE_CEILING, "warning", "client", `${usd} is above ${range}.`);
  }
  return flag(CODES.BUDGET_FAIR, "info", null, `${usd} is inside ${range}.`);
}

/**
 * The price score: 100 inside the fair range, falling in a straight line to 0 at half
 * the minimum below it and at 1.5 times the maximum above it.
 */
function priceScore(budgetUsd, fee) {
  if (budgetUsd < fee.min) return Math.max(0, (100 * (budgetUsd - 0.5 * fee.min)) / (0.5 * fee.min));
  if (budgetUsd > fee.max) return Math.max(0, (100 * (1.5 * fee.max - budgetUsd)) / (0.5 * fee.max));
  return 100;
}

/** Points a flag takes off the terms score. */
function penalty(flag) {
  if (flag.source === "missing_protection") return TERMS_PENALTY.missing_protection;
  return TERMS_PENALTY[flag.severity] || 0;
}

/**
 * Judge one offer for a brief, neutrally.
 *
 * :param rulePack: The rule pack.
 * :param offer: {brief, level, budgetUsd, contractText, usdToInr, answers}. budgetUsd is
 *   the offered price and must be above 0; contractText is the offered terms, if any.
 * :return: {rulePackId, offer, fairFeeUsd, estimatedHours, fairness, flags, counterOffer,
 *   missingInfo}. Each flag has "harms": "freelancer", "client" or null.
 * :raises RangeError: When budgetUsd is not a number above 0: without a price there is
 *   nothing to judge, and a score would look like a verdict.
 */
export function evaluateOffer(rulePack, { brief, level, budgetUsd, contractText = "", usdToInr, answers } = {}) {
  if (!(Number.isFinite(budgetUsd) && budgetUsd > 0)) {
    throw new RangeError("budgetUsd must be a number above 0.");
  }
  const scope = analyzeScope(brief, { level, budgetUsd, usdToInr, answers }, rulePack);
  const fee = scope.fairFeeUsd;
  const terms = String(contractText || "").trim();
  const clauses = terms ? scanContractClauses(terms, rulePack) : null;
  const clientClauses = scanClientClauses(terms, rulePack);

  // The brief's own scope-creep signals (unlimited revisions, pay at the end, ...) put the
  // risk on the freelancer, as do the freelancer clause rules and missing protections.
  // The signals are listed for both sides to see but, below, don't count toward the score.
  const scopeFlags = scopeFindings(scope).filter((f) => f.source !== "budget");
  const freelancerClauseFlags = clauses ? clauseFindings(clauses) : [];
  const clientClauseFlags = clientClauses.map((c) => ({
    code: ruleCode(CODE_PREFIXES.clientClause, c.id),
    severity: CLAUSE_SEVERITY[c.severity] || "warning",
    source: "client_clause",
    ruleId: c.id,
    message: c.redline,
    evidence: c.evidence
  }));
  const flags = [
    priceFlag(budgetUsd, fee),
    ...[...scopeFlags, ...freelancerClauseFlags].map((f) => ({ ...f, harms: "freelancer" })),
    ...clientClauseFlags.map((f) => ({ ...f, harms: "client" }))
  ];

  const price = priceScore(budgetUsd, fee);
  // Only what the offer itself says counts toward its score and lean. The brief's own
  // scope-creep signals stay in flags, but they come with the brief, whoever makes the
  // offer, so they would weigh on both sides' offers alike.
  const termFlags = flags.filter((f) => f.source !== "budget" && f.source !== "scope");
  const termsScore = Math.max(0, 100 - termFlags.reduce((acc, f) => acc + penalty(f), 0));
  const score = Math.round(PRICE_WEIGHT * price + (1 - PRICE_WEIGHT) * termsScore);

  // How much each side gives up: the price shortfall or excess, plus the clause penalties.
  const harm = { freelancer: 0, client: 0 };
  if (budgetUsd < fee.min) harm.freelancer += 100 - price;
  if (budgetUsd > fee.max) harm.client += 100 - price;
  for (const f of termFlags) harm[f.harms] += penalty(f);
  const favors = harm.freelancer > harm.client + FAVOR_MARGIN
    ? "client"
    : harm.client > harm.freelancer + FAVOR_MARGIN
      ? "freelancer"
      : "balanced";

  const critical = flags.some((f) => f.severity === "critical");
  const inRange = budgetUsd >= fee.min && budgetUsd <= fee.max;
  const status = inRange && !critical && score >= FAIR_SCORE ? "fair" : score >= 50 ? "needs_changes" : "unfair";

  return {
    rulePackId: scope.rulePackId,
    offer: { budgetUsd, hasTerms: Boolean(terms) },
    fairFeeUsd: fee,
    estimatedHours: scope.estimatedHours,
    fairness: {
      score,
      priceScore: Math.round(price),
      termsScore,
      status,
      favors,
      harm: { freelancer: Math.round(harm.freelancer), client: Math.round(harm.client) }
    },
    flags,
    counterOffer: counterOfferFor({ budgetUsd, fee, clauses, clientClauses, freelancerClauseFlags, clientClauseFlags }),
    missingInfo: scope.missingInfo
  };
}

/**
 * The smallest change that makes an offer fair: a price moved to the nearest edge of the
 * fair range (unchanged when it's inside), each unfair clause rewritten, and the missing
 * protections added.
 */
function counterOfferFor({ budgetUsd, fee, clauses, clientClauses, freelancerClauseFlags, clientClauseFlags }) {
  const priceUsd = budgetUsd < fee.min ? roundUp(fee.min) : budgetUsd > fee.max ? roundDown(fee.max) : budgetUsd;
  const changes = [
    ...(clauses?.findings || []).map((f, i) => ({ code: freelancerClauseFlags[i].code, harms: "freelancer", find: f.sentence || f.evidence, replaceWith: f.redline })),
    ...clientClauses.map((c, i) => ({ code: clientClauseFlags[i].code, harms: "client", find: c.sentence || c.evidence, replaceWith: c.redline }))
  ];
  const addClauses = (clauses?.missingProtectionClauses || []).map((m) => ({
    code: ruleCode(CODE_PREFIXES.missingProtection, m.id),
    clause: m.clause
  }));
  return {
    priceUsd,
    priceChanged: priceUsd !== budgetUsd,
    milestones: milestonesFor(priceUsd),
    clauseChanges: changes,
    addClauses
  };
}

/** The 40/30/30 milestones for a price, in whole dollars that add up to it. */
function milestonesFor(priceUsd) {
  const amounts = MILESTONE_SPLIT.map((m) => Math.round((priceUsd * m.sharePct) / 100));
  amounts[amounts.length - 1] += priceUsd - amounts.reduce((a, b) => a + b, 0);
  return MILESTONE_SPLIT.map((m, i) => ({ name: m.name, sharePct: m.sharePct, amountUsd: amounts[i] }));
}

/** One side's offer, summarised for a comparison. */
function sideSummary(evaluation) {
  return {
    budgetUsd: evaluation.offer.budgetUsd,
    fairness: evaluation.fairness,
    flags: evaluation.flags,
    counterOffer: evaluation.counterOffer
  };
}

/**
 * Compare the freelancer's and the client's offers for the same brief, and propose one
 * settlement both can see.
 *
 * The settlement price is the midpoint of the two offers, kept inside the fair range and
 * rounded to a quote step. Its terms are every clause change either offer needs, once.
 *
 * :param rulePack: The rule pack.
 * :param args: {brief, level, usdToInr, answers, freelancerOffer, clientOffer}; each offer
 *   is {budgetUsd, contractText}.
 * :return: {rulePackId, fairFeeUsd, freelancer, client, closerToFair, priceGapUsd,
 *   agreement, settlement, missingInfo}. agreement is "agreed" (both fair and within one
 *   quote step), "within_reach" (both prices inside the fair range) or "apart".
 */
export function compareOffers(rulePack, { brief, level, usdToInr, answers, freelancerOffer, clientOffer } = {}) {
  const shared = { brief, level, usdToInr, answers };
  const f = evaluateOffer(rulePack, { ...shared, ...freelancerOffer });
  const c = evaluateOffer(rulePack, { ...shared, ...clientOffer });
  const fee = f.fairFeeUsd;
  const gap = Math.abs(f.offer.budgetUsd - c.offer.budgetUsd);

  const closerToFair = f.fairness.score === c.fairness.score
    ? "tie"
    : f.fairness.score > c.fairness.score ? "freelancer" : "client";

  const inRange = (usd) => usd >= fee.min && usd <= fee.max;
  const bothFair = f.fairness.status === "fair" && c.fairness.status === "fair";
  const agreement = bothFair && gap <= QUOTE_STEP_USD
    ? "agreed"
    : inRange(f.offer.budgetUsd) && inRange(c.offer.budgetUsd) ? "within_reach" : "apart";

  const midpoint = roundNear((f.offer.budgetUsd + c.offer.budgetUsd) / 2);
  const priceUsd = Math.min(roundDown(fee.max), Math.max(roundUp(fee.min), midpoint));

  const seen = new Set();
  const clauseChanges = [...f.counterOffer.clauseChanges, ...c.counterOffer.clauseChanges].filter((x) => !seen.has(x.code) && seen.add(x.code));
  const addClauses = [...f.counterOffer.addClauses, ...c.counterOffer.addClauses].filter((x) => !seen.has(x.code) && seen.add(x.code));

  return {
    rulePackId: f.rulePackId,
    fairFeeUsd: fee,
    freelancer: sideSummary(f),
    client: sideSummary(c),
    closerToFair,
    priceGapUsd: gap,
    agreement,
    settlement: {
      priceUsd,
      milestones: milestonesFor(priceUsd),
      clauseChanges,
      addClauses,
      freelancerMovesUsd: priceUsd - f.offer.budgetUsd,
      clientMovesUsd: priceUsd - c.offer.budgetUsd
    },
    missingInfo: f.missingInfo
  };
}
