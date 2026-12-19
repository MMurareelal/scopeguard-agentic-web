// Grill tests for Scope Desk's brief audit: briefs written the way clients write them,
// checked against what the README and Devpost draft promise (feature modules, hours and
// fee bands, the vague-brief flag, "Found in" evidence, 40/30/30 milestones, USD/INR).
// Added Dec 2026 after a round of real-world briefs found negation leaks, false matches
// on everyday words and missed mobile and rush wording.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { analyzeScope, combineRisk, splitMilestones } from "../packages/scopeguard-rules/scope-rules.js";
import { scanContractClauses } from "../packages/scopeguard-rules/clause-rules.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pack = JSON.parse(fs.readFileSync(path.join(root, "packages/scopeguard-rules/rule-packs/default-web-dev.json"), "utf8"));

const audit = (brief, opts = {}) => analyzeScope(brief, { level: "mid", ...opts }, pack);
const ids = (res) => res.detectedModules.map((m) => m.id);
const signals = (res) => res.riskSignals.map((s) => s.id);

function check(c) {
  const res = audit(c.brief);
  for (const id of c.has || []) assert.ok(ids(res).includes(id), `${c.brief} -> expected module ${id}, got ${ids(res)}`);
  for (const id of c.not || []) assert.ok(!ids(res).includes(id), `${c.brief} -> unexpected module ${id}`);
  for (const id of c.signals || []) assert.ok(signals(res).includes(id), `${c.brief} -> expected signal ${id}, got ${signals(res)}`);
  for (const id of c.noSignals || []) assert.ok(!signals(res).includes(id), `${c.brief} -> unexpected signal ${id}`);
}

const NEGATION = [
  { brief: "No rush, but we need payments and login.", has: ["payments", "auth"], noSignals: ["urgent_timeline"] },
  { brief: "No deadline, but we need checkout and login.", has: ["payments", "auth"] },
  { brief: "We need not only a login but also payments.", has: ["auth", "payments"] },
  { brief: "Landing page with login. Payments are not needed for now. A mobile app is not required.", has: ["landing_ui", "auth"], not: ["payments", "mobile_app"] },
  { brief: "Landing page. Payments aren't needed.", not: ["payments"] },
  {
    brief: "Landing page with login. Out of scope: mobile app, payments, multi-language, admin dashboard, AI chatbot, maps, SEO.",
    has: ["landing_ui", "auth"], not: ["mobile_app", "payments", "i18n", "admin_dashboard", "ai_features", "maps_location", "seo"]
  },
  { brief: "Login is needed.", has: ["auth"] }
];

const EVERYDAY_WORDS = [
  { brief: "Portfolio site for my photography. It should go live by March.", has: ["landing_ui"], not: ["realtime"] },
  { brief: "Landing page and login, live in 2 weeks.", not: ["realtime"], noSignals: ["urgent_timeline"] },
  { brief: "Website for a real estate agent with property listings.", not: ["ai_features"] },
  { brief: "Let's map out the requirements, then build a landing page.", not: ["maps_location"] },
  { brief: "Simple admin dashboard. We store customer records in Postgres.", not: ["ecommerce"] },
  { brief: "Marketing site for a solar panel installer.", not: ["admin_dashboard"] },
  { brief: "Landing page copy should match our brand voice.", not: ["ai_features"] },
  { brief: "Booking site. 40% upfront payment, rest on delivery.", not: ["payments"] },
  { brief: "Landing page. Payment upon completion.", not: ["payments"], signals: ["missing_deposit"] }
];

const STILL_FOUND = [
  { brief: "Delivery app with live order tracking on Android.", has: ["realtime", "mobile_app"] },
  { brief: "Add live chat to our site.", has: ["realtime"] },
  { brief: "Build our online store with 30 products.", has: ["ecommerce"] },
  { brief: "Shop with Stripe payments.", has: ["payments"] },
  { brief: "A payments page for our gym.", has: ["payments"] },
  { brief: "An AI agent that answers support tickets.", has: ["ai_features"] },
  { brief: "A voice assistant for restaurant orders.", has: ["ai_features"] },
  { brief: "Show our branches on a map.", has: ["maps_location"] }
];

const PLAIN_WORDING = [
  { brief: "An iPhone app for booking yoga classes.", has: ["mobile_app"], not: ["general_mvp"] },
  { brief: "Mobile application for our gym members.", has: ["mobile_app"], not: ["general_mvp"] },
  { brief: "Redesign our WordPress site, 12 pages, new theme.", has: ["landing_ui"], noSignals: ["unscoped_brief"] },
  { brief: "Internal timesheet tool for 20 staff to log hours.", has: ["database_crud"], noSignals: ["unscoped_brief"] },
  { brief: "Landing page needed as soon as possible.", signals: ["urgent_timeline"] },
  { brief: "Landing page by tomorrow.", signals: ["urgent_timeline"] },
  { brief: "Landing page in 2 days.", signals: ["urgent_timeline"] },
  { brief: "Dashboard for 10k users.", signals: ["large_volume"] },
  { brief: "Landing page with unlimited changes.", signals: ["unlimited_revisions"] },
  { brief: "Landing page. We will pay after delivery.", signals: ["missing_deposit"] },
  { brief: "Build an Instagram clone with login.", signals: ["vague_scope"] },
  { brief: "A marketplace like Airbnb with login.", signals: ["vague_scope"] },
  { brief: "Landing page. 40% upfront, 30% at demo, 30% payment on delivery.", noSignals: ["missing_deposit"] }
];

