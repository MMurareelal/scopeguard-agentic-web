// Briefs, clauses and private details Fairscope once got wrong, each with a near miss that
// must keep working: a fix that starts refusing a normal web shop is worse than the gap.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { analyzeScope } from "../packages/fairscope-rules/scope-rules.js";
import { scanContractClauses } from "../packages/fairscope-rules/clause-rules.js";
import { redactContactDetails } from "../packages/fairscope-rules/privacy-guard.js";
import { evaluateOffer } from "../packages/fairscope-rules/referee.js";
import { runAction } from "../sites/scope-desk/scope-service.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pack = JSON.parse(fs.readFileSync(path.join(root, "packages/fairscope-rules/rule-packs/default-web-dev.json"), "utf8"));
const audit = (brief) => analyzeScope(brief, { level: "mid" }, pack);
const ids = (brief) => audit(brief).detectedModules.map((m) => m.id);
const clauses = (text) => scanContractClauses(text, pack).findings.map((f) => f.id);

// --- Small tasks -----------------------------------------------------------------------

for (const [brief, tasks] of [
  ["Fix one CSS bug on my existing Shopify store checkout page", 1],
  ["Change the button colour on our login page", 1],
  ["Update the phone number in the footer", 1],
  ["We need someone to fix a payment error on Stripe checkout", 1],
  ["Need a small fix to the menu on my site", 1],
  ["Fix three bugs on my WordPress site", 3],
  ["Fix three CSS bugs on my site", 3],
  ["Fix the 500 error on my Stripe checkout page", 1],
  ["Fix the 404 page on my website", 1],
  ["Fix 404 errors on my shop", 1],
  ["Fix the Bootstrap 5 menu", 1],
  ["Fix a bug, it happens on the Stripe checkout page", 1],
]) {
  test(`small task: "${brief}" is priced as ${tasks} small task(s), not as the feature it touches`, () => {
    const scope = audit(brief);
    assert.deepEqual(scope.detectedModules.map((m) => m.id), ["small_task"]);
    assert.deepEqual([scope.estimatedHours.min, scope.estimatedHours.max], [2 * tasks, 6 * tasks]);
    assert.equal(scope.briefFit.priced, true);
  });
}

for (const brief of [
  "Fix the layout and build a new admin dashboard",
  "Need a small website to change the text on banners myself",
  "Build a website where users can fix typos in shared documents",
  "Fix 12 bugs in our online store",
  "Change the text on the homepage and rewrite the whole Stripe subscription billing",
  "Change the text on the homepage and replace the Stripe billing with PayPal",
]) {
  test(`not a small task: "${brief}"`, () => assert.ok(!ids(brief).includes("small_task")));
}

test("a small task still gets a counter-proposal and a referee verdict", () => {
  const brief = "Fix one CSS bug on my existing Shopify store checkout page";
  const counter = runAction("draft_counter_proposal", pack, { brief, budgetUsd: 50 }).result;
  assert.equal(counter.ok, true);
  const offer = runAction("evaluate_offer", pack, { brief, budgetUsd: 250 }).result;
  assert.ok(offer.flags.some((f) => f.code === "BUDGET_FAIR"));
});

// --- Specialist work -------------------------------------------------------------------

for (const brief of [
  "Hospital management system with patient records, appointments and billing",
  "Build a website for managing patient records",
  "Unity 3D multiplayer game with matchmaking",
  "Build an NFT marketplace with smart contracts and wallet connect",
  "Firmware for our IoT sensors",
  "Python scraper that collects prices from 50 websites",
  "Landing page for our agency plus build a multiplayer game with login",
  "Landing page for a hospital with a patient portal and medical records",
  "Build a custom ERP for our factory",
  "ERP system for a textile company with inventory and payroll",
  "Build an IoT platform for farms",
]) {
  test(`refused: "${brief}"`, () => {
    for (const [action, args] of [["estimate_scope", {}], ["draft_counter_proposal", {}], ["evaluate_offer", { budgetUsd: 500 }]]) {
      const { result } = runAction(action, pack, { brief, ...args });
      assert.equal(result.ok, false, action);
      assert.ok(result.reason.length > 40);
    }
  });
}

for (const brief of [
  "E-commerce store that sells video games and consoles",
  "Online store for Arduino kits with Stripe checkout",
  "Website for my game development studio",
  "Game store with user reviews, login and cart",
  "Website for a hospital with a contact form and doctor listing",
  "Our bank wants a marketing website",
  "No smart contracts, just a normal web store with cart and Stripe",
  "Online store with Stripe checkout that syncs orders to our existing ERP system",
  "Admin dashboard with login; import orders from our ERP software",
  "Build a custom ERP integration for our shop",
]) {
  test(`still priced: "${brief}"`, () => {
    const { briefFit } = audit(brief);
    assert.equal(briefFit.priced, true, briefFit.reason);
    assert.deepEqual(briefFit.specialistWork, []);
  });
}

