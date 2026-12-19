/**
 * Deterministic scope estimation & pricing engine (zero LLM calls).
 * Pure ES module: works in browsers and Node.js 22+ with zero dependencies.
 */

import { findAllTerms, findMatch } from "./text-match.js";

/**
 * Effort buffer by scope-risk score: the first rule whose minRiskScore the score reaches
 * applies. Exported so the Rate Desk publishes the same numbers the estimate uses.
 */
export const BUFFER_RULES = Object.freeze([
  Object.freeze({ level: "high", minRiskScore: 40, multiplier: 1.25 }),
  Object.freeze({ level: "medium", minRiskScore: 20, multiplier: 1.15 }),
  Object.freeze({ level: "low", minRiskScore: 0, multiplier: 1.0 })
]);

/** The recommended payment schedule, as shares of the milestone basis. */
export const MILESTONE_SPLIT = Object.freeze([
  Object.freeze({ name: "Milestone 1: Kickoff & Architecture", sharePct: 40 }),
  Object.freeze({ name: "Milestone 2: Working Staging Demo", sharePct: 30 }),
  Object.freeze({ name: "Milestone 3: QA, Final Delivery & IP Transfer", sharePct: 30 })
]);

/** A visitor-entered USD to INR rate outside this range is ignored as a typo. */
export const USD_TO_INR_LIMITS = Object.freeze({ min: 1, max: 1000 });

/**
 * Pick the USD to INR rate: the visitor's when it is a sensible number, else the rule
 * pack's default, with where it came from and how current it is.
 *
 * :param visitorRate: The rate the visitor entered, if any.
 * :param rulePack: The rule pack.
 * :return: {usdToInr, source: "visitor" | "rule_pack", asOf, basis}.
 */
export function resolveExchangeRate(visitorRate, rulePack) {
  const n = Number(visitorRate);
  if (visitorRate !== undefined && visitorRate !== null && visitorRate !== "" && Number.isFinite(n)
      && n >= USD_TO_INR_LIMITS.min && n <= USD_TO_INR_LIMITS.max) {
    return { usdToInr: n, source: "visitor", asOf: null, basis: "Entered by the visitor." };
  }
  const prov = rulePack.provenance?.currency || {};
  return {
    usdToInr: rulePack.currency?.usdToInr ?? 94.6,
    source: "rule_pack",
    asOf: prov.asOf || null,
    basis: prov.basis || "Rule pack default; source not recorded."
  };
}

/**
 * Split an amount by MILESTONE_SPLIT in whole dollars. The last milestone takes what
 * rounding leaves, so the milestones always add up to the amount.
 *
 * :param amountUsd: The milestone basis.
 * :return: [{name, sharePct, amountUsd}].
 */
export function splitMilestones(amountUsd) {
  const total = Math.round(amountUsd);
  let assigned = 0;
  return MILESTONE_SPLIT.map((m, i) => {
    const amount = i === MILESTONE_SPLIT.length - 1 ? total - assigned : Math.round(amountUsd * (m.sharePct / 100));
    assigned += amount;
    return { name: m.name, sharePct: m.sharePct, amountUsd: amount };
  });
}

/**
 * Combine the brief's risk with the contract's into the page's one risk score. With no
 * contract to scan, the brief's risk stands alone: averaging it with an empty contract's
 * 0 would halve it.
 *
 * :param scopeRiskScore: The brief's risk score, 0-100.
 * :param clauseRiskScore: The contract's clause risk score, 0-100.
 * :param hasContract: Whether any contract text was given.
 * :return: {score, level}.
 */
export function combineRisk(scopeRiskScore, clauseRiskScore, hasContract) {
  const score = hasContract
    ? Math.min(100, Math.round(scopeRiskScore * 0.5 + clauseRiskScore * 0.5))
    : Math.min(100, scopeRiskScore);
  return { score, level: score >= 50 ? "HIGH" : score >= 25 ? "MEDIUM" : "LOW" };
}

