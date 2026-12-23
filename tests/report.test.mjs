// The words Scope Desk's report opens with: the verdict and its reasons for every budget
// outcome, always in step with the verdict agents get.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { analyzeScope } from "../packages/fairscope-rules/scope-rules.js";
import { scanContractClauses } from "../packages/fairscope-rules/clause-rules.js";
import { clauseFindings, scopeFindings, verdictFor } from "../packages/fairscope-rules/result-codes.js";
import { priceChange, reportLead } from "../sites/scope-desk/report.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const pack = JSON.parse(read("packages/fairscope-rules/rule-packs/default-web-dev.json"));
const app = read("sites/scope-desk/app.js");
const preset = (name, field) => app.match(new RegExp(`${name}: \\{[\\s\\S]*?${field}:\\s*"([^"]+)"`))[1];
const CLEAN = preset("clean", "brief");
const CLEAN_CONTRACT = preset("clean", "contractText");
const RISKY_CONTRACT = preset("risky", "contractText");

/** The audit app.js builds from the page's fields. */
function audit(brief, budgetUsd, contractText = "") {
  const scope = analyzeScope(brief, { level: "mid", budgetUsd }, pack);
  const clauses = scanContractClauses(contractText, pack);
  const verdict = verdictFor([...scopeFindings(scope), ...(contractText.trim() ? clauseFindings(clauses) : [])]);
  return { scope, clauses, contractText, verdict };
}

test("the risky example opens with the verdict, the price gap and what is wrong", () => {
  const a = audit(preset("risky", "brief"), 800, RISKY_CONTRACT);
  assert.deepEqual(reportLead(a), {
    headline: "Don't accept this as it stands.",
    lead: "$800 is far below the fair range of $7,475–$16,770. The contract has 5 clauses to change and 3 protections missing. The brief has 4 risky points to settle.",
  });
  assert.equal(priceChange(a.scope).title, "Raise the price to $7,475 or more, or cut the scope");
});

test("the clean example is fair as written, with nothing to change", () => {
  const a = audit(CLEAN, 6500, CLEAN_CONTRACT);
  assert.deepEqual(reportLead(a), {
    headline: "This offer is fair as written.",
    lead: "$6,500 is inside the fair range of $3,900–$8,320. The contract has no clauses to change.",
  });
  assert.equal(priceChange(a.scope), null);
});

test("every budget outcome has its own sentence, and a headline that agrees with the verdict", () => {
  for (const [budget, status, recommendation, headline, lead, changes] of [
    [null, "none", "accept", "Quote about $6,110.", /^No budget was given\. A fair fee for this work is \$3,900–\$8,320\./, false],
    [0, "lowball", "decline", "Don't accept this as it stands.", /^\$0 is far below/, true],
    [2000, "lowball", "decline", "Don't accept this as it stands.", /^\$2,000 is far below/, true],
    [3500, "tight", "negotiate", "Negotiate before you sign.", /^\$3,500 is below the fair range/, true],
    [9000, "above", "accept", "Nothing found so far blocks this offer.", /^\$9,000 is above the fair range/, false],
    [100000, "check", "negotiate", "Negotiate before you sign.", /more than three times the top .* check the figure\./, true],
  ]) {
    const a = audit(CLEAN, budget);
    assert.equal(a.scope.budgetStatus, status, `$${budget}`);
    assert.equal(a.verdict.recommendation, recommendation, `$${budget}`);
    const said = reportLead(a);
    assert.equal(said.headline, headline, `$${budget}`);
    assert.match(said.lead, lead);
    assert.match(said.lead, /Paste the contract to have its clauses checked too\./);
    assert.equal(Boolean(priceChange(a.scope)), changes, `$${budget}`);
  }
});

test("an offer is only called fair when the contract was checked and has nothing to flag", () => {
  assert.equal(reportLead(audit(CLEAN, 6500)).headline, "Nothing found so far blocks this offer.");
  const minor = audit(CLEAN, 6500, `${CLEAN_CONTRACT} Contractor may not display the work in a portfolio.`);
  assert.deepEqual(minor.clauses.findings.map((f) => f.severity), ["low"]);
  assert.equal(minor.verdict.recommendation, "accept");
  assert.equal(reportLead(minor).headline, "Nothing found so far blocks this offer.");
  assert.match(reportLead(minor).lead, /1 minor clause to consider\./);
});

test("a brief that is empty or not priced says so instead of giving a price", () => {
  const empty = reportLead(audit("", null));
  assert.equal(empty.headline, "Add a brief to get a fair fee.");
  assert.doesNotMatch(empty.lead, /\$/);
  const logo = audit("I need a logo design and business cards for my new cafe.", 500);
  assert.equal(logo.scope.briefFit.priced, false);
  assert.deepEqual(reportLead(logo), { headline: "This brief can't be priced yet.", lead: logo.scope.briefFit.reason });
});

test("the report leads with the answer, then the marked-up contract and the reply; codes fold away and locking is last", () => {
  const html = read("sites/scope-desk/index.html");
  const order = ["results-heading", "answer-lead", "kpi-fee-usd", "changes-list", "reply-from-report", "contract-section", "counter-section", "details-section", "verdict-codes", "lock-scope-btn", "negotiate"];
  const at = order.map((id) => html.indexOf(`id="${id}"`));
  assert.ok(at.every((n) => n > 0), String(at));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  assert.match(html, /<summary>For agents: verdict and reason codes<\/summary>/);
});