for (const [group, cases] of Object.entries({ NEGATION, EVERYDAY_WORDS, STILL_FOUND, PLAIN_WORDING })) {
  for (const c of cases) {
    test(`${group.toLowerCase().replace("_", " ")}: ${c.brief}`, () => check(c));
  }
}

test("every detected module shows the words it was found in, including pattern-only matches", () => {
  for (const brief of ["Users can search products.", "A payments page for our gym.", "Show our branches on a map.", "Build our online store."]) {
    const res = audit(brief);
    for (const m of res.detectedModules) {
      assert.ok(m.evidence, `${m.id} has no evidence for: ${brief}`);
      for (const kw of m.matchedKeywords) {
        assert.doesNotMatch(kw, /[()?\\[\]]/, `${m.id} reports regex source "${kw}" instead of the matched words`);
      }
    }
  }
});

test("the rule pack has the 17 feature modules the Devpost draft promises", () => {
  assert.equal(pack.featureModules.length, 17);
  assert.equal(new Set(pack.featureModules.map((m) => m.id)).size, 17);
});

test("the video's risky brief flags the rush, pay-at-the-end terms and five risky clauses", () => {
  const app = fs.readFileSync(path.join(root, "sites/scope-desk/app.js"), "utf8");
  const brief = app.match(/risky:[\s\S]*?brief:\s*"([^"]+)"/)[1];
  const contract = app.match(/risky:[\s\S]*?contractText:\s*"([^"]+)"/)[1];
  const res = audit(brief, { budgetUsd: 800 });
  assert.ok(signals(res).includes("urgent_timeline"));
  assert.ok(signals(res).includes("missing_deposit"));
  assert.match(res.budgetAssessment, /lowball/i);
  assert.equal(scanContractClauses(contract, pack).findings.length, 5);
});

test("milestones always add up to their basis", () => {
  for (const amount of [1, 7, 99, 1001, 1005, 2665, 12155, 999999]) {
    const parts = splitMilestones(amount);
    assert.deepEqual(parts.map((p) => p.sharePct), [40, 30, 30]);
    assert.equal(parts.reduce((a, p) => a + p.amountUsd, 0), amount, `split of ${amount}`);
  }
  const res = audit("Landing page", { budgetUsd: 1001 });
  assert.equal(res.recommendedMilestones.reduce((a, m) => a + m.amountUsd, 0), 1001);
});

test("a budget with no brief is not reported as 'no budget entered'", () => {
  const res = audit("", { budgetUsd: 500 });
  assert.doesNotMatch(res.budgetAssessment, /No target budget entered/);
  assert.match(res.budgetAssessment, /\$500/);
});

test("a $0 budget is an offer of free work, not a missing budget", () => {
  const res = audit("Landing page with login", { budgetUsd: 0 });
  assert.equal(res.budgetUsd, 0);
  assert.match(res.budgetAssessment, /lowball/i);
  assert.equal(res.milestoneBasis, "likely_fee");
  for (const missing of [undefined, null, "", -5, "abc"]) {
    assert.equal(audit("Landing page", { budgetUsd: missing }).budgetUsd, null, `budgetUsd ${missing}`);
  }
});

test("a budget far above the fair range is flagged for a check, not just called healthy", () => {
  const huge = audit("Landing page", { budgetUsd: 1000000 });
  assert.match(huge.budgetAssessment, /Check this figure/);
  const generous = audit("Landing page", { budgetUsd: 2000 });
  assert.match(generous.budgetAssessment, /Healthy margin/);
});

test("an empty contract box doesn't halve the brief's risk", () => {
  const res = audit("I need an app for my business, you decide what works best. Budget is tight.");
  assert.equal(res.riskLevel, "HIGH");
  assert.deepEqual(combineRisk(res.riskScore, 0, false), { score: res.riskScore, level: "HIGH" });
  assert.deepEqual(combineRisk(72, 30, true), { score: 51, level: "HIGH" });
  assert.deepEqual(combineRisk(0, 0, false), { score: 0, level: "LOW" });
});

test("INR figures are the USD figures at the rate in use, visitor's or default", () => {
  for (const usdToInr of [undefined, 83.25, 0.5, 5000]) {
    const res = audit("Landing page with login and Stripe checkout", { usdToInr });
    const rate = res.usdToInr;
    assert.equal(res.exchangeRate.source, usdToInr === 83.25 ? "visitor" : "rule_pack");
    for (const k of ["min", "likely", "max"]) {
      assert.equal(res.fairFeeInr[k], Math.round(res.fairFeeUsd[k] * rate));
    }
  }
});

test("fee bands follow the tier: junior < mid < senior, and likely sits inside the band", () => {
  const brief = "Responsive landing page, login, Stripe subscription billing and an admin dashboard.";
  const fees = ["junior", "mid", "senior"].map((level) => analyzeScope(brief, { level }, pack).fairFeeUsd);
  for (const f of fees) assert.ok(f.min <= f.likely && f.likely <= f.max);
  assert.ok(fees[0].likely < fees[1].likely && fees[1].likely < fees[2].likely);
});

test("odd input doesn't crash and very long briefs stay fast", () => {
  for (const brief of ["", "   ", "🚀🔥💯", "<script>alert(1)</script> landing", "landing\u0000page login\u200b checkout", "मुझे वेबसाइट चाहिए"]) {
    const res = audit(brief);
    assert.ok(Number.isFinite(res.fairFeeUsd.likely));
  }
  const started = performance.now();
  audit("Landing page with login and payments, no rush but needed soon. ".repeat(5000));
  assert.ok(performance.now() - started < 3000, "a 300k-character brief took over 3 s");
});
