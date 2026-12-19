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

/** The most answers one estimate takes. */
export const MAX_ANSWERS = 20;

/** The question for a brief in which no known feature was found. */
export const UNSCOPED_QUESTION = "What should v1 include? Name each feature, such as sign-in, payments or an admin area.";

/**
 * The code of a clarifying question: ASK_ and the rule pack ID in upper case, such as
 * ASK_AUTH for the "auth" module or ASK_VAGUE_SCOPE for the "vague_scope" signal.
 *
 * :param id: The module or signal ID.
 * :return: The code.
 */
export function questionCode(id) {
  return "ASK_" + String(id).toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

/**
 * Read answers into a map of question code to choice ID, keeping the first answer to a
 * question. Anything that isn't {code, choice} with two strings is skipped.
 *
 * :param answers: [{code, choice}], as an agent sends them.
 * :return: Map of code to choice.
 */
function answerMap(answers) {
  const map = new Map();
  for (const a of Array.isArray(answers) ? answers.slice(0, MAX_ANSWERS) : []) {
    if (a && typeof a.code === "string" && typeof a.choice === "string" && !map.has(a.code)) {
      map.set(a.code, a.choice);
    }
  }
  return map;
}

/** The buffer multiplier for a risk score. */
function bufferFor(riskScore) {
  return BUFFER_RULES.find((rule) => riskScore >= rule.minRiskScore).multiplier;
}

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

  // Answers to clarifying questions narrow a module's hours to the chosen option's range.
  const answers = answerMap(options.answers);
  const usedCodes = new Set();
  const answered = [];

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
      const code = questionCode(mod.id);
      const option = mod.clarify?.options?.find((o) => o.id === answers.get(code));
      if (option) {
        usedCodes.add(code);
        answered.push({ code, about: mod.label, question: mod.clarify.question, choice: option.id, label: option.label });
      }
      detectedModules.push({
        id: mod.id,
        label: mod.label,
        hoursMin: option ? option.hoursMin : mod.hoursMin,
        hoursMax: option ? option.hoursMax : mod.hoursMax,
        answer: option ? { choice: option.id, label: option.label } : null,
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
  const bufferMultiplier = bufferFor(riskScore);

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
  // A stable code for the same verdict, so an agent can branch on it instead of the prose.
  let budgetStatus = "none";
  if (budgetUsd !== null && feeUsdMin <= 0) {
    budgetStatus = "no_brief";
    budgetAssessment = `Budget of $${budgetUsd.toLocaleString("en-US")} entered, but there is no brief to compare it with yet.`;
  } else if (budgetUsd !== null) {
    budgetStatus =
      budgetUsd < feeUsdMin * 0.75 ? "lowball"
        : budgetUsd < feeUsdMin ? "tight"
        : budgetUsd <= feeUsdMax ? "fair"
        : budgetUsd > feeUsdMax * 3 ? "check"
        : "above";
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

  const missingInfo = missingInfoFor({ detectedModules, riskSignals, riskScore, bufferMultiplier, baseHoursMin, baseHoursMax, rateMid, rulePack });
  const ignoredAnswers = [...answers]
    .filter(([code]) => !usedCodes.has(code))
    .map(([code, choice]) => ({ code, choice }));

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
    budgetStatus,
    missingInfo,
    answered,
    ignoredAnswers,
    milestoneBasisUsd,
    milestoneBasis,
    recommendedMilestones: splitMilestones(milestoneBasisUsd)
  };
}

/**
 * The questions whose answers would make the estimate tighter, most useful first.
 *
 * A module question ("choose") lists options that split the module's hours; answering it
 * with estimate_scope's answers narrows the fee range by up to narrowsBandByUpToUsd. A
 * brief question ("edit_brief") is answered by rewriting the brief: once its wording is
 * gone, the risk buffer may drop. Its narrowsBandByUpToUsd is what dropping it would take
 * off the range, which is 0 when other signals keep the buffer where it is.
 *
 * :return: [{code, kind, about, question, options, narrowsBandByUpToUsd}].
 */
function missingInfoFor({ detectedModules, riskSignals, riskScore, bufferMultiplier, baseHoursMin, baseHoursMax, rateMid, rulePack }) {
  const usd = (hours) => Math.round(hours * bufferMultiplier * rateMid);
  const questions = [];
  const packModules = new Map((rulePack.featureModules || []).map((m) => [m.id, m]));

  for (const mod of detectedModules) {
    if (mod.id === "general_mvp") {
      questions.push({
        code: questionCode("general_mvp"),
        kind: "edit_brief",
        about: mod.label,
        question: UNSCOPED_QUESTION,
        options: [],
        narrowsBandByUpToUsd: usd(mod.hoursMax - mod.hoursMin)
      });
      continue;
    }
    const clarify = packModules.get(mod.id)?.clarify;
    if (mod.answer || !clarify?.options?.length) continue;
    const narrowest = Math.min(...clarify.options.map((o) => o.hoursMax - o.hoursMin));
    questions.push({
      code: questionCode(mod.id),
      kind: "choose",
      about: mod.label,
      question: clarify.question,
      options: clarify.options.map((o) => ({
        choice: o.id,
        label: o.label,
        hoursMin: o.hoursMin,
        hoursMax: o.hoursMax
      })),
      narrowsBandByUpToUsd: usd(mod.hoursMax - mod.hoursMin - narrowest)
    });
  }

  const packSignals = new Map((rulePack.scopeRiskSignals || []).map((sig) => [sig.id, sig]));
  for (const signal of riskSignals) {
    const question = packSignals.get(signal.id)?.question;
    if (!question) continue;
    const lowerBuffer = bufferFor(Math.min(100, riskScore - signal.weight));
    questions.push({
      code: questionCode(signal.id),
      kind: "edit_brief",
      about: signal.label,
      question,
      options: [],
      narrowsBandByUpToUsd: Math.round((baseHoursMax - baseHoursMin) * (bufferMultiplier - lowerBuffer) * rateMid)
    });
  }

  return questions.sort((a, b) => b.narrowsBandByUpToUsd - a.narrowsBandByUpToUsd || a.code.localeCompare(b.code));
}
