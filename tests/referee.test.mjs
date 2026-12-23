// The neutral referee: evaluate_offer and compare_offers (NEW_FEATURES.md #1).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { compareOffers, evaluateOffer, scanClientClauses } from "../packages/fairscope-rules/referee.js";
import { replayResult, runWithFingerprint, serviceActions } from "../sites/scope-desk/scope-service.js";
import { checkSchema, validateData } from "../sites/scope-desk/runtime/actions.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pack = JSON.parse(fs.readFileSync(path.join(root, "packages/fairscope-rules/rule-packs/default-web-dev.json"), "utf8"));

const BRIEF =
  "Build a responsive landing page, auth login with roles, PostgreSQL database CRUD backend, Stripe subscription billing, and Vercel deployment with QA testing.";
const FAIR_TERMS =
  "40% upfront deposit, 30% staging demo, 30% on delivery. Includes two revision rounds per milestone; out-of-scope requests require a written change order. Payment Net 14 with 1.5% monthly late fee. IP transfers strictly upon full receipt of payment.";
const CLIENT_SIDED_TERMS =
  "Contractor will provide unlimited revisions until Client is completely satisfied. All IP vests immediately upon creation. Invoices are payable Net 90 days.";
const FREELANCER_SIDED_TERMS =
  "100% upfront before any work starts. Contractor retains all intellectual property; Client receives a license only. Rates may change at any time.";

const fee = evaluateOffer(pack, { brief: BRIEF, budgetUsd: 1 }).fairFeeUsd;
const codes = (r) => r.flags.map((f) => f.code);

test("every client clause rule has an ID, a severity, patterns and a redline", () => {
  assert.ok(pack.clientClauseRules.length >= 5);
  for (const rule of pack.clientClauseRules) {
    assert.match(rule.id, /^[a-z_]+$/);
    assert.ok(["high", "medium", "low"].includes(rule.severity), rule.id);
    assert.ok(rule.patterns.length && rule.explanation && rule.redline, rule.id);
    for (const p of rule.patterns) assert.doesNotThrow(() => new RegExp(p), `${rule.id}: ${p}`);
  }
});

test("a fair price with fair terms is fair, balanced and needs no changes", () => {
  const r = evaluateOffer(pack, { brief: BRIEF, budgetUsd: fee.likely, contractText: FAIR_TERMS });
  assert.equal(r.fairness.status, "fair");
  assert.equal(r.fairness.favors, "balanced");
  assert.equal(r.fairness.score, 100);
  assert.equal(r.counterOffer.priceChanged, false);
  assert.deepEqual(r.counterOffer.clauseChanges, []);
});

test("a lowball offer with client-sided terms favors the client and harms the freelancer", () => {
  const r = evaluateOffer(pack, { brief: BRIEF, budgetUsd: Math.round(fee.min * 0.6), contractText: CLIENT_SIDED_TERMS });
  assert.equal(r.fairness.favors, "client");
  assert.equal(r.fairness.status, "unfair");
  assert.ok(codes(r).includes("BUDGET_LOWBALL"));
  assert.ok(r.flags.filter((f) => f.harms).every((f) => f.harms === "freelancer"));
  assert.ok(r.counterOffer.priceUsd >= fee.min, "the counter-offer must reach the fair range");
  assert.ok(r.counterOffer.clauseChanges.some((c) => c.code === "CLAUSE_PREMATURE_IP_TRANSFER"));
});

test("an overpriced offer with freelancer-sided terms favors the freelancer and harms the client", () => {
  const r = evaluateOffer(pack, { brief: BRIEF, budgetUsd: Math.round(fee.max * 1.4), contractText: FREELANCER_SIDED_TERMS });
  assert.equal(r.fairness.favors, "freelancer");
  assert.ok(codes(r).includes("BUDGET_OVERPRICED"));
  for (const code of ["CLIENT_CLAUSE_FULL_UPFRONT_PAYMENT", "CLIENT_CLAUSE_CONTRACTOR_KEEPS_IP", "CLIENT_CLAUSE_OPEN_ENDED_RATE_CHANGES"]) {
    assert.equal(r.flags.find((f) => f.code === code)?.harms, "client", code);
  }
  assert.ok(r.counterOffer.priceUsd <= fee.max, "the counter-offer must come down to the fair range");
  assert.ok(r.counterOffer.clauseChanges.some((c) => c.harms === "client"));
});

test("the referee judges both directions by the same yardstick", () => {
  // The same distance outside the range, on opposite sides, scores the same on price.
  const below = evaluateOffer(pack, { brief: BRIEF, budgetUsd: fee.min * 0.8 });
  const above = evaluateOffer(pack, { brief: BRIEF, budgetUsd: fee.max * 1.2 });
  assert.equal(below.fairness.priceScore, 60);
  assert.equal(above.fairness.priceScore, 60);
  assert.equal(below.fairness.favors, "client");
  assert.equal(above.fairness.favors, "freelancer");
});

