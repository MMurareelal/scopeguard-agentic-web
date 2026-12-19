// Realistic briefs and contracts, written the way clients actually send them. Each case
// lists the modules or clause rules the engine must find, the ones it must not find, and
// the risk level it should give. Added after the Dec 2026 judge review found the engine
// confidently wrong on common briefs (mobile apps, uploads, search, maps, i18n, migration,
// vague briefs) and missing common contract traps.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { analyzeScope } from "../packages/scopeguard-rules/scope-rules.js";
import { scanContractClauses } from "../packages/scopeguard-rules/clause-rules.js";
import { buildCounterProposal, PHASE_PRIORITY } from "../packages/scopeguard-rules/counter-proposal.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pack = JSON.parse(fs.readFileSync(path.join(root, "packages/scopeguard-rules/rule-packs/default-web-dev.json"), "utf8"));

const BRIEFS = [
  {
    name: "cross-platform mobile app",
    brief: "iOS and Android app in React Native",
    has: ["mobile_app"], not: ["general_mvp"], minHours: 60
  },
  {
    name: "marketplace with many features named in plain words",
    brief: "A marketplace where buyers sign in with Google, check out, upload photos of items, search listings, see sellers on a map, and use the site in English and Hindi. Good SEO matters.",
    has: ["auth", "ecommerce", "file_uploads", "search", "maps_location", "seo"], not: ["general_mvp"]
  },
  {
    name: "multi-language with SEO",
    brief: "Company website, multi-language (English, French, German) with proper SEO and a sitemap.",
    has: ["i18n", "seo"], not: ["search"]
  },
  {
    name: "WordPress migration with volume",
    brief: "Migrate our WordPress site to Next.js, about 400 posts.",
    has: ["migration"], not: ["general_mvp"], signals: ["large_volume"], minHours: 28
  },
  {
    name: "vague brief with budget pressure",
    brief: "Something nice. Budget is tight.",
    has: ["general_mvp"], signals: ["unscoped_brief", "budget_pressure"], level: "HIGH"
  },
  {
    name: "one-line idea with no features",
    brief: "I need an app for my business, you decide what works best.",
    signals: ["unscoped_brief"], level: "HIGH"
  },
  {
    name: "Flutter delivery app with live tracking",
    brief: "Flutter app for food delivery: customer login, live order tracking on a map, push notifications and Razorpay payments. Admin panel for restaurants.",
    has: ["mobile_app", "auth", "maps_location", "realtime", "payments", "admin_dashboard"]
  },
  {
    name: "SaaS dashboard with subscriptions",
    brief: "B2B SaaS: sign up, team roles, Stripe subscriptions, analytics dashboard and a REST API with webhooks. Deploy on Vercel.",
    has: ["auth", "payments", "admin_dashboard", "api_integrations", "deployment_qa"], level: "LOW"
  },
  {
    name: "document portal with uploads and search",
    brief: "Client portal where users log in, upload PDF attachments to S3 and search their documents with filters.",
    has: ["auth", "file_uploads", "search"]
  },
  {
    name: "store locator",
    brief: "Add a store locator with Google Maps and nearby stores to our Shopify store.",
    has: ["maps_location", "ecommerce"]
  },
  {
    name: "AI chatbot with CRM",
    brief: "An AI chatbot on our site that answers FAQs with RAG and sends leads to HubSpot.",
    has: ["ai_features", "api_integrations"]
  },
  {
    name: "rush job paid at the end",
    brief: "Landing page and checkout needed ASAP. We pay at the end after launch, unlimited revisions until I love it.",
    has: ["landing_ui", "payments"], signals: ["urgent_timeline", "missing_deposit", "unlimited_revisions"], level: "HIGH"
  },
  {
    name: "product import from spreadsheet",
    brief: "Move from Wix to WooCommerce and import existing 1,200 products with images.",
    has: ["migration", "ecommerce"], signals: ["large_volume"]
  },
  {
    name: "search engine optimisation is not site search",
    brief: "Improve search engine optimization on our marketing homepage: meta tags and structured data.",
    has: ["seo", "landing_ui"], not: ["search"]
  },
  {
    name: "features ruled out stay out",
    brief: "Responsive landing page with login. Not in scope: mobile app, payments, multi-language.",
    has: ["landing_ui", "auth"], not: ["mobile_app", "payments", "i18n"], level: "LOW"
  }
];

