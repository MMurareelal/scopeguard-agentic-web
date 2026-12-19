/**
 * Deterministic counter-proposal generator (zero LLM calls).
 * Turns a scope estimate and a clause scan into a ready-to-send reply to the client:
 * a phased v1 offer that fits their budget, the clause redlines as a diff, the
 * protections to add, and a revised budget.
 * Pure ES module: works in browsers and Node.js 22+ with zero dependencies.
 */

import { MILESTONE_SPLIT } from "./scope-rules.js";

/**
 * The order modules join Phase 1 when the budget is short: what a working v1 needs first.
 * Deployment, testing and handoff is part of every phase, so it is not listed.
 */
export const PHASE_PRIORITY = Object.freeze([
  "general_mvp",
  "mobile_app",
  "migration",
  "landing_ui",
  "auth",
  "database_crud",
  "payments",
  "ecommerce",
  "file_uploads",
  "search",
  "admin_dashboard",
  "api_integrations",
  "maps_location",
  "realtime",
  "seo",
  "i18n",
  "ai_features"
]);

const EVERY_PHASE = "deployment_qa";

/** Revised budgets are rounded up to this many dollars, so they read as a quote. */
export const QUOTE_STEP_USD = 50;

const roundUpToStep = (usd) => Math.ceil(usd / QUOTE_STEP_USD) * QUOTE_STEP_USD;
const usd = (n) => `$${Number(n).toLocaleString("en-US")}`;

/**
 * Hours and fee for a set of modules, computed the way analyzeScope computes the whole scope.
 *
 * :param modules: Detected modules, each with hoursMin and hoursMax.
 * :param scope: The analyzeScope result, for its buffer, rate and exchange rate.
 * :return: The phase's hours, likely fee in USD and INR, and the module labels.
 */
function pricePhase(modules, scope) {
  const min = Math.round(modules.reduce((acc, m) => acc + m.hoursMin, 0) * scope.bufferMultiplier);
  const max = Math.round(modules.reduce((acc, m) => acc + m.hoursMax, 0) * scope.bufferMultiplier);
  const likely = Math.round((min + max) / 2);
  const feeUsd = Math.round(likely * scope.hourlyRateUsd.mid);
  return {
    modules: modules.map((m) => m.label),
    hours: { min, max, likely },
    feeUsd,
    feeInr: Math.round(feeUsd * scope.usdToInr)
  };
}

/**
 * Split a 40/30/30 schedule over an amount.
 *
 * :param amountUsd: The amount to split.
 * :return: The milestones with their amounts.
 */
function milestones(amountUsd) {
  const list = MILESTONE_SPLIT.map((m) => ({
    name: m.name,
    sharePct: m.sharePct,
    amountUsd: Math.round(amountUsd * (m.sharePct / 100))
  }));
  // Rounding each share can leave the total a dollar off the quote; the last milestone
  // takes the difference, so the schedule always adds up to what the client is asked to pay.
  const rounded = list.reduce((acc, m) => acc + m.amountUsd, 0);
  list[list.length - 1].amountUsd += Math.round(amountUsd) - rounded;
  return list;
}

/**
 * Choose what goes into Phase 1 when the budget is below the fair-fee floor: add modules in
 * PHASE_PRIORITY order while the phase still fits the budget. Phase 1 always holds at least
 * one feature module, even when that alone costs more than the budget.
 *
 * :param scope: The analyzeScope result.
 * :param budgetUsd: The client's offered budget.
 * :return: {phase1, phase2} module lists.
 */
function splitPhases(scope, budgetUsd) {
  const always = scope.detectedModules.filter((m) => m.id === EVERY_PHASE);
  const rank = (m) => {
    const i = PHASE_PRIORITY.indexOf(m.id);
    return i === -1 ? PHASE_PRIORITY.length : i;
  };
  const features = scope.detectedModules.filter((m) => m.id !== EVERY_PHASE).sort((a, b) => rank(a) - rank(b));
  const phase1 = [];
  const phase2 = [];
  for (const mod of features) {
    const candidate = [...phase1, mod];
    // Compare the quote the client will see (rounded up to QUOTE_STEP_USD), not the raw fee,
    // so a phase that "fits" never comes back quoted above the budget.
    if (phase1.length === 0 || roundUpToStep(pricePhase([...always, ...candidate], scope).feeUsd) <= budgetUsd) {
      phase1.push(mod);
    } else {
      phase2.push(mod);
    }
  }
  return { phase1: [...phase1, ...always], phase2: phase2.length ? [...phase2, ...always] : [] };
}

/** Higher wins when one sentence trips rules of different severities. */
const SEVERITY_RANK = Object.freeze({ low: 1, medium: 2, high: 3 });

/**
 * Build the clause diff: each risky sentence replaced by its redline, then each missing
 * protection added.
 *
 * :param clauses: The scanContractClauses result.
 * :return: {changes, additions, diff} where diff is unified-diff style text.
 */
