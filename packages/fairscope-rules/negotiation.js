/**
 * One side's next move in a negotiation, for an assistant that acts for a freelancer or for
 * a client. Each side calls it with its own walk-away price and the other side's last offer,
 * so neither ever sees the other's limit, and both move toward the same public settlement,
 * the referee's. It never goes past the limit, and it doesn't argue below or above the fair
 * range: when no fair price fits both limits, there is no deal to make at this scope.
 *
 * Pure ES module, zero dependencies, no clock and no randomness.
 */
import { compareOffers } from "./referee.js";
import { QUOTE_STEP_USD } from "./counter-proposal.js";

/** Who an assistant can act for. */
export const ROLES = Object.freeze(["freelancer", "client"]);

/** The most rounds runNegotiation plays. Each round, both sides move once. */
export const MAX_ROUNDS = 10;

/** How much of the way to the settlement each counter-offer goes. */
export const CONCESSION = 2 / 3;

const roundNear = (usd) => Math.round(usd / QUOTE_STEP_USD) * QUOTE_STEP_USD;
const usd = (n) => `$${Number(n).toLocaleString("en-US")}`;

/** The offered terms with the settlement's clause changes made in them. */
function settleTerms(contractText, settlement) {
  let text = String(contractText || "").trim();
  if (!text) return "";
  for (const change of settlement.clauseChanges) {
    if (text.includes(change.find)) text = text.replace(change.find, () => change.replaceWith);
  }
  // Only what this side's own terms still lack: the other side's text may miss other things.
  for (const add of settlement.addClauses) {
    if (!text.includes(add.clause)) text = `${text} ${add.clause}`;
  }
  return text;
}

/**
 * Choose one side's next move.
 *
 * :param rulePack: The rule pack.
 * :param args: {brief, level, usdToInr, answers, role, myOffer, theirOffer, limitUsd}. role
 *   is "freelancer" or "client"; each offer is {budgetUsd, contractText}; limitUsd is the
 *   lowest price this freelancer accepts or the highest this client pays.
 * :return: {action, offer, message, agreement, fairFeeUsd}. action is "accept" (take the
 *   other side's price), "counter" (send offer) or "hold" (this side can't move further).
 *   offer and message are safe to send: neither holds the limit.
 * :raises RangeError: When role is unknown or limitUsd isn't a number above 0.
 */
export function nextOffer(rulePack, { role, myOffer, theirOffer, limitUsd, ...shared } = {}) {
  if (!ROLES.includes(role)) throw new RangeError(`role must be one of ${ROLES.join(", ")}.`);
  if (!(Number.isFinite(limitUsd) && limitUsd > 0)) throw new RangeError("limitUsd must be a number above 0.");
  const sells = role === "freelancer";
  const result = compareOffers(rulePack, { ...shared, freelancerOffer: sells ? myOffer : theirOffer, clientOffer: sells ? theirOffer : myOffer });
  const { settlement, fairFeeUsd } = result;
  const mine = myOffer.budgetUsd;
  const theirs = theirOffer.budgetUsd;
  const withinLimit = (price) => (sells ? price >= limitUsd : price <= limitUsd);
  const terms = settleTerms(myOffer.contractText, settlement);
  const offerAt = (budgetUsd) => ({ budgetUsd, ...(terms ? { contractText: terms } : {}) });
  const done = (action, budgetUsd, message) => ({ action, offer: offerAt(budgetUsd), message, agreement: result.agreement, fairFeeUsd });

  // Their price is as good as mine, or one quote step away: take it, if it's a fair one.
  const close = sells ? theirs >= mine - QUOTE_STEP_USD : theirs <= mine + QUOTE_STEP_USD;
  if (close && withinLimit(theirs) && theirs >= fairFeeUsd.min && theirs <= fairFeeUsd.max) {
    return done("accept", theirs, `Agreed at ${usd(theirs)}, with the referee's terms.`);
  }

  const target = settlement.priceUsd;
  let price = roundNear(mine + (target - mine) * CONCESSION);
  // Rounding must never stop a move that is still open.
  if (price === mine && target !== mine) price = mine + Math.sign(target - mine) * Math.min(QUOTE_STEP_USD, Math.abs(target - mine));
  // Never past the limit, and never back toward this side's own favour.
  if (!withinLimit(price)) price = withinLimit(mine) ? limitUsd : mine;
  if (sells ? price > mine : price < mine) price = mine;

  const termsChanged = Boolean(terms) && terms !== String(myOffer.contractText || "").trim();
  if (price === mine && !termsChanged) {
    return done("hold", mine, `${usd(mine)} is where I stay for this scope. A smaller first phase could close the gap.`);
  }
  const moved = price !== mine ? `I can move from ${usd(mine)} to ${usd(price)}` : `I stay at ${usd(mine)}`;
  return done("counter", price, `${moved}${termsChanged ? " and take the referee's changes to my terms" : ""}.`);
}

