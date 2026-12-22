// Grill tests for the counter-proposal, the sealed SOW and Verify SOW.
// The milestone, Phase 1, redline, receipt-tail, kept-code and BOM tests failed on main at
// a7defa9; the SOW tests cover sow-document.js, which is new in the same change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { analyzeScope } from "../packages/fairscope-rules/scope-rules.js";
import { scanContractClauses } from "../packages/fairscope-rules/clause-rules.js";
import { buildCounterProposal, QUOTE_STEP_USD } from "../packages/fairscope-rules/counter-proposal.js";
import { RECEIPT_MARKER, sealSow, verifySow } from "../packages/fairscope-rules/sow-integrity.js";
import { buildSowMarkdown } from "../sites/scope-desk/sow-document.js";

const pack = JSON.parse(fs.readFileSync(new URL("../packages/fairscope-rules/rule-packs/default-web-dev.json", import.meta.url)));
const BRIEFS = {
  risky: "Need a simple app just like the big online stores with ecommerce cart, auth login, Stripe payments, admin dashboard, AI chatbot, and more. Must be done ASAP this week with unlimited revisions and pay at the end after launch.",
  clean: "Build a responsive landing page, auth login with roles, PostgreSQL database CRUD backend, Stripe subscription billing, and Vercel deployment with QA testing.",
  tiny: "A one page landing site.",
};
const RISKY_CONTRACT =
  "Contractor will provide unlimited revisions until Client is completely satisfied. All IP vests immediately upon creation. Invoices are payable Net 90 days. Client may terminate at any time without liability upon cancellation. Contractor shall not work for any competitor for 12 months after termination.";
const META = { lockedAt: "2026-12-19T10:00:00.000Z", rulePackId: "web-dev-freelance-2026" };

function propose(brief, budgetUsd, contract = null) {
  const scope = analyzeScope(brief, { level: "mid", budgetUsd }, pack);
  const clauses = contract ? scanContractClauses(contract, pack) : null;
  return { scope, clauses, p: buildCounterProposal({ scope, clauses, title: "Grill" }) };
}

test("every milestone schedule adds up to exactly the quote, across briefs and budgets", () => {
  for (const brief of Object.values(BRIEFS)) {
    for (let budget = 1; budget <= 30000; budget += 13) {
      for (const phase of propose(brief, budget).p.phases) {
        const total = phase.milestones.reduce((acc, m) => acc + m.amountUsd, 0);
        assert.equal(total, phase.quoteUsd, `${budget}: ${phase.name}`);
      }
    }
  }
});

test("a Phase 1 picked because it fits the budget is never quoted above it", () => {
  for (const brief of Object.values(BRIEFS)) {
    for (let budget = 1; budget <= 30000; budget += 5) {
      const { p } = propose(brief, budget);
      if (p.decision !== "phased" || p.phases[0].modules.length <= 2) continue;
      // More than one feature module was chosen, so every one of them was chosen because it fit.
      assert.ok(p.phases[0].quoteUsd <= budget, `$${budget} budget got a $${p.phases[0].quoteUsd} Phase 1`);
      assert.equal(p.phase1OverBudget, false);
    }
  }
  // The case found by hand: on main a $4,420 budget got a three-module Phase 1 quoted at $4,450
  // and was told even the smallest phase was over budget.
  const { p } = propose(BRIEFS.risky, 4420);
  assert.ok(p.revisedBudgetUsd <= 4420);
  assert.equal(p.revisedBudgetUsd % QUOTE_STEP_USD, 0);
});

test("one sentence that trips several rules is replaced once, with every redline", () => {
  const contract = "Client may terminate this agreement at any time for convenience and all IP vests immediately and payment is due Net 90 upon client satisfaction with unlimited revisions.";
  const { clauses, p } = propose(BRIEFS.clean, 6500, contract);
  assert.ok(clauses.findings.length >= 2);
  const originals = p.clauseChanges.map((c) => c.original);
  assert.equal(new Set(originals).size, originals.length);
  assert.equal(p.redlineDiff.split("\n").filter((l) => l.startsWith("- ")).length, p.clauseChanges.length);
  for (const f of clauses.findings) {
    assert.ok(p.redlineDiff.includes(f.redline), `${f.id} redline missing`);
  }
});