function clauseDiff(clauses) {
  // One sentence can trip several rules. It is replaced once, by all of their redlines, so
  // the client never gets two different replacements for the same sentence.
  const bySentence = new Map();
  for (const f of clauses.findings) {
    const original = f.sentence || f.evidence;
    const change = bySentence.get(original);
    if (change) {
      change.ids.push(f.id);
      change.title = `${change.title}; ${f.title}`;
      if ((SEVERITY_RANK[f.severity] ?? 0) > (SEVERITY_RANK[change.severity] ?? 0)) change.severity = f.severity;
      change.replacement = `${change.replacement} ${f.redline}`;
    } else {
      bySentence.set(original, { id: f.id, ids: [f.id], title: f.title, severity: f.severity, original, replacement: f.redline });
    }
  }
  const changes = [...bySentence.values()];
  const additions = (clauses.missingProtectionClauses || []).map((p) => ({ id: p.id, clause: p.clause }));
  const lines = [];
  for (const c of changes) {
    lines.push(`# ${c.title} (${c.severity})`, `- ${c.original}`, `+ ${c.replacement}`, "");
  }
  if (additions.length) {
    lines.push("# Protections to add");
    for (const a of additions) {
      lines.push(`+ ${a.clause}`);
    }
  }
  return { changes, additions, diff: lines.join("\n").trim() };
}

/**
 * Write the reply to the client in Markdown. It names nobody, so it can be shared and
 * pasted as is; the freelancer adds names when they send it.
 */
function writeMessage(p) {
  const title = p.title || "your project";
  const lines = [`**Subject:** Proposal for ${title}`, "", "Hi,", ""];
  lines.push(`Thank you for sending the brief for ${title}. I've sized it against a standard breakdown of the work, and here is what I can offer.`, "");

  if (p.decision === "phased") {
    const [v1, v2] = p.phases;
    lines.push(
      `The full scope as described comes to about ${p.fullScope.hours.min}–${p.fullScope.hours.max} hours, or ${usd(p.fullScope.feeUsd.likely)} (fair range ${usd(p.fullScope.feeUsd.min)}–${usd(p.fullScope.feeUsd.max)}). That is more than the ${usd(p.offeredBudgetUsd)} budget, so I suggest we build it in two phases:`,
      ""
    );
    lines.push("| Phase | Includes | Hours | Fee |", "|---|---|---|---|");
    lines.push(`| ${v1.name} | ${v1.modules.join(", ")} | ${v1.hours.min}–${v1.hours.max} | ${usd(v1.quoteUsd)} |`);
    if (v2) {
      lines.push(`| ${v2.name} | ${v2.modules.join(", ")} | ${v2.hours.min}–${v2.hours.max} | ${usd(v2.quoteUsd)} |`);
    }
    lines.push("");
    if (p.phase1OverBudget) {
      lines.push(`Even the smallest working first phase comes to ${usd(v1.quoteUsd)}, above the ${usd(p.offeredBudgetUsd)} budget. If the budget is fixed, we could cut Phase 1 further together.`, "");
    } else {
      lines.push(`Phase 1 fits your budget and is delivered as a finished, tested release. Phase 2 can follow once Phase 1 is live, on the same terms.`, "");
    }
  } else if (p.decision === "full_scope") {
    const above = p.offeredBudgetUsd > p.fullScope.feeUsd.max;
    lines.push(
      above
        ? `The full scope comes to about ${p.fullScope.hours.min}–${p.fullScope.hours.max} hours (fair range ${usd(p.fullScope.feeUsd.min)}–${usd(p.fullScope.feeUsd.max)}). Your ${usd(p.offeredBudgetUsd)} budget is above that range, which leaves room for extra polish, QA or a 30-day warranty, so I'm happy to quote ${usd(p.phases[0].quoteUsd)} with those included.`
        : `The full scope comes to about ${p.fullScope.hours.min}–${p.fullScope.hours.max} hours. Your ${usd(p.offeredBudgetUsd)} budget is within the fair range of ${usd(p.fullScope.feeUsd.min)}–${usd(p.fullScope.feeUsd.max)}, so I'm happy to quote ${usd(p.phases[0].quoteUsd)} for the whole project.`,
      ""
    );
  } else if (p.decision === "no_cheaper_phase") {
    lines.push(
      `The full scope comes to about ${p.fullScope.hours.min}–${p.fullScope.hours.max} hours (fair range ${usd(p.fullScope.feeUsd.min)}–${usd(p.fullScope.feeUsd.max)}). That is more than the ${usd(p.offeredBudgetUsd)} budget, and it can't be split into a smaller working phase, so I'd quote ${usd(p.phases[0].quoteUsd)}. If the budget is fixed, we could cut features together.`,
      ""
    );
  } else {
    lines.push(
      `The full scope comes to about ${p.fullScope.hours.min}–${p.fullScope.hours.max} hours, and I'd quote ${usd(p.phases[0].quoteUsd)} (fair range ${usd(p.fullScope.feeUsd.min)}–${usd(p.fullScope.feeUsd.max)}).`,
      ""
    );
  }

  const first = p.phases[0];
  lines.push(`**Payment schedule${p.phases.length > 1 ? " for Phase 1" : ""}:**`);
  for (const m of first.milestones) {
    lines.push(`- ${m.name.replace(/^Milestone \d+: /, "")} — ${m.sharePct}% (${usd(m.amountUsd)})`);
  }
  lines.push("");

  if (p.clarifications.length) {
    lines.push("**To keep the scope firm, could we pin down:**");
    for (const c of p.clarifications) {
      lines.push(`- ${c}`);
    }
    lines.push("");
  }

  if (p.clauseChanges.length || p.addedClauses.length) {
    lines.push("**Contract changes I'd ask for:**");
    for (const c of p.clauseChanges) {
      lines.push(`- ${c.title}: replace “${c.original}” with “${c.replacement}”`);
    }
    for (const a of p.addedClauses) {
      lines.push(`- Add: “${a.clause}”`);
    }
    lines.push("");
  }

  lines.push("Happy to walk through any of this on a call. If it works for you, I'll send a Statement of Work to sign.", "", "Best regards");
  return lines.join("\n");
}

