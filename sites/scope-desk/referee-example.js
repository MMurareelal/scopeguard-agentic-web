/**
 * The referee's "Try an example": two offers for whatever brief is on the page.
 *
 * Fixed prices would suit one brief and look broken on the next, so the prices follow the
 * brief's own fair range: a freelancer a little over it, a client well under it, and
 * walk-away prices that leave room for a deal.
 */

import { analyzeScope } from "./rules/scope-rules.js";

const TERMS = {
  freelancer: "100% upfront before any work starts. Contractor retains all intellectual property; Client receives a license only.",
  client: "Contractor will provide unlimited revisions until Client is completely satisfied. Invoices are payable Net 90 days.",
};

/** Round to a figure people would say out loud: $9,000, $450, $130. */
function roundPrice(usd) {
  const step = usd >= 2500 ? 500 : usd >= 500 ? 50 : 10;
  return Math.round(usd / step) * step;
}

/**
 * Example offers for a brief.
 *
 * :param pack: The rule pack.
 * :param input: { brief, level, answers }, as the page holds them.
 * :return: { freelancer, client }, each { price, limit, terms }, or null when the brief isn't priced.
 */
export function exampleOffers(pack, { brief, level, answers = [] }) {
  const scope = analyzeScope(brief, { level, answers }, pack);
  if (!scope.briefFit.priced || !(scope.fairFeeUsd.max > 0)) return null;
  const { min, max } = scope.fairFeeUsd;
  const high = max * 1.08;
  const low = min * 0.77;
  const middle = (high + low) / 2;
  return {
    freelancer: { price: roundPrice(high), limit: roundPrice(middle * 0.92), terms: TERMS.freelancer },
    client: { price: roundPrice(low), limit: roundPrice(middle * 1.17), terms: TERMS.client },
  };
}
