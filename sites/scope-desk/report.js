// The first thing an audit says: its verdict in plain words, and why. The verdict itself
// comes from the shared rules (verdictFor), so this wording can never disagree with what
// an agent is told. Pure functions, no DOM.

const usd = (n) => `$${Number(n).toLocaleString("en-US")}`;
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function priceSentence({ budgetStatus, budgetUsd, fairFeeUsd }) {
  const range = `${usd(fairFeeUsd.min)}–${usd(fairFeeUsd.max)}`;
  const offered = usd(budgetUsd ?? 0);
  switch (budgetStatus) {
    case "lowball": return `${offered} is far below the fair range of ${range}.`;
    case "tight": return `${offered} is below the fair range of ${range}.`;
    case "fair": return `${offered} is inside the fair range of ${range}.`;
    case "above": return `${offered} is above the fair range of ${range}.`;
    case "check": return `${offered} is more than three times the top of the fair range (${range}), so check the figure.`;
    case "no_brief": return "There is no brief to price.";
    default: return fairFeeUsd.max > 0 ? `No budget was given. A fair fee for this work is ${range}.` : "There is no brief to price.";
  }
}

function contractSentence(contractText, { findings, missingProtections }) {
  if (!contractText.trim()) return "Paste the contract to have its clauses checked too.";
  const missing = missingProtections.length;
  if (!findings.length && !missing) return "The contract has no clauses to change.";
  if (!missing && findings.every((f) => f.severity === "low")) return `The contract has ${count(findings.length, "minor clause")} to consider.`;
  const parts = [
    findings.length && `${count(findings.length, "clause")} to change`,
    missing && `${count(missing, "protection")} missing`,
  ].filter(Boolean);
  return `The contract has ${parts.join(" and ")}.`;
}

/**
 * The report's headline and the sentences under it.
 *
 * :param audit: {scope, clauses, contractText, verdict}, as runAuditFromInputs builds it.
 * :return: {headline, lead}.
 */
export function reportLead({ scope, clauses, contractText, verdict }) {
  if (scope.briefFit && !scope.briefFit.priced) {
    return { headline: "This brief can't be priced yet.", lead: scope.briefFit.reason };
  }
  const priced = scope.fairFeeUsd.max > 0;
  const clean = scope.budgetStatus === "fair" && contractText.trim() && !clauses.findings.length;
  const headline = {
    decline: "Don't accept this as it stands.",
    negotiate: "Negotiate before you sign.",
    accept: !priced ? "Add a brief to get a fair fee."
      : scope.budgetUsd === null ? `Quote about ${usd(scope.fairFeeUsd.likely)}.`
      : clean ? "This offer is fair as written."
      : "Nothing found so far blocks this offer.",
  }[verdict.recommendation];
  const open = scope.riskSignals.length;
  return {
    headline,
    lead: [
      priceSentence(scope),
      contractSentence(contractText, clauses),
      open ? `The brief has ${count(open, "risky point")} to settle.` : "",
    ].filter(Boolean).join(" "),
  };
}

/**
 * What to do about the price, or null when it needs no change.
 *
 * :param scope: The analyzeScope result.
 * :return: {title, detail} or null.
 */
export function priceChange(scope) {
  const title = {
    lowball: `Raise the price to ${usd(scope.fairFeeUsd.min)} or more, or cut the scope`,
    tight: `Raise the price to ${usd(scope.fairFeeUsd.min)} or more, or cut the scope`,
    check: "Check the budget figure",
  }[scope.budgetStatus];
  return title ? { title, detail: scope.budgetAssessment } : null;
}
