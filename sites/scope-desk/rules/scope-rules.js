/**
 * Deterministic scope estimation & pricing engine (zero LLM calls).
 * Pure ES module: works in browsers and Node.js 22+ with zero dependencies.
 */

export function analyzeScope(briefText, options = {}, rulePack) {
  if (!rulePack) throw new Error("rulePack is required");
  const text = String(briefText || "").trim();
  const lower = text.toLowerCase();
  const level = ["junior", "mid", "senior"].includes(options.level) ? options.level : "mid";
  const budgetUsd = Number.isFinite(Number(options.budgetUsd)) && Number(options.budgetUsd) > 0
    ? Number(options.budgetUsd)
    : null;
  const usdToInr = rulePack.currency?.usdToInr ?? 92.4;

  const detectedModules = [];
  for (const mod of rulePack.featureModules || []) {
    const matchedKeywords = mod.keywords.filter((kw) => lower.includes(kw.toLowerCase()));
    if (matchedKeywords.length > 0) {
      detectedModules.push({
        id: mod.id,
        label: mod.label,
        hoursMin: mod.hoursMin,
        hoursMax: mod.hoursMax,
        matchedKeywords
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
    const hit = sig.patterns.find((p) => new RegExp(p, "i").test(text));
    if (hit) {
      riskSignals.push({
        id: sig.id,
        label: sig.label,
        weight: sig.weight,
        matchedPhrase: hit,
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
  const feeUsdMin = Math.round(hoursMin * rateBand.min);
  const feeUsdMax = Math.round(hoursMax * rateBand.max);

  const feeInrMin = Math.round(feeUsdMin * usdToInr);
  const feeInrMax = Math.round(feeUsdMax * usdToInr);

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

  return {
    rulePackId: rulePack.id,
    experienceLevel: level,
    usdToInr,
    detectedModules,
    baseHoursRange: { min: baseHoursMin, max: baseHoursMax },
    bufferMultiplier,
    estimatedHours: { min: hoursMin, max: hoursMax },
    hourlyRateUsd: rateBand,
    fairFeeUsd: { min: feeUsdMin, max: feeUsdMax },
    fairFeeInr: { min: feeInrMin, max: feeInrMax },
    riskScore,
    riskLevel: riskScore >= 50 ? "HIGH" : riskScore >= 25 ? "MEDIUM" : "LOW",
    riskSignals,
    budgetUsd,
    budgetAssessment,
    recommendedMilestones: [
      { name: "Milestone 1: Kickoff & Architecture", sharePct: 40, amountUsd: Math.round(feeUsdMin * 0.4) },
      { name: "Milestone 2: Working Staging Demo", sharePct: 30, amountUsd: Math.round(feeUsdMin * 0.3) },
      { name: "Milestone 3: QA, Final Delivery & IP Transfer", sharePct: 30, amountUsd: Math.round(feeUsdMin * 0.3) }
    ]
  };
}
