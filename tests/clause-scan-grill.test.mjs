/**
 * Grills the contract clause scan with fair contracts that must stay LOW and risky clauses
 * phrased many ways: legalese, plain English, numbers as digits or words, double
 * negatives, numbered clauses and text pasted from a PDF.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PROTECTION_CHECKS, scanContractClauses } from "../packages/scopeguard-rules/clause-rules.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pack = JSON.parse(
  fs.readFileSync(path.join(root, "packages/scopeguard-rules/rule-packs/default-web-dev.json"), "utf8")
);
const scan = (text) => scanContractClauses(text, pack);
const ids = (result) => result.findings.map((f) => f.id);
const missing = (result) => result.missingProtectionClauses.map((m) => m.id);

// Deposit, change orders and a late fee: a contract with only these is LOW.
const PROTECTIONS =
  "Client pays a 40% deposit before work starts and the rest on delivery. Out-of-scope work is quoted as a written change order. Invoices are due within 14 days and overdue balances accrue a 1.5% monthly late fee.";

// --- Fair contracts stay LOW with no findings ---------------------------------------------

const FAIR = [
  ["confidentiality that survives termination", "Confidentiality obligations survive for 12 months after termination."],
  ["evergreen blog content in the SOW", "Deliverables include ten evergreen blog posts and an SEO audit."],
  ["a licence to the contractor's pre-existing tools", "Client receives a non-exclusive licence to Contractor's pre-existing tools used in the deliverables."],
  ["client owns deliverables, contractor keeps prior code", "Client owns the final deliverables, and Contractor keeps all pre-existing code and libraries."],
  ["the client indemnifies the contractor", "Client shall indemnify Contractor against any and all claims arising from content Client supplies."],
  ["a capped indemnity", "Contractor shall indemnify Client against third-party claims, and liability for all claims is capped at the fees paid."],
  ["termination for convenience that pays for work done", "Client may terminate for convenience and pays for all work completed plus a 25% kill fee."],
  ["work for hire upon full payment", "Deliverables become works made for hire upon full payment."],
  ["payment in 14 days beside a 90-day warranty", "Invoices are payable within 14 days and the bug-fix warranty lasts 90 days."],
  ["no auto-renewal", "This agreement does not renew automatically."],
  ["portfolio use allowed", "Contractor may display the work in its portfolio after launch."],
];

for (const [name, clause] of FAIR) {
  test(`fair contract stays LOW: ${name}`, () => {
    const result = scan(`${PROTECTIONS} ${clause}`);
    assert.deepEqual(ids(result), []);
    assert.equal(result.riskLevel, "LOW");
  });
}

test("a contract made of Clause Guard's own redlines and protection clauses scans LOW", () => {
  const text = [...pack.clauseRules.map((r) => r.redline), ...PROTECTION_CHECKS.map((p) => p.clause)].join(" ");
  const result = scan(text);
  assert.deepEqual(ids(result), []);
  assert.deepEqual(missing(result), []);
  assert.equal(result.riskLevel, "LOW");
});

test("the demo's risky contract has five risky clauses, and applying the redlines clears them", () => {
  const risky =
    "Contractor will provide unlimited revisions until Client is completely satisfied. All IP vests immediately upon creation. Invoices are payable Net 90 days. Client may terminate at any time without liability upon cancellation. Contractor shall not work for any competitor for 12 months after termination.";
  const before = scan(risky);
  assert.equal(before.findings.length, 5);
  let fixed = risky;
  for (const f of before.findings) fixed = fixed.replace(f.sentence, f.redline);
  fixed += ` ${before.missingProtectionClauses.map((c) => c.clause).join(" ")}`;
  const after = scan(fixed);
  assert.deepEqual(ids(after), []);
  assert.equal(after.riskLevel, "LOW");
});

// --- Stated protections, double negatives ------------------------------------------------

const STATED = [
  ["deposit_schedule", "Contractor will not start work without a 50% deposit."],
  ["deposit_schedule", "Work will not begin until the deposit is paid."],
  ["change_orders", "A 30% deposit is due on signing. No additional work starts without a signed change order."],
];
for (const [id, text] of STATED) {
  test(`a double negative still states the protection: ${text}`, () => {
    assert.ok(!missing(scan(text)).includes(id));
  });
}

test("a bulleted 'No deposit' line still counts as no deposit", () => {
  assert.ok(missing(scan("- No deposit\n- Two revision rounds")).includes("deposit_schedule"));
});

// --- Risky clauses phrased many ways ------------------------------------------------------

const RISKY = [
  ["unlimited_revisions_clause", "Client is entitled to unlimited rounds of revisions."],
  ["unlimited_revisions_clause", "Contractor will revise the designs until the Client is fully satisfied."],
  ["unlimited_revisions_clause", "The fee includes unlimited changes to the design."],
  ["slow_payment_terms", "Client shall remit payment within 60 (sixty) days of receipt of a valid invoice."],
  ["slow_payment_terms", "Payment shall be made no later than ninety (90) days after invoice."],
  ["slow_payment_terms", "Payment is due not later than 60 days after delivery."],
  ["slow_payment_terms", "Invoices are payable 90 days after receipt."],
  ["slow_payment_terms", "Payment terms: 75 days from invoice date."],
  ["pay_when_paid", "Contractor will not be paid until the Client receives payment from its customer."],
  ["pay_when_paid", "Payment is contingent on the Client\u2019s receipt of funding."],
  ["premature_ip_transfer", "Contractor assigns all rights in the deliverables to Client upon execution of this Agreement, whether or not invoices are paid."],
  ["premature_ip_transfer", "All deliverables are works made for hire."],
  ["missing_kill_fee", "Client may cancel this agreement at any time without paying for work in progress."],
  ["missing_kill_fee", "Client may terminate this Agreement for convenience at any time."],
  ["vague_acceptance", "Acceptance of deliverables is at Client's sole discretion."],
  ["vague_acceptance", "Client may approve or reject each deliverable in its sole discretion."],
  ["uncapped_indemnity", "Contractor's liability under this Agreement is unlimited."],
  ["broad_non_compete", "Contractor shall not provide services to any competitor for two years."],
  ["broad_non_compete", "For two years after termination, Contractor will not work with any business in the same industry."],
  ["late_delivery_penalty", "Contractor pays a penalty of $500 for each day the launch is late."],
  ["late_delivery_penalty", "Contractor shall pay $200 per day of delay."],
  ["unbounded_warranty", "Contractor will fix all bugs for free forever."],
  ["auto_renewal", "This agreement renews on an evergreen basis."],
];
for (const [id, text] of RISKY) {
  test(`${id} is caught: ${text}`, () => {
    assert.ok(ids(scan(text)).includes(id), `got ${ids(scan(text)).join(", ") || "nothing"}`);
  });
}

// --- Pasted text --------------------------------------------------------------------------

test("clauses hard-wrapped by a PDF, double spaces and non-breaking spaces still match", () => {
  const result = scan("Contractor will provide unlimited\nrevisions. Invoices are payable Net\n90 days. Fees are  Net\u00a0120.");
  assert.ok(ids(result).includes("unlimited_revisions_clause"));
  assert.ok(ids(result).includes("slow_payment_terms"));
});

test("numbered clauses on their own lines stay separate sentences", () => {
  const result = scan("1.1 Client pays no deposit\n1.2 Contractor provides unlimited revisions.");
  assert.equal(result.findings.find((f) => f.id === "unlimited_revisions_clause")?.sentence,
    "1.2 Contractor provides unlimited revisions.");
});

test("text that isn't a string scans as empty", () => {
  for (const value of [42, {}, ["unlimited revisions"]]) assert.equal(scan(value).riskLevel, "NONE");
});

// --- Negation that ends at a new clause, and late-payment waivers -------------------------

test("a 'not' earlier in the sentence about something else doesn't hide a risky clause", () => {
  for (const text of [
    "Client is not a reseller and Contractor provides unlimited revisions.",
    "No deposit is needed and Contractor provides unlimited revisions.",
    "Client won't resell the work, and Contractor shall provide unlimited revisions.",
  ]) {
    assert.ok(ids(scan(text)).includes("unlimited_revisions_clause"), text);
  }
});

test("a 'not' still covers a list or a second negated clause", () => {
  for (const text of [
    "Contractor does not offer unlimited revisions.",
    "Contractor will not provide hosting or unlimited revisions.",
    "Client is not a reseller and Contractor will not provide unlimited revisions.",
  ]) {
    assert.ok(!ids(scan(text)).includes("unlimited_revisions_clause"), text);
  }
});

test("a late-payment clause that waives any fee doesn't count as a late fee", () => {
  for (const text of [
    "Late payments carry no interest or fee.",
    "Late payments are not subject to any penalty.",
    "Overdue invoices are free of interest.",
  ]) {
    assert.ok(missing(scan(text)).includes("late_fees"), text);
  }
});

test("a late-payment clause that charges something still counts", () => {
  for (const text of [
    "Late payments accrue 1.5% monthly interest.",
    "Overdue balances accrue a 1.5% monthly late fee.",
    "Overdue balances are charged interest, with no exceptions.",
  ]) {
    assert.ok(!missing(scan(text)).includes("late_fees"), text);
  }
});