/**
 * Play a whole negotiation. In each round both sides choose their move from the same two
 * offers, before seeing the other's: if one always moved first, it would give up more. Each
 * side sees only its own limit, exactly as two separate assistants would.
 *
 * :param rulePack: The rule pack.
 * :param args: {brief, level, usdToInr, answers, freelancer, client}; each side is {offer,
 *   limitUsd}.
 * :return: {outcome, priceUsd, rounds, fairFeeUsd, terms}. outcome is "deal" or "no_deal";
 *   rounds are {freelancer, client}, each {action, budgetUsd, message}, the opening offers
 *   first; terms are the clauses the settled deal changes or adds. No limit appears in it.
 */
export function runNegotiation(rulePack, { freelancer, client, ...shared } = {}) {
  let offers = { freelancer: freelancer.offer, client: client.offer };
  const settle = () => compareOffers(rulePack, { ...shared, freelancerOffer: offers.freelancer, clientOffer: offers.client });
  const { fairFeeUsd, settlement } = settle();
  const open = (offer) => ({ action: "open", budgetUsd: offer.budgetUsd, message: `My offer is ${usd(offer.budgetUsd)}.` });
  const rounds = [{ freelancer: open(offers.freelancer), client: open(offers.client) }];
  const finish = (outcome, priceUsd) => ({
    outcome,
    priceUsd,
    rounds,
    fairFeeUsd,
    terms: { clauseChanges: settlement.clauseChanges, addClauses: settlement.addClauses },
  });

  for (let i = 0; i < MAX_ROUNDS; i += 1) {
    const f = nextOffer(rulePack, { ...shared, role: "freelancer", myOffer: offers.freelancer, theirOffer: offers.client, limitUsd: freelancer.limitUsd });
    const c = nextOffer(rulePack, { ...shared, role: "client", myOffer: offers.client, theirOffer: offers.freelancer, limitUsd: client.limitUsd });
    const view = (move) => ({ action: move.action, budgetUsd: move.offer.budgetUsd, message: move.message });
    if (f.action === "accept" || c.action === "accept") {
      // Both may accept the other's price at once; the two are then at most one step apart,
      // or already crossed, and the referee's midpoint is the neutral one to take.
      const priceUsd = f.action === "accept" && c.action === "accept"
        ? Math.max(freelancer.limitUsd, Math.min(client.limitUsd, settle().settlement.priceUsd))
        : f.action === "accept" ? f.offer.budgetUsd : c.offer.budgetUsd;
      const agreed = { action: "accept", budgetUsd: priceUsd, message: `Agreed at ${usd(priceUsd)}, with the referee's terms.` };
      rounds.push({ freelancer: agreed, client: agreed });
      return finish("deal", priceUsd);
    }
    rounds.push({ freelancer: view(f), client: view(c) });
    if (f.action === "hold" && c.action === "hold") break;
    offers = { freelancer: f.offer, client: c.offer };
  }
  return finish("no_deal", null);
}
