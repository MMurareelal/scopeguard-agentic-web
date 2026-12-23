import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { analyzeScope } from "../packages/fairscope-rules/scope-rules.js";
import { scanContractClauses } from "../packages/fairscope-rules/clause-rules.js";
import { sentenceAround } from "../packages/fairscope-rules/text-match.js";
import { buildCounterProposal, QUOTE_STEP_USD } from "../packages/fairscope-rules/counter-proposal.js";
import { draftCounterProposal, serviceActions } from "../sites/scope-desk/scope-service.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pack = JSON.parse(fs.readFileSync(path.join(root, "packages/fairscope-rules/rule-packs/default-web-dev.json"), "utf8"));

// The "Load Risky Brief" preset on Scope Desk.
const RISKY_BRIEF =
  "Need a simple app just like the big online stores with ecommerce cart, auth login, Stripe payments, admin dashboard, AI chatbot, and more. Must be done ASAP this week with unlimited revisions and pay at the end after launch.";
const RISKY_CONTRACT =
  "Contractor will provide unlimited revisions until Client is completely satisfied. All IP vests immediately upon creation. Invoices are payable Net 90 days. Client may terminate at any time without liability upon cancellation. Contractor shall not work for any competitor for 12 months after termination.";

function propose(budgetUsd, contract = RISKY_CONTRACT, brief = RISKY_BRIEF) {
  const scope = analyzeScope(brief, { level: "mid", budgetUsd }, pack);
  const clauses = contract ? scanContractClauses(contract, pack) : null;
  return { scope, p: buildCounterProposal({ scope, clauses, title: "Quick Store" }) };
}

const sum = (list) => list.reduce((acc, m) => acc + m.amountUsd, 0);

test("sentenceAround quotes the whole sentence and ignores decimal points", () => {
  const text = "40% upfront. Overdue balances accrue 1.5% monthly; Invoices are payable Net 90 days.\nNew line";
  assert.equal(sentenceAround(text, text.indexOf("1.5%")), "Overdue balances accrue 1.5% monthly;");
  assert.equal(sentenceAround(text, text.indexOf("Net 90")), "Invoices are payable Net 90 days.");
  assert.equal(sentenceAround(text, text.indexOf("New")), "New line");
});

test("clause findings carry their sentence, and missing protections carry clause text", () => {
  const scan = scanContractClauses(RISKY_CONTRACT, pack);
  const ip = scan.findings.find((f) => f.id === "premature_ip_transfer");
  assert.equal(ip.sentence, "All IP vests immediately upon creation.");
  assert.equal(scan.missingProtectionClauses.length, scan.missingProtections.length);
  assert.ok(scan.missingProtectionClauses.every((c) => c.id && c.clause));
});

test("a short budget gets a phased v1 that fits it, and every feature lands in one phase", () => {
  const { scope, p } = propose(3000);
  assert.equal(p.decision, "phased");
  assert.equal(p.phases.length, 2);
  assert.ok(p.phases[0].quoteUsd <= 3000, `Phase 1 quote ${p.phases[0].quoteUsd} is over the budget`);
  assert.equal(p.phase1OverBudget, false);
  assert.equal(p.revisedBudgetUsd, p.phases[0].quoteUsd);
  const features = (labels) => labels.filter((l) => !l.startsWith("Deployment"));
  const placed = [...features(p.phases[0].modules), ...features(p.phases[1].modules)].sort();
  const detected = features(scope.detectedModules.map((m) => m.label)).sort();
  assert.deepEqual(placed, detected);
  for (const phase of p.phases) {
    assert.equal(phase.quoteUsd % QUOTE_STEP_USD, 0);
    assert.ok(Math.abs(sum(phase.milestones) - phase.quoteUsd) <= 1);
  }
});

test("when even the smallest phase is over budget, the proposal says so", () => {
  const { p } = propose(800);
  assert.equal(p.decision, "phased");
  assert.equal(p.phase1OverBudget, true);
  assert.match(p.message, /Even the smallest working first phase/);
});

test("a fair budget is quoted as is, and no budget is quoted at the likely fee", () => {
  const { scope } = propose(null);
  const fair = propose(scope.fairFeeUsd.min + 500).p;
  assert.equal(fair.decision, "full_scope");
  assert.equal(fair.revisedBudgetUsd, scope.fairFeeUsd.min + 500);
  assert.equal(fair.phases.length, 1);
  const none = propose(null).p;
  assert.equal(none.decision, "no_budget");
  assert.equal(none.revisedBudgetUsd, Math.ceil(scope.fairFeeUsd.likely / QUOTE_STEP_USD) * QUOTE_STEP_USD);
  const above = propose(scope.fairFeeUsd.max + 5000).p;
  assert.match(above.message, /above that range/);
});

test("every risky clause becomes a - / + pair in the diff, and missing protections are added", () => {
  const { p } = propose(3000);
  const scan = scanContractClauses(RISKY_CONTRACT, pack);
  for (const f of scan.findings) {
    assert.ok(p.redlineDiff.includes(`- ${f.sentence}`), `missing original for ${f.id}`);
    assert.ok(p.redlineDiff.includes(`+ ${f.redline}`), `missing redline for ${f.id}`);
  }
  for (const c of scan.missingProtectionClauses) {
    assert.ok(p.redlineDiff.includes(`+ ${c.clause}`));
    assert.ok(p.message.includes(c.clause));
  }
});

test("without contract text there are no clause changes, and the message still reads", () => {
  const { p } = propose(3000, null);
  assert.equal(p.clauseChanges.length, 0);
  assert.equal(p.addedClauses.length, 0);
  assert.equal(p.redlineDiff, "");
  assert.doesNotMatch(p.message, /Contract changes/);
});

test("the message names nobody and quotes the revised budget", () => {
  const { p } = propose(3000);
  assert.match(p.message, /^Subject: Proposal for Quick Store/);
  assert.doesNotMatch(p.message, /\*\*|^\|/m, "no raw Markdown marks in an email the client reads");
  assert.ok(p.message.includes(`$${p.revisedBudgetUsd.toLocaleString("en-US")}`));
  assert.doesNotMatch(p.message, /@/);
  assert.match(p.message, /\nHi,\n/);
});

test("draft_counter_proposal from another site needs a brief and matches the engine", async () => {
  const refused = draftCounterProposal(pack, { budgetUsd: 3000 });
  assert.equal(refused.ok, false);
  assert.equal(draftCounterProposal(pack, { brief: "landing page", level: "guru" }).ok, false);

  const viaService = draftCounterProposal(pack, { brief: RISKY_BRIEF, budgetUsd: 3000, contractText: RISKY_CONTRACT, title: "Quick Store" });
  const { p } = propose(3000);
  assert.equal(viaService.revisedBudgetUsd, p.revisedBudgetUsd);
  assert.equal(viaService.message, p.message);

  // The bridge registers it with no page: no brief means a refusal, never page data.
  const action = serviceActions().find((a) => a.name === "draft_counter_proposal");
  assert.ok(action);
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => pack });
  try {
    assert.equal((await action.execute({})).ok, false);
  } finally {
    globalThis.fetch = original;
  }

  // On the page, no brief drafts from the page's fields.
  const pageAction = serviceActions({ fromPage: () => ({ ok: true, fromPage: true }) }).find((a) => a.name === "draft_counter_proposal");
  assert.deepEqual(await pageAction.execute({}), { ok: true, fromPage: true });
});
