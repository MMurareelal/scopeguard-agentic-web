import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeScope } from "../packages/fairscope-rules/scope-rules.js";
import { scanContractClauses } from "../packages/fairscope-rules/clause-rules.js";
import { findMatch, isNegated } from "../packages/fairscope-rules/text-match.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const rulePack = JSON.parse(
  fs.readFileSync(path.join(root, "packages/fairscope-rules/rule-packs/default-web-dev.json"), "utf8")
);
const moduleIds = (res) => res.detectedModules.map((m) => m.id);
const findingIds = (res) => res.findings.map((f) => f.id);

// --- Whole-word matching -----------------------------------------------------------------

test("keywords inside other words are not detected (ai/maintain, live/deliver)", () => {
  const res = analyzeScope(
    "Please maintain our restaurant site and send a detailed email. Deliver in two weeks.",
    { level: "mid" },
    rulePack
  );
  assert.ok(!moduleIds(res).includes("ai_features"), "'ai' in 'maintain' must not count");
  assert.ok(!moduleIds(res).includes("realtime"), "'live' in 'deliver' must not count");
});

test("other substring traps: api/rapid, store/restore, chat/chatter, cart/cartoon", () => {
  const res = analyzeScope(
    "Rapid restore of a cartoon gallery with lots of chatter on the homepage.",
    { level: "mid" },
    rulePack
  );
  for (const id of ["api_integrations", "ecommerce", "realtime"]) {
    assert.ok(!moduleIds(res).includes(id), `${id} must not be detected`);
  }
  assert.ok(moduleIds(res).includes("landing_ui"), "'homepage' is a real keyword");
});

test("plurals, hyphens and slashes still match", () => {
  const res = analyzeScope(
    "Stripe payments, an e-commerce cart, real-time notifications and CI/CD.",
    { level: "mid" },
    rulePack
  );
  for (const id of ["payments", "ecommerce", "realtime", "deployment_qa"]) {
    assert.ok(moduleIds(res).includes(id), `${id} should be detected`);
  }
});

test("matching is case-insensitive and attaches evidence", () => {
  const res = analyzeScope("Add an AI chatbot to the site.", { level: "mid" }, rulePack);
  const ai = res.detectedModules.find((m) => m.id === "ai_features");
  assert.ok(ai, "AI module detected from uppercase 'AI'");
  assert.match(ai.evidence, /AI chatbot/);
});

// --- Negation ----------------------------------------------------------------------------

test("negated contract clauses are not flagged", () => {
  const res = scanContractClauses(
    "The freelancer shall NOT be required to provide unlimited revisions. Payment is net 15 with a 40% deposit.",
    rulePack
  );
  assert.ok(!findingIds(res).includes("unlimited_revisions_clause"));
});

test("negated scope risks and out-of-scope features are ignored", () => {
  const res = analyzeScope(
    "Build a responsive landing page with login. No unlimited revisions. Not urgent. Out of scope: payments, chat.",
    { level: "mid" },
    rulePack
  );
  assert.equal(res.riskScore, 0);
  assert.ok(!moduleIds(res).includes("payments"));
  assert.ok(!moduleIds(res).includes("realtime"));
  assert.ok(moduleIds(res).includes("auth"));
});

test("negation does not reach across sentences", () => {
  const text = "We do not need a blog. Unlimited revisions are expected.";
  const idx = text.indexOf("Unlimited");
  assert.equal(isNegated(text, idx), false);
  assert.ok(findMatch(text, ["unlimited revisions"]));
});

test("a negated term is skipped but a later live mention still matches", () => {
  const hit = findMatch("No payments in v1. Phase 2 adds payments via Stripe.", ["payment"]);
  assert.ok(hit);
  assert.match(hit.snippet, /Phase 2 adds payments/);
});

test("clauses are still caught when stated plainly", () => {
  const res = scanContractClauses(
    "Unlimited revisions. All IP vests immediately. Net 90. There is no deposit. The client acts in the best interest of the project.",
    rulePack
  );
  assert.deepEqual(
    findingIds(res).sort(),
    ["premature_ip_transfer", "slow_payment_terms", "unlimited_revisions_clause"].sort()
  );
  assert.equal(res.riskLevel, "HIGH");
});

// --- Missing protections -----------------------------------------------------------------

test("'no deposit' and 'best interest' don't count as protections", () => {
  const res = scanContractClauses(
    "There is no deposit. The client acts in the best interest of the project.",
    rulePack
  );
  assert.equal(res.missingProtections.length, 3);
});

test("stated protections are recognised", () => {
  const res = scanContractClauses(
    "40% deposit, change orders billed hourly, overdue invoices pause active work.",
    rulePack
  );
  assert.equal(res.missingProtections.length, 0);
});

