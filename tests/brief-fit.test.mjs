// Briefs Fairscope can't price, or can only partly read: work that isn't a web or app build
// (a logo, a video, bookkeeping), briefs not in English, and likely misspellings. Each must
// say so plainly instead of pricing the brief as a basic web project. Also the warning for
// a USD to INR rate outside 1-1000, and where the assistant sits on Scope Desk's page.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { analyzeScope, detectBriefLanguage, resolveExchangeRate } from "../packages/fairscope-rules/scope-rules.js";
import { buildCounterProposal } from "../packages/fairscope-rules/counter-proposal.js";
import { draftCounterProposal, estimateScope } from "../sites/scope-desk/scope-service.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pack = JSON.parse(fs.readFileSync(path.join(root, "packages/fairscope-rules/rule-packs/default-web-dev.json"), "utf8"));
const fit = (brief) => analyzeScope(brief, { level: "mid" }, pack).briefFit;

// The two demo presets on Scope Desk, word for word. The video script relies on their numbers.
const RISKY =
  "Need a simple app just like the big online stores with ecommerce cart, auth login, Stripe payments, admin dashboard, AI chatbot, and more. Must be done ASAP this week with unlimited revisions and pay at the end after launch.";
const CLEAN =
  "Build a responsive landing page, auth login with roles, PostgreSQL database CRUD backend, Stripe subscription billing, and Vercel deployment with QA testing.";

// --- Work that isn't a web or app build -----------------------------------------------------

const NOT_WEB = [
  "Design a logo and business cards for my bakery.",
  "Design a new logo for our coffee brand.",
  "Logo redesign and brand guidelines",
  "Edit 10 YouTube videos for my channel",
  "Write 10 SEO blog posts for our marketing",
  "Bookkeeping and invoice reconciliation in QuickBooks",
  "Translate our 50-page user manual into French",
  "Need help with our Instagram posts and Facebook ads for the next month.",
  "Create a pitch deck for our seed round.",
  "Help me write a resume and cover letter for software jobs.",
];

