import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { analyzeScope, resolveExchangeRate } from "../packages/scopeguard-rules/scope-rules.js";
import { provenanceSummary, rateTiers } from "../sites/rate-benchmarker/rate-facts.js";
import { estimateScope } from "../sites/scope-desk/scope-service.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pack = JSON.parse(fs.readFileSync(path.join(root, "packages/scopeguard-rules/rule-packs/default-web-dev.json"), "utf8"));
const BRIEF = "Build a responsive landing page, auth login with roles, and Stripe subscription billing.";
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

test("every kind of number in the rule pack says when it was set, how, and from which sources", () => {
  assert.match(pack.provenance.updated, ISO_DATE);
  for (const key of ["hourlyRatesUsd", "featureModules", "currency"]) {
    const section = pack.provenance[key];
    assert.ok(section, `provenance.${key} is missing`);
    assert.match(section.asOf, ISO_DATE, `provenance.${key}.asOf must be a YYYY-MM-DD date`);
    assert.ok(section.basis && section.basis.length > 20, `provenance.${key}.basis must say how the numbers were set`);
    assert.ok(Array.isArray(section.sources), `provenance.${key}.sources must be a list`);
    for (const src of section.sources) {
      assert.ok(src.title, `a source in provenance.${key} has no title`);
      assert.match(src.url, /^https:\/\//, `a source in provenance.${key} needs an https URL`);
      assert.match(src.accessed, ISO_DATE, `a source in provenance.${key} needs an accessed date`);
    }
    // A section with no sources must not claim to be survey data.
    if (section.sources.length === 0) {
      assert.match(section.basis, /estimate|not recorded/i, `provenance.${key} has no sources, so its basis must say it is an estimate`);
    }
  }
});

test("the Rate Desk reports provenance and flags unsourced numbers as estimates", () => {
  const facts = rateTiers(pack);
  assert.equal(facts.usdToInrAsOf, pack.provenance.currency.asOf);
  const prov = provenanceSummary(pack);
  assert.deepEqual(facts.provenance, prov);
  for (const key of ["rates", "moduleHours", "exchangeRate"]) {
    assert.equal(prov[key].estimate, prov[key].sources.length === 0);
  }
  const sourced = provenanceSummary({
    provenance: { hourlyRatesUsd: { asOf: "2026-12-19", basis: "Survey.", sources: [{ title: "S", url: "https://example.org", accessed: "2026-12-19" }] } }
  });
  assert.equal(sourced.rates.estimate, false);
  assert.equal(sourced.moduleHours.estimate, true);
  assert.equal(sourced.moduleHours.basis, "Not recorded.");
});

test("a visitor's exchange rate replaces the default, and a typo falls back to it", () => {
  const def = resolveExchangeRate(undefined, pack);
  assert.equal(def.source, "rule_pack");
  assert.equal(def.usdToInr, pack.currency.usdToInr);
  assert.equal(def.asOf, pack.provenance.currency.asOf);
  const mine = resolveExchangeRate(88.5, pack);
  assert.deepEqual([mine.source, mine.usdToInr, mine.asOf], ["visitor", 88.5, null]);
  for (const typo of [0, -3, 0.5, 5000, "abc", "", null, NaN]) {
    assert.equal(resolveExchangeRate(typo, pack).source, "rule_pack", `${typo} should fall back to the default`);
  }
});

test("INR figures follow the visitor's rate and USD figures do not change", () => {
  const base = analyzeScope(BRIEF, { level: "mid" }, pack);
  const mine = analyzeScope(BRIEF, { level: "mid", usdToInr: 80 }, pack);
  assert.deepEqual(mine.fairFeeUsd, base.fairFeeUsd);
  assert.equal(mine.usdToInr, 80);
  assert.equal(mine.fairFeeInr.likely, Math.round(mine.fairFeeUsd.likely * 80));
  assert.equal(mine.exchangeRate.source, "visitor");
  assert.equal(base.exchangeRate.source, "rule_pack");
});

test("estimate_scope passes the caller's exchange rate through", () => {
  const result = estimateScope(pack, { brief: BRIEF, usdToInr: 83 });
  assert.equal(result.usdToInr, 83);
  assert.equal(result.exchangeRate.source, "visitor");
  assert.equal(estimateScope(pack, { brief: BRIEF }).exchangeRate.source, "rule_pack");
});