// --- Fees and milestones -----------------------------------------------------------------

test("fee band prices both ends at the tier's mid rate and reports a likely fee", () => {
  const res = analyzeScope("Build a responsive landing page with auth login.", { level: "mid" }, rulePack);
  const mid = (rulePack.hourlyRatesUsd.mid.min + rulePack.hourlyRatesUsd.mid.max) / 2;
  assert.equal(res.fairFeeUsd.min, Math.round(res.estimatedHours.min * mid));
  assert.equal(res.fairFeeUsd.max, Math.round(res.estimatedHours.max * mid));
  assert.ok(res.fairFeeUsd.min <= res.fairFeeUsd.likely && res.fairFeeUsd.likely <= res.fairFeeUsd.max);
  const spread = res.fairFeeUsd.max / res.fairFeeUsd.min;
  assert.ok(spread < 2.5, `spread ${spread.toFixed(2)}x should stay under 2.5x`);
});

test("milestones follow a fair budget, and fall back to the likely fee for a lowball budget", () => {
  const brief = "Build a responsive landing page with auth login and Vercel deployment.";
  const fair = analyzeScope(brief, { level: "mid", budgetUsd: 3500 }, rulePack);
  assert.equal(fair.milestoneBasis, "budget");
  assert.equal(fair.recommendedMilestones[0].amountUsd, 1400);

  const lowball = analyzeScope(brief, { level: "mid", budgetUsd: 500 }, rulePack);
  assert.equal(lowball.milestoneBasis, "likely_fee");
  assert.equal(lowball.recommendedMilestones[0].amountUsd, Math.round(lowball.fairFeeUsd.likely * 0.4));
});

// --- Site copies stay in sync ------------------------------------------------------------

test("every site copy of the design system matches packages/fairscope-design", () => {
  const pkg = path.join(root, "packages/fairscope-design");
  for (const site of ["scope-desk", "rate-benchmarker", "clause-guard"]) {
    for (const file of ["fairscope.css", "assistant.css"]) {
      assert.equal(
        fs.readFileSync(path.join(root, "sites", site, file), "utf8"),
        fs.readFileSync(path.join(pkg, file), "utf8"),
        `sites/${site}/${file} is out of date — copy it from packages/fairscope-design/${file}`
      );
    }
    const html = fs.readFileSync(path.join(root, "sites", site, "index.html"), "utf8");
    assert.match(html, /<link rel="stylesheet" href="\.\/fairscope\.css" \/>/, `${site} must load fairscope.css`);
  }
});

test("every site copy of the engine and rule pack matches packages/fairscope-rules", () => {
  const pkg = path.join(root, "packages/fairscope-rules");
  const pairs = [
    ["scope-rules.js", "sites/scope-desk/rules/scope-rules.js"],
    ["clause-rules.js", "sites/scope-desk/rules/clause-rules.js"],
    ["text-match.js", "sites/scope-desk/rules/text-match.js"],
    ["counter-proposal.js", "sites/scope-desk/rules/counter-proposal.js"],
    ["sow-integrity.js", "sites/scope-desk/rules/sow-integrity.js"],
    ["result-codes.js", "sites/scope-desk/rules/result-codes.js"],
    ["fingerprint.js", "sites/scope-desk/rules/fingerprint.js"],
    ["result-v1.schema.json", "sites/scope-desk/rules/result-v1.schema.json"],
    ["referee.js", "sites/scope-desk/rules/referee.js"],
    ["result-codes.js", "sites/clause-guard/rules/result-codes.js"],
    ["privacy-guard.js", "sites/scope-desk/rules/privacy-guard.js"],
    ["rule-packs/default-web-dev.json", "sites/scope-desk/rules/default-web-dev.json"],
    ["rule-packs/default-web-dev.json", "sites/rate-benchmarker/rules/default-web-dev.json"],
    ["scope-rules.js", "sites/rate-benchmarker/rules/scope-rules.js"],
    ["text-match.js", "sites/rate-benchmarker/rules/text-match.js"],
    ["rule-packs/default-web-dev.json", "sites/clause-guard/rules/default-web-dev.json"],
    ["clause-rules.js", "sites/clause-guard/rules/clause-rules.js"],
    ["text-match.js", "sites/clause-guard/rules/text-match.js"]
  ];
  for (const [src, copy] of pairs) {
    assert.equal(
      fs.readFileSync(path.join(root, copy), "utf8"),
      fs.readFileSync(path.join(pkg, src), "utf8"),
      `${copy} is out of date — copy it from packages/fairscope-rules/${src}`
    );
  }
});