/**
 * Build a counter-proposal from a scope estimate and a clause scan.
 *
 * :param input: {scope, clauses, title} where scope is the analyzeScope result and clauses
 *   the scanContractClauses result (or null when there is no contract text).
 * :return: The decision, phases with quotes and milestones, revised budget, clarifications,
 *   clause changes and additions, a redline diff and the Markdown message; or
 *   {ok: false, reason, briefFit} when the brief can't be priced.
 */
export function buildCounterProposal({ scope, clauses, title } = {}) {
  if (!scope) throw new Error("scope is required");
  // A brief ScopeGuard can't price (not web work, or not in English) gets no offer: a quote
  // built on a made-up web estimate would mislead the client.
  if (scope.briefFit && scope.briefFit.priced === false) {
    return {
      ok: false,
      reason: scope.briefFit.reason,
      briefFit: scope.briefFit,
      title: title || "",
      rulePackId: scope.rulePackId
    };
  }
  const scan = clauses || { findings: [], missingProtectionClauses: [] };
  const budgetUsd = scope.budgetUsd;
  const fullScope = { hours: scope.estimatedHours, feeUsd: scope.fairFeeUsd, feeInr: scope.fairFeeInr };

  let decision;
  let phaseModules;
  if (budgetUsd === null) {
    decision = "no_budget";
    phaseModules = [scope.detectedModules];
  } else if (budgetUsd >= scope.fairFeeUsd.min) {
    decision = "full_scope";
    phaseModules = [scope.detectedModules];
  } else {
    const { phase1, phase2 } = splitPhases(scope, budgetUsd);
    decision = phase2.length ? "phased" : "full_scope_over_budget";
    phaseModules = phase2.length ? [phase1, phase2] : [phase1];
  }

  const phases = phaseModules.map((mods, i) => {
    const priced = pricePhase(mods, scope);
    let quoteUsd = roundUpToStep(priced.feeUsd);
    // A fair budget is accepted as is; the single-phase full scope otherwise uses the likely fee.
    if (decision === "full_scope") {
      quoteUsd = budgetUsd;
    } else if (phaseModules.length === 1) {
      quoteUsd = roundUpToStep(scope.fairFeeUsd.likely);
    }
    return {
      name: phaseModules.length > 1 ? (i === 0 ? "Phase 1 (v1 launch)" : "Phase 2") : "Full scope",
      ...priced,
      quoteUsd,
      milestones: milestones(quoteUsd)
    };
  });

  const phase1OverBudget = decision === "phased" && phases[0].quoteUsd > budgetUsd;
  const { changes, additions, diff } = clauseDiff(scan);
  const proposal = {
    ok: true,
    title: title || "",
    rulePackId: scope.rulePackId,
    decision: decision === "full_scope_over_budget" ? "no_cheaper_phase" : decision,
    offeredBudgetUsd: budgetUsd,
    revisedBudgetUsd: phases[0].quoteUsd,
    totalAllPhasesUsd: phases.reduce((acc, ph) => acc + ph.quoteUsd, 0),
    phase1OverBudget,
    fullScope,
    phases,
    clarifications: scope.riskSignals.map((s) => s.advice),
    clauseChanges: changes,
    addedClauses: additions,
    redlineDiff: diff,
    disclaimer: "Educational templates, not legal advice."
  };
  proposal.message = writeMessage(proposal);
  return proposal;
}