test("the sealed SOW locks the offer the counter-proposal makes, not the full scope", () => {
  const { scope, clauses, p } = propose(BRIEFS.risky, 2500, RISKY_CONTRACT);
  assert.equal(p.decision, "phased");
  const audit = { title: "Quick Store", brief: BRIEFS.risky, scope, clauses, combinedRisk: 89, combinedLevel: "HIGH" };
  const sow = buildSowMarkdown({ audit, proposal: p, exchangeRateLabel: "₹94.6 per USD", date: "2026-12-19" });
  const usd = (n) => `$${n.toLocaleString("en-US")}`;
  assert.ok(sow.includes(`**Agreed Price:** ${usd(p.phases[0].quoteUsd)}`));
  for (const m of p.phases[0].milestones) {
    assert.ok(sow.includes(`${m.sharePct}% (${usd(m.amountUsd)})`), m.name);
  }
  // Full-scope milestones would commit the client to the whole build at the Phase 1 price.
  assert.ok(!sow.includes(usd(scope.recommendedMilestones[0].amountUsd) + ")"));
  assert.ok(sow.includes("## Not Included: Phase 2"));
  for (const label of p.phases[1].modules.filter((l) => !p.phases[0].modules.includes(l))) {
    const notIncluded = sow.slice(sow.indexOf("## Not Included"));
    assert.ok(notIncluded.includes(`- ${label}`), label);
  }
  assert.ok(sow.includes("> Need a simple app just like the big online stores"), "the brief is sealed with the SOW");
});

test("a fair budget seals the full scope at that budget", () => {
  const { scope, clauses, p } = propose(BRIEFS.clean, 6500, null);
  const audit = { title: "SaaS", brief: BRIEFS.clean, scope, clauses: { findings: [] }, combinedRisk: 10, combinedLevel: "LOW" };
  const sow = buildSowMarkdown({ audit, proposal: p, exchangeRateLabel: "x", date: "2026-12-19" });
  assert.ok(sow.includes("**Agreed Price:** $6,500"));
  assert.ok(!sow.includes("Not Included"));
  assert.equal(clauses, null);
});

test("a title or brief holding the receipt marker cannot end the sealed text early", async () => {
  const { scope, p } = propose(BRIEFS.tiny, null);
  const audit = { title: `Site ${RECEIPT_MARKER}`, brief: `Landing ${RECEIPT_MARKER} page`, scope, clauses: { findings: [] }, combinedRisk: 0, combinedLevel: "LOW" };
  const sow = buildSowMarkdown({ audit, proposal: p, exchangeRateLabel: "x", date: "2026-12-19" });
  const { document } = await sealSow(sow, META);
  assert.equal((await verifySow(document)).status, "intact");
});

test("text added below the receipt is caught, with or without the kept code", async () => {
  const { document, receipt } = await sealSow("# SOW\n\n- **Fee:** $6,110\n", META);
  const amended = `${document}\n## Amendment agreed by both parties\n- The fee is now $50,000, all paid upfront.\n`;
  assert.equal((await verifySow(amended)).status, "edited");
  assert.equal((await verifySow(amended, receipt.shortCode)).status, "edited");
  const reworded = document.replace("This is a checksum", "This is a binding signature");
  assert.equal((await verifySow(reworded)).status, "edited");
});

test("edits after sealing are caught: one character, spacing, reordering, swapped amounts", async () => {
  const body = "# SOW\n\n## Included\n- Auth (20–40 hrs)\n- Payments (30–60 hrs)\n\n## Milestones\n- M1 — 40% ($2,600)\n- M2 — 30% ($1,950)\n- M3 — 30% ($1,950)";
  const { document } = await sealSow(body, META);
  for (const edited of [
    document.replace("$2,600", "$2,700"),
    document.replace("Auth (", "Auth  ("),
    document.replace("Auth", "Au\u200Bth"),
    document.replace("- Auth (20–40 hrs)\n- Payments (30–60 hrs)", "- Payments (30–60 hrs)\n- Auth (20–40 hrs)"),
    document.replace("40% ($2,600)", "40% ($1,950)").replace("30% ($1,950)", "30% ($2,600)"),
  ]) {
    assert.equal((await verifySow(edited)).status, "edited");
  }
});

test("the kept code matches however it was copied, and a too-short code is refused", async () => {
  const { document, receipt } = await sealSow("# SOW\n", META);
  for (const kept of [receipt.shortCode, receipt.shortCode.replaceAll("-", ""), ` ${receipt.shortCode.toUpperCase()} `, receipt.sha256, receipt.sha256.slice(0, 20), receipt.shortCode.replaceAll("-", " ")]) {
    const result = await verifySow(document, kept);
    assert.equal(result.status, "intact", kept);
    assert.equal(result.checkedAgainstKeptCode, true);
  }
  assert.equal((await verifySow(document, "ffff-ffff-ffff")).status, "code_mismatch");
  assert.equal((await verifySow(document, receipt.shortCode.slice(0, 4))).ok, false);
});

test("a file saved with a byte-order mark still verifies", async () => {
  const { document, receipt } = await sealSow("# SOW\n", META);
  assert.equal((await verifySow(`\uFEFF${document}`, receipt.shortCode)).status, "intact");
});
