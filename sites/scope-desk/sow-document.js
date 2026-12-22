/**
 * The Statement of Work that Lock & Export seals. Pure, so tests can build the same SOW
 * the page does.
 *
 * The SOW locks the offer the freelancer sends the client (the counter-proposal), not
 * only the full-scope estimate: when the budget only covers a phased v1, the SOW covers
 * Phase 1 at its quote and lists what is left for Phase 2, so the locked price, scope and
 * milestones are the ones the client agreed to.
 */
import { RECEIPT_MARKER } from "./rules/sow-integrity.js";

const fmtUsd = (n) => `$${Number(n).toLocaleString("en-US")}`;
const fmtInr = (n) => `₹${Number(n).toLocaleString("en-IN")}`;

/**
 * Keep text the visitor typed from ending the sealed part early.
 *
 * :param text: The text.
 * :return: The text without the receipt marker.
 */
function safe(text) {
  return String(text).replaceAll(RECEIPT_MARKER, "[receipt marker removed]");
}

/**
 * Build the SOW Markdown.
 *
 * :param input: {audit, proposal, exchangeRateLabel, date} where audit is the page's audit
 *   ({title, brief, scope, clauses, combinedRisk, combinedLevel}), proposal the
 *   buildCounterProposal result for that audit, exchangeRateLabel the text that names the
 *   USD to INR rate, and date the YYYY-MM-DD it was generated.
 * :return: The SOW Markdown, without a receipt.
 */
export function buildSowMarkdown({ audit, proposal, exchangeRateLabel, date }) {
  const { scope } = audit;
  const offer = proposal.phases[0];
  const later = proposal.phases.slice(1);
  const offerInr = Math.round(offer.quoteUsd * scope.usdToInr);
  const lines = [
    `# Statement of Work — ${safe(audit.title || "Untitled Project")}`,
    "",
    `- **Generated:** ${date}`,
    `- **Rule Pack:** \`${scope.rulePackId}\``,
    `- **Rate Tier:** ${scope.experienceLevel}`,
    `- **Agreed Price:** ${fmtUsd(offer.quoteUsd)} (${fmtInr(offerInr)}) for ${offer.name}`,
    `- **Client's Offered Budget:** ${scope.budgetUsd === null ? "not given" : fmtUsd(scope.budgetUsd)}`,
    `- **Effort for This SOW:** ${offer.hours.min}–${offer.hours.max} hrs`,
    `- **Full-Scope Estimate:** ${scope.estimatedHours.min}–${scope.estimatedHours.max} hrs, likely ${fmtUsd(scope.fairFeeUsd.likely)} (fair range ${fmtUsd(scope.fairFeeUsd.min)}–${fmtUsd(scope.fairFeeUsd.max)}; ${fmtInr(scope.fairFeeInr.min)}–${fmtInr(scope.fairFeeInr.max)})`,
    `- **Exchange Rate:** ${exchangeRateLabel}`,
    `- **Combined Risk Score:** ${audit.combinedRisk}/100 (${audit.combinedLevel})`,
    "",
    "## Client Brief",
    "",
    ...safe(audit.brief || "").trim().split("\n").map((line) => `> ${line}`.trimEnd()),
    "",
    `## Included in This SOW: ${offer.name}`,
    ...offer.modules.map((label) => {
      const m = scope.detectedModules.find((d) => d.label === label);
      return m ? `- ${label} (${m.hoursMin}–${m.hoursMax} hrs before risk buffer)` : `- ${label}`;
    }),
  ];
  // Answers to the clarifying questions narrowed the estimate, so the SOW records them.
  if (scope.answered?.length) {
    lines.push("", "## Scope Assumptions", ...scope.answered.map((a) => `- **${safe(a.about)}:** ${safe(a.label)}`));
  }
  for (const phase of later) {
    lines.push(
      "",
      `## Not Included: ${phase.name}`,
      `Quoted separately at ${fmtUsd(phase.quoteUsd)}, after this SOW is delivered.`,
      ...phase.modules.map((label) => `- ${label}`)
    );
  }
  lines.push("", "## Payment Milestones", ...offer.milestones.map((m) => `- ${m.name} — ${m.sharePct}% (${fmtUsd(m.amountUsd)})`));
  if (proposal.clarifications.length) {
    lines.push("", "## Scope Points to Confirm", ...proposal.clarifications.map((c) => `- ${c}`));
  }
  lines.push("", "## Clause Redlines to Request");
  if (proposal.clauseChanges.length === 0 && proposal.addedClauses.length === 0) {
    lines.push("- No high-risk clauses flagged in pasted text.");
  } else {
    for (const c of proposal.clauseChanges) {
      lines.push(`- **${c.title} (${c.severity.toUpperCase()}):** ${c.replacement}`);
    }
    for (const a of proposal.addedClauses) {
      lines.push(`- **Add:** ${a.clause}`);
    }
  }
  return lines.join("\n");
}