export function analyzeScope(briefText, options = {}, rulePack) {
  if (!rulePack) throw new Error("rulePack is required");
  const text = String(briefText || "").trim();
  const level = ["junior", "mid", "senior"].includes(options.level) ? options.level : "mid";
  // An offered budget of $0 is an offer (of free work), not a missing budget.
  const rawBudget = options.budgetUsd;
  const budgetUsd = rawBudget !== undefined && rawBudget !== null && rawBudget !== ""
    && Number.isFinite(Number(rawBudget)) && Number(rawBudget) >= 0
    ? Number(rawBudget)
    : null;
  const exchangeRate = resolveExchangeRate(options.usdToInr, rulePack);
  const usdToInr = exchangeRate.usdToInr;

  const detectedModules = [];
  for (const mod of rulePack.featureModules || []) {
    // keywords match as whole words (with plurals); patterns are regex source for terms a
    // plain keyword can't pin down, such as "search" but not "search engine". A pattern is
    // reported by the words it matched, and the evidence is the module's first match.
    const keywordHits = findAllTerms(text, mod.keywords).map((term) => findMatch(text, [term]));
    const patternHits = (mod.patterns || []).map((p) => findMatch(text, [p], { isRegex: true })).filter(Boolean);
    const hits = [...keywordHits, ...patternHits];
    const matchedKeywords = [...new Set(hits.map((hit) => hit.text.toLowerCase()))];
    if (hits.length > 0) {
      const first = hits.reduce((a, b) => (b.index < a.index ? b : a));
      detectedModules.push({
        id: mod.id,
        label: mod.label,
        hoursMin: mod.hoursMin,
        hoursMax: mod.hoursMax,
        matchedKeywords,
        evidence: first.snippet
      });
    }
  }

  // Always include baseline discovery + QA if the brief is non-empty and nothing matched
  if (text.length > 0 && detectedModules.length === 0) {
    detectedModules.push({
      id: "general_mvp",
      label: "General Web MVP (unscoped brief — needs breakdown)",
      hoursMin: 20,
      hoursMax: 45,
      matchedKeywords: ["baseline"]
    });
  }

  const baseHoursMin = detectedModules.reduce((acc, m) => acc + m.hoursMin, 0);
  const baseHoursMax = detectedModules.reduce((acc, m) => acc + m.hoursMax, 0);

  const riskSignals = [];
  for (const sig of rulePack.scopeRiskSignals || []) {
    const hit = findMatch(text, sig.patterns, { isRegex: true });
    if (hit) {
      riskSignals.push({
        id: sig.id,
        label: sig.label,
        weight: sig.weight,
        matchedPhrase: hit.term,
        evidence: hit.snippet,
        advice: sig.advice
      });
    }
  }

  // A brief that names no concrete feature can't be priced: flag it as a scope risk
  // instead of quietly falling back to a generic MVP estimate.
  const unscoped = text.length > 0 && detectedModules.length === 1 && detectedModules[0].id === "general_mvp";
  if (unscoped) {
    const completeness = rulePack.briefCompleteness || {};
    riskSignals.unshift({
      id: "unscoped_brief",
      label: completeness.label || "Brief names no concrete features",
      weight: completeness.unscopedWeight ?? 40,
      matchedPhrase: "",
      evidence: text.length > 120 ? `${text.slice(0, 120)}…` : text,
      advice: completeness.advice || "Ask the client for a numbered list of screens, user roles and integrations before quoting."
    });
  }

  // Buffer multiplier for high risk/ambiguity
  const riskScore = Math.min(100, riskSignals.reduce((acc, s) => acc + s.weight, 0));
  const bufferMultiplier = BUFFER_RULES.find((rule) => riskScore >= rule.minRiskScore).multiplier;

  const hoursMin = Math.round(baseHoursMin * bufferMultiplier);
  const hoursMax = Math.round(baseHoursMax * bufferMultiplier);

  const rateBand = rulePack.hourlyRatesUsd?.[level] || { min: 45, max: 85 };
  // Price both ends of the hours range at the tier's mid rate. Multiplying low hours by the
  // low rate and high hours by the high rate compounded two ranges into a 4-5x spread.
  const rateMid = (rateBand.min + rateBand.max) / 2;
  const hoursLikely = Math.round((hoursMin + hoursMax) / 2);
  const feeUsdMin = Math.round(hoursMin * rateMid);
  const feeUsdMax = Math.round(hoursMax * rateMid);
  const feeUsdLikely = Math.round(hoursLikely * rateMid);

  const feeInrMin = Math.round(feeUsdMin * usdToInr);
  const feeInrMax = Math.round(feeUsdMax * usdToInr);
  const feeInrLikely = Math.round(feeUsdLikely * usdToInr);

  let budgetAssessment = "No target budget entered.";
  if (budgetUsd !== null && feeUsdMin <= 0) {
    budgetAssessment = `Budget of $${budgetUsd.toLocaleString("en-US")} entered, but there is no brief to compare it with yet.`;
  } else if (budgetUsd !== null) {
    if (budgetUsd < feeUsdMin * 0.75) {
      budgetAssessment = `Under-scoped / lowball alert: $${budgetUsd.toLocaleString("en-US")} is significantly below the $${feeUsdMin.toLocaleString("en-US")}–$${feeUsdMax.toLocaleString("en-US")} deterministic estimate.`;
    } else if (budgetUsd < feeUsdMin) {
      budgetAssessment = `Tight budget: $${budgetUsd.toLocaleString("en-US")} sits below the $${feeUsdMin.toLocaleString("en-US")} floor. Trim features or negotiate a phased v1.`;
    } else if (budgetUsd <= feeUsdMax) {
      budgetAssessment = `Fair range: $${budgetUsd.toLocaleString("en-US")} aligns with the $${feeUsdMin.toLocaleString("en-US")}–$${feeUsdMax.toLocaleString("en-US")} estimate.`;
    } else if (budgetUsd > feeUsdMax * 3) {
      budgetAssessment = `Check this figure: $${budgetUsd.toLocaleString("en-US")} is more than three times the $${feeUsdMax.toLocaleString("en-US")} ceiling, which is often a typo or a brief that leaves out most of the work. Confirm the scope before quoting the full amount.`;
    } else {
      budgetAssessment = `Healthy margin: $${budgetUsd.toLocaleString("en-US")} is above the $${feeUsdMax.toLocaleString("en-US")} ceiling — ideal for adding polish, QA, or a 30-day warranty.`;
    }
  }

  // Milestones follow the agreed budget when it is fair or better, else the likely fee,
  // so a lowball budget never gets split into lowball milestones.
  const useBudget = budgetUsd !== null && budgetUsd >= feeUsdMin;
  const milestoneBasisUsd = useBudget ? budgetUsd : feeUsdLikely;
  const milestoneBasis = useBudget ? "budget" : "likely_fee";

  return {
    rulePackId: rulePack.id,
    experienceLevel: level,
    usdToInr,
    exchangeRate,
    detectedModules,
    baseHoursRange: { min: baseHoursMin, max: baseHoursMax },
    bufferMultiplier,
    estimatedHours: { min: hoursMin, max: hoursMax, likely: hoursLikely },
    hourlyRateUsd: { ...rateBand, mid: rateMid },
    fairFeeUsd: { min: feeUsdMin, max: feeUsdMax, likely: feeUsdLikely },
    fairFeeInr: { min: feeInrMin, max: feeInrMax, likely: feeInrLikely },
    riskScore,
    riskLevel: riskScore >= 50 ? "HIGH" : riskScore >= 25 ? "MEDIUM" : "LOW",
    riskSignals,
    budgetUsd,
    budgetAssessment,
    milestoneBasisUsd,
    milestoneBasis,
    recommendedMilestones: splitMilestones(milestoneBasisUsd)
  };
}