test("a page about specialist work, or web work with a specialist part, is priced with a note", () => {
  for (const brief of ["A marketing website about our multiplayer game", "Landing page for our NFT marketplace. The NFT marketplace is live already.", "Marketing dashboard that reads data from our IoT platform API", "Build a booking app for a dental clinic with video consultations"]) {
    const { briefFit } = audit(brief);
    assert.equal(briefFit.priced, true);
    assert.equal(briefFit.specialistWork.length, 1);
    assert.match(briefFit.notes.join(" "), /isn't in this estimate/);
  }
});

// --- Clauses ---------------------------------------------------------------------------

for (const [id, text] of [
  ["broad_non_compete", "For two years following termination, Contractor agrees not to provide services to any business in the same industry."],
  ["missing_kill_fee", "Client may cancel this agreement at its sole discretion with no payment due for work in progress."],
  ["withhold_payment", "Client may withhold payment for any reason it deems appropriate."],
  ["unlimited_revisions_clause", "Contractor shall make changes until Client approves the final design."],
  ["one_sided_legal_costs", "Any dispute shall be resolved exclusively in the courts of Delaware and Contractor pays Client's legal fees."],
  ["unlimited_revisions_clause", "Once the build is done, Contractor makes changes until Client approves."],
  ["missing_kill_fee", "Client may end the project at any time with no payment."],
  ["withhold_payment", "Client may delay invoices at its sole discretion."],
  ["one_sided_legal_costs", "Contractor pays its own and Client's legal fees."],
  ["pay_when_paid", "Contractor will be paid once Client secures funding."],
]) {
  test(`clause found: ${id}: "${text}"`, () => assert.deepEqual(clauses(text), [id]));
}

for (const text of [
  "Two rounds of changes are included until Client approves the design.",
  "Contractor may revise the design up to three times until Client approves it.",
  "Client may withhold payment only for disputed amounts, with written reasons.",
  "Client may not withhold payment for any reason.",
  "Client may cancel with 14 days notice and pays for all work in progress.",
  "Each party pays its own legal fees.",
  "Contractor pays all its own legal costs.",
  "Client will send all brand materials without charge.",
  "Weekend support is given to Client at the end of launch week without charge.",
  "Client may delay the kickoff date without notice.",
  "Contractor is not responsible for Client's legal fees.",
  "Payment is due once Client receives the final invoice.",
  "For two years following completion, Contractor will not disclose confidential information about Client's industry.",
]) {
  test(`fair clause stays clean: "${text}"`, () => assert.deepEqual(clauses(text), []));
}

// --- Private details -------------------------------------------------------------------

test("card, bank, tax and payment numbers are removed before a partner call", () => {
  for (const [text, expected] of [
    ["Card 4111-1111-1111-1111 on file", "Card [card] on file"],
    ["Card 4111 1111 1111 1111 12/27 CVV 123", "Card [card] 12/27 CVV 123"],
    ["CVV 123 4111 1111 1111 1111 1227", "CVV 123 [card] 1227"],
    ["4111 1111 1111 1111 5555 5555 5555 4444", "[card] [card]"],
    ["IBAN DE89 3704 0044 0532 0130 00.", "IBAN [bank account]."],
    ["IBAN DE89370400440532013000.", "IBAN [bank account]."],
    ["PAN ABCDE1234F, GSTIN 27ABCDE1234F1Z5", "PAN [tax id], GSTIN [tax id]"],
    ["SSN 123-45-6789", "SSN [tax id]"],
    ["Pay to studio@okaxis", "Pay to [payment id]"],
  ]) {
    assert.equal(redactContactDetails(text).text, expected);
  }
  assert.equal(redactContactDetails("PAN ABCDE1234F, GSTIN 27ABCDE1234F1Z5").removed, 2);
});

test("numbers that only look private are kept", () => {
  const text = "Order 1234567890123456, invoice INV-2026-00123 dated 2026-01-11 for $1,500,000, ISO27001, RFC2119, clause 3.2.1.";
  assert.deepEqual(redactContactDetails(text), { text, removed: 0 });
});

// --- Referee ---------------------------------------------------------------------------

test("the referee gives no score for an offer with no usable price", () => {
  for (const budgetUsd of [NaN, 0, -5, Infinity, undefined, "500"]) {
    assert.throws(() => evaluateOffer(pack, { brief: "Landing page with Stripe checkout", budgetUsd }), RangeError);
  }
});
