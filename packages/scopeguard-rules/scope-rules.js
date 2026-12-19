/**
 * Deterministic scope estimation & pricing engine (zero LLM calls).
 * Pure ES module: works in browsers and Node.js 22+ with zero dependencies.
 */

import { findAllTerms, findMatch } from "./text-match.js";

export function analyzeScope(briefText, options = {}, rulePack) {
  if (!rulePack) throw new Error("rulePack is required");
  const text = String(briefText || "").trim();
  const level = ["junior", "mid", "senior"].includes(options.level) ? options.level : "mid";
  const budgetUsd = Number.isFinite(Number(options.budgetUsd)) && Number(options.budgetUsd) > 0
    ? Number(options.budgetUsd)
    : null;
  const usdToInr = rulePack.currency?.usdToInr ?? 92.4;

  const detectedModules = [];
  for (const mod of rulePack.featureModules || []) {
    const matchedKeywords = findAllTerms(text, mod.keywords);
    if (matchedKeywords.length > 0) {
      detectedModules.push({
        id: mod.id,
        label: mod.label,
        hoursMin: mod.hoursMin,
        hoursMax: mod.hoursMax,
        matchedKeywords,
        evidence: findMatch(text, matchedKeywords)?.snippet ?? ""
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

  // Buffer multiplier for high risk/ambiguity
  const riskScore = Math.min(100, riskSignals.reduce((acc, s) => acc + s.weight, 0));
  const bufferMultiplier = riskScore >= 40 ? 1.25 : riskScore >= 20 ? 1.15 : 1.0;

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
  if (budgetUsd !== null && feeUsdMin > 0) {
    if (budgetUsd < feeUsdMin * 0.75) {
      budgetAssessment = `Under-scoped / lowball alert: $${budgetUsd.toLocaleString("en-US")} is significantly below the $${feeUsdMin.toLocaleString("en-US")}–$${feeUsdMax.toLocaleString("en-US")} deterministic estimate.`;
    } else if (budgetUsd < feeUsdMin) {
      budgetAssessment = `Tight budget: $${budgetUsd.toLocaleString("en-US")} sits below the $${feeUsdMin.toLocaleString("en-US")} floor. Trim features or negotiate a phased v1.`;
    } else if (budgetUsd <= feeUsdMax) {
      budgetAssessment = `Fair range: $${budgetUsd.toLocaleString("en-US")} aligns with the $${feeUsdMin.toLocaleString("en-US")}–$${feeUsdMax.toLocaleString("en-US")} estimate.`;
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
    recommendedMilestones: [
      { name: "Milestone 1: Kickoff & Architecture", sharePct: 40, amountUsd: Math.round(milestoneBasisUsd * 0.4) },
      { name: "Milestone 2: Working Staging Demo", sharePct: 30, amountUsd: Math.round(milestoneBasisUsd * 0.3) },
      { name: "Milestone 3: QA, Final Delivery & IP Transfer", sharePct: 30, amountUsd: Math.round(milestoneBasisUsd * 0.3) }
    ]
  };
}