test("a price just outside the range moves only to its nearest edge", () => {
  const r = evaluateOffer(pack, { brief: BRIEF, budgetUsd: fee.max + 500 });
  assert.equal(r.counterOffer.priceUsd, Math.floor(fee.max / 50) * 50);
  const total = r.counterOffer.milestones.reduce((a, m) => a + m.amountUsd, 0);
  assert.equal(total, r.counterOffer.priceUsd, "milestones must add up to the price");
});

test("a negated clause isn't flagged", () => {
  assert.deepEqual(scanClientClauses("Client is not required to pay 100% upfront.", pack), []);
});

test("compare_offers settles two offers between them, inside the fair range", () => {
  const r = compareOffers(pack, {
    brief: BRIEF,
    freelancerOffer: { budgetUsd: 9000, contractText: FAIR_TERMS },
    clientOffer: { budgetUsd: 3000 },
  });
  assert.equal(r.agreement, "apart");
  assert.equal(r.closerToFair, "freelancer");
  assert.equal(r.priceGapUsd, 6000);
  assert.ok(r.settlement.priceUsd >= fee.min && r.settlement.priceUsd <= fee.max);
  assert.equal(r.settlement.priceUsd - 9000, r.settlement.freelancerMovesUsd);
  assert.equal(r.settlement.priceUsd - 3000, r.settlement.clientMovesUsd);
});

test("swapping who offers what swaps the sides, not the settlement", () => {
  const a = compareOffers(pack, { brief: BRIEF, freelancerOffer: { budgetUsd: 7000 }, clientOffer: { budgetUsd: 4500 } });
  const b = compareOffers(pack, { brief: BRIEF, freelancerOffer: { budgetUsd: 4500 }, clientOffer: { budgetUsd: 7000 } });
  assert.equal(a.settlement.priceUsd, b.settlement.priceUsd);
  assert.deepEqual(a.freelancer.fairness, b.client.fairness);
});

test("two fair offers one step apart are agreed; two in range are within reach", () => {
  const near = compareOffers(pack, {
    brief: BRIEF,
    freelancerOffer: { budgetUsd: 6000, contractText: FAIR_TERMS },
    clientOffer: { budgetUsd: 5950, contractText: FAIR_TERMS },
  });
  assert.equal(near.agreement, "agreed");
  const far = compareOffers(pack, { brief: BRIEF, freelancerOffer: { budgetUsd: fee.max }, clientOffer: { budgetUsd: fee.min } });
  assert.equal(far.agreement, "within_reach");
});

test("the settlement lists each clause change once, from both offers", () => {
  const r = compareOffers(pack, {
    brief: BRIEF,
    freelancerOffer: { budgetUsd: 7000, contractText: FREELANCER_SIDED_TERMS },
    clientOffer: { budgetUsd: 5000, contractText: CLIENT_SIDED_TERMS },
  });
  const changeCodes = r.settlement.clauseChanges.map((c) => c.code);
  assert.equal(new Set(changeCodes).size, changeCodes.length);
  assert.ok(changeCodes.includes("CLIENT_CLAUSE_FULL_UPFRONT_PAYMENT"));
  assert.ok(changeCodes.includes("CLAUSE_UNLIMITED_REVISIONS_CLAUSE"));
});

test("the shared referee actions validate, refuse bad offers, and replay", async () => {
  const actions = Object.fromEntries(serviceActions().map((a) => [a.name, a]));
  for (const name of ["evaluate_offer", "compare_offers"]) {
    assert.ok(actions[name], `${name} is not registered`);
    assert.equal(actions[name].effect, "read");
    assert.doesNotThrow(() => checkSchema(actions[name].inputSchema));
  }
  const args = { brief: BRIEF, freelancerOffer: { budgetUsd: 9000, contractText: FAIR_TERMS }, clientOffer: { budgetUsd: 3000 } };
  assert.doesNotThrow(() => validateData(actions.compare_offers.inputSchema, args));
  const result = await runWithFingerprint("compare_offers", pack, args);
  assert.equal(result.ok, true);
  const call = { action: "compare_offers", fingerprint: result.fingerprint, inputs: result.replayInputs };
  assert.doesNotThrow(() => validateData(actions.replay_result.inputSchema, call));
  assert.equal((await replayResult(pack, call)).status, "reproduced");

  assert.equal((await runWithFingerprint("evaluate_offer", pack, { brief: BRIEF })).ok, false);
  assert.equal((await runWithFingerprint("compare_offers", pack, { brief: BRIEF, freelancerOffer: { budgetUsd: 0 }, clientOffer: { budgetUsd: 5 } })).ok, false);
});

test("the brief's own scope-creep signals don't tilt either offer", () => {
  const risky = "Need a simple app just like the big online stores with ecommerce cart, auth login and Stripe payments. Must be done ASAP with unlimited revisions and pay at the end after launch.";
  const r = evaluateOffer(pack, { brief: risky, budgetUsd: 1e6 });
  // Wildly overpriced with no terms: only the client is harmed, whatever the brief says.
  assert.equal(r.fairness.favors, "freelancer");
  assert.equal(r.fairness.termsScore, 100);
  assert.ok(r.flags.some((f) => f.source === "scope"), "the brief's signals are still listed");
});