for (const brief of NOT_WEB) {
  test(`not web work, so not priced: ${brief}`, () => {
    const result = fit(brief);
    assert.equal(result.status, "not_priced");
    assert.equal(result.priced, false);
    assert.match(result.reason, /isn't a web or app build/);
  });
}

test("a web build that also asks for a logo is priced, with a note that the logo isn't", () => {
  const result = fit("I need a website and a logo design for my bakery.");
  assert.equal(result.priced, true);
  assert.equal(result.status, "low_confidence");
  assert.match(result.notes.join(" "), /“logo design” isn't web work/);
});

const WEB = [
  "Portfolio site for my photography. It should go live by March.",
  "Portfolio website to show my illustrations, with a contact form.",
  "Website for a wedding photographer with a gallery and inquiry form.",
  "A frequent flyer rewards portal for our travel agency members.",
  "We need a job board where companies post listings and candidates apply with a resume upload.",
  "Migrate our blog from Wix to Webflow, about 200 posts.",
  "Landing page for our podcast with an embedded player and newsletter signup.",
  "Fix bugs on our WordPress site and speed up page loads.",
  "A logo and a full website with online booking for my yoga studio.",
  RISKY,
  CLEAN,
];

for (const brief of WEB) {
  test(`web work stays priced with nothing flagged: ${brief.slice(0, 60)}`, () => {
    const result = fit(brief);
    assert.equal(result.status, "ok", JSON.stringify(result));
  });
}

// --- Briefs not in English -----------------------------------------------------------------

test("a brief in another language with no English feature words is not priced", () => {
  for (const brief of [
    "Necesito una página web para mi restaurante con reservas y pagos en línea.",
    "Nous avons besoin d'un site pour notre boulangerie avec une boutique en ligne.",
    "मुझे एक वेबसाइट चाहिए जिसमें लॉगिन और पेमेंट हो",
  ]) {
    const result = fit(brief);
    assert.equal(result.status, "not_priced", brief);
    assert.equal(result.language, "other", brief);
    assert.match(result.reason, /read English only/);
  }
});

test("a brief in another language with some English tech words is priced with a warning", () => {
  for (const brief of [
    "Necesito una tienda con Stripe y login para nuestro negocio.",
    "Mujhe ek website chahiye jisme login aur payment ho",
  ]) {
    const result = fit(brief);
    assert.equal(result.status, "low_confidence", brief);
    assert.match(result.notes.join(" "), /only the English feature words in it were read/);
  }
});

test("an English brief that quotes another language stays English", () => {
  assert.equal(detectBriefLanguage("A website in English and Spanish; Spanish tagline: La mejor tienda del barrio").english, true);
  assert.equal(fit("Company website, multi-language (English, French, German) with proper SEO and a sitemap.").status, "ok");
});

// --- Likely misspellings --------------------------------------------------------------------

test("misspelt feature words are named, not silently priced as a basic web project", () => {
  const result = fit("I ned a websit with logn and paymnt opton and a dashbaord");
  assert.equal(result.status, "low_confidence");
  assert.deepEqual(result.likelyTypos.map((t) => [t.word, t.likely]), [["logn", "login"], ["paymnt", "payment"], ["dashbaord", "dashboard"]]);
  assert.match(result.notes.join(" "), /Possible misspellings/);
});

test("real words next to a keyword, plurals and features already found aren't called misspellings", () => {
  for (const brief of [
    "Strip the old CSS and redo the homepage.",
    "A listing page and a notification bell, with Stripe checkout.",
    "Email the team when the farmer's market listings change.",
    "Stripe payments, and a payment receipt page.",
  ]) {
    assert.deepEqual(fit(brief).likelyTypos, [], brief);
  }
});

// --- What consumers do with a brief that isn't priced -----------------------------------------

test("the demo presets' numbers are unchanged", () => {
  const risky = analyzeScope(RISKY, { level: "mid", budgetUsd: 800 }, pack);
  const clean = analyzeScope(CLEAN, { level: "mid", budgetUsd: 6500 }, pack);
  assert.deepEqual(risky.fairFeeUsd, { min: 7475, max: 16770, likely: 12155 });
  assert.deepEqual(clean.fairFeeUsd, { min: 3900, max: 8320, likely: 6110 });
});

test("a brief that isn't priced gets no counter-proposal and no estimate from the service", () => {
  const brief = "Design a logo and business cards for my bakery.";
  const scope = analyzeScope(brief, { budgetUsd: 300 }, pack);
  assert.match(scope.budgetAssessment, /^Not priced:/);
  const proposal = buildCounterProposal({ scope, clauses: null });
  assert.equal(proposal.ok, false);
  assert.match(proposal.reason, /isn't a web or app build/);

  const estimate = estimateScope(pack, { brief });
  assert.equal(estimate.ok, false);
  assert.equal(estimate.fairFeeUsd, undefined);
  assert.equal(estimate.briefFit.status, "not_priced");
  assert.equal(draftCounterProposal(pack, { brief, budgetUsd: 300 }).ok, false);
});

test("the service passes on a partial read with the estimate", () => {
  const estimate = estimateScope(pack, { brief: "I need a website and a logo design for my bakery." });
  assert.equal(estimate.ok, true);
  assert.equal(estimate.briefFit.status, "low_confidence");
});

// --- Exchange rate ----------------------------------------------------------------------------

test("a rate outside 1-1000 falls back to the default with a warning that names it", () => {
  for (const typo of [0, 0.5, 5000, -3]) {
    const fx = resolveExchangeRate(typo, pack);
    assert.equal(fx.source, "rule_pack");
    assert.equal(fx.rejectedRate, typo);
    assert.match(fx.warning, new RegExp(`₹${typo} per USD isn't a rate between 1 and 1000`));
  }
  const ok = resolveExchangeRate(83, pack);
  assert.equal(ok.warning, undefined);
  assert.equal(resolveExchangeRate(undefined, pack).warning, undefined);
  assert.equal(resolveExchangeRate("", pack).warning, undefined);
  assert.ok(estimateScope(pack, { brief: CLEAN, usdToInr: 5000 }).exchangeRate.warning);
});

test("Scope Desk shows the rate warning on the field itself", () => {
  const app = fs.readFileSync(path.join(root, "sites/scope-desk/app.js"), "utf8");
  assert.match(app, /showRateWarning\(audit\.scope\.exchangeRate\.warning/);
  assert.match(app, /el\("usd-to-inr"\)\.addEventListener\("input"/);
  assert.match(app, /el\("usd-to-inr-hint"\)/);
});

// --- Assistant placement --------------------------------------------------------------------

test("Scope Desk splits its tools into three views, with the assistant under all of them", () => {
  const html = fs.readFileSync(path.join(root, "sites/scope-desk/index.html"), "utf8");
  const at = (id) => html.indexOf(`id="${id}"`);
  // Check a deal: the audit, then the reply it leads to.
  assert.ok(at("check") < at("brief-heading"));
  assert.ok(at("results-heading") < at("counter-section"));
  assert.ok(at("counter-section") < at("negotiate"));
  assert.ok(at("negotiate") < at("referee-section") && at("referee-section") < at("after-signing"));
  assert.ok(at("after-signing") < at("verify-section"));
  // The official page check must see the chat on load, so no view may hold it.
  assert.ok(at("verify-section") < at("assistant-section"));
  assert.match(html, /<\/div>\s*<section class="card page-section assistant" id="assistant-section"/);
  assert.doesNotMatch(html, /<div id="check"[^>]*hidden/);
  for (const id of ["negotiate", "after-signing"]) assert.match(html, new RegExp(`<div id="${id}" data-view="[^"]+" hidden>`));
  for (const [, id] of html.matchAll(/href="#([a-z-]+)"/g)) assert.ok(at(id) > 0, `#${id} is on the page`);
  assert.doesNotMatch(html, /\bstep 0\d|section-head__step/, "the views have names, not step numbers");
  assert.match(html, /href="#assistant-heading">Ask the assistant</, "the hero links to the assistant");
});