for (const c of BRIEFS) {
  test(`brief: ${c.name}`, () => {
    const res = analyzeScope(c.brief, { level: "mid" }, pack);
    const ids = res.detectedModules.map((m) => m.id);
    const signals = res.riskSignals.map((s) => s.id);
    for (const id of c.has || []) assert.ok(ids.includes(id), `expected module ${id}, got ${ids.join(", ")}`);
    for (const id of c.not || []) assert.ok(!ids.includes(id), `did not expect module ${id}, got ${ids.join(", ")}`);
    for (const id of c.signals || []) assert.ok(signals.includes(id), `expected signal ${id}, got ${signals.join(", ")}`);
    if (c.level) assert.equal(res.riskLevel, c.level);
    if (c.minHours) assert.ok(res.estimatedHours.min >= c.minHours, `min hours ${res.estimatedHours.min} < ${c.minHours}`);
  });
}

const CONTRACTS = [
  {
    name: "uncapped indemnity, IP grab on pre-existing tools, auto-renewal",
    text: "Contractor shall indemnify Client against any and all claims arising from the work. Client owns all pre-existing tools, libraries and code used by Contractor. This agreement renews automatically for successive one-year terms.",
    has: ["uncapped_indemnity", "pre_existing_ip_claim", "auto_renewal"], level: "HIGH"
  },
  {
    name: "pay-when-paid with payment terms in words",
    text: "Contractor will be paid only when the Client is paid by its customer. Invoices are payable within ninety (90) days.",
    has: ["pay_when_paid", "slow_payment_terms"], level: "HIGH"
  },
  {
    name: "Net sixty in words",
    text: "Payment is due Net sixty from the invoice date. A 40% deposit is due before work starts.",
    has: ["slow_payment_terms"]
  },
  {
    name: "late penalties and unpaid rejection",
    text: "Liquidated damages of 2% per day of delay apply. Client may reject any deliverable without payment.",
    has: ["late_delivery_penalty", "rejection_without_payment"], level: "HIGH"
  },
  {
    name: "fixed price no matter what changes",
    text: "The fixed price of $3,000 applies regardless of any changes requested during the project. Contractor may not display the work in any portfolio.",
    has: ["fixed_price_any_change", "portfolio_ban"]
  },
  {
    name: "no traps but no protections either is not LOW",
    text: "Contractor will build the website described in the attached brief. Client will review the work and provide feedback.",
    has: [], level: "MEDIUM"
  },
  {
    name: "fair contract stays LOW",
    text: "Client pays a 40% deposit, 30% at the staging demo and 30% on delivery. Out-of-scope requests are handled as written change orders. Overdue invoices incur a 1.5% monthly late fee and pause active work. Contractor keeps its pre-existing tools and grants Client a licence to use them. Each party's liability is capped at the fees paid.",
    has: [], not: ["pre_existing_ip_claim", "uncapped_indemnity"], level: "LOW"
  },
  {
    name: "a renewal ruled out is not flagged",
    text: "This agreement does not renew automatically. 40% deposit, change orders in writing, late fees after 14 days.",
    not: ["auto_renewal"], level: "LOW"
  }
];

for (const c of CONTRACTS) {
  test(`contract: ${c.name}`, () => {
    const res = scanContractClauses(c.text, pack);
    const ids = res.findings.map((f) => f.id);
    for (const id of c.has || []) assert.ok(ids.includes(id), `expected ${id}, got ${ids.join(", ") || "none"}`);
    for (const id of c.not || []) assert.ok(!ids.includes(id), `did not expect ${id}`);
    if (c.has && c.has.length === 0 && c.level === "LOW") assert.equal(ids.length, 0, `expected no findings, got ${ids.join(", ")}`);
    if (c.level) assert.equal(res.riskLevel, c.level);
  });
}

test("the rule pack has at least 14 clause rules, each with a redline", () => {
  assert.ok(pack.clauseRules.length >= 14);
  for (const rule of pack.clauseRules) assert.ok(rule.redline.length > 40, `${rule.id} needs a redline`);
  assert.equal(new Set(pack.clauseRules.map((r) => r.id)).size, pack.clauseRules.length);
});

test("every feature module has a place in the phased counter-proposal", () => {
  for (const mod of pack.featureModules) {
    if (mod.id === "deployment_qa") continue;
    assert.ok(PHASE_PRIORITY.includes(mod.id), `${mod.id} is missing from PHASE_PRIORITY`);
  }
});

test("a mobile app brief is phased with the app itself first", () => {
  const scope = analyzeScope("React Native app with login, Stripe subscriptions, chat and an admin dashboard.", { level: "mid", budgetUsd: 3000 }, pack);
  const proposal = buildCounterProposal({ scope, clauses: scanContractClauses("", pack) });
  assert.ok(proposal.ok);
  assert.equal(proposal.phases[0].modules[0], "Mobile App (iOS / Android)");
});
