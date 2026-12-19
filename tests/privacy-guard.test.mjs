import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeScope } from "../packages/scopeguard-rules/scope-rules.js";
import { scanContractClauses } from "../packages/scopeguard-rules/clause-rules.js";
import {
  buildSanitizedPeerPayload,
  assertNoCanaryLeak,
  redactSensitiveText
} from "../packages/scopeguard-rules/privacy-guard.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packPath = path.resolve(__dirname, "../packages/scopeguard-rules/rule-packs/default-web-dev.json");
const rulePack = JSON.parse(fs.readFileSync(packPath, "utf8"));

test("Scope Desk partner_rules has no stale hotel-booking boilerplate", () => {
  for (const rel of [
    "../sites/scope-desk/scopeguard_desk.hocon",
    "../sites/scope-desk/scopeguard_desk.network.json"
  ]) {
    const parsed = JSON.parse(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
    const partnerRules = parsed.commondefs?.replacement_strings?.partner_rules || "";
    assert.ok(partnerRules.includes("ScopeGuard"), `${rel} should reference ScopeGuard`);
    assert.doesNotMatch(
      partnerRules,
      /booking codes|numbers of people|what is free on a date|when a partner books/i
    );
  }
});

test("Outbound peer payloads block canary NDA secrets, emails, and raw text", () => {
  const canaryTitle = "ACME_NDA_SECRET";
  const canaryEmail = "founder@acme-stealth.example";
  const brief = `Build ecommerce cart, auth login, and Stripe payments for ${canaryTitle}. Contact ${canaryEmail}.`;
  const contract = `Confidential agreement with ${canaryTitle}. Unlimited revisions and invoices Net 90.`;

  const audit = {
    title: canaryTitle,
    brief,
    contractText: contract,
    scope: analyzeScope(brief, { level: "mid", budgetUsd: 1200 }, rulePack),
    clauses: scanContractClauses(contract, rulePack)
  };

  const ratesPayload = buildSanitizedPeerPayload(audit, "scopeguard_rates");
  const clausesPayload = buildSanitizedPeerPayload(audit, "scopeguard_clauses");

  assertNoCanaryLeak(ratesPayload, [canaryTitle, canaryEmail, "1200", "unlimited revisions"]);
  assertNoCanaryLeak(clausesPayload, [canaryTitle, canaryEmail, "1200", "stripe"]);

  assert.throws(
    () => assertNoCanaryLeak({ leak: canaryTitle }, [canaryTitle]),
    /Privacy guard blocked outbound leak/
  );

  const redacted = redactSensitiveText(`Email ${canaryEmail} about ${canaryTitle}`, [canaryTitle]);
  assert.ok(!redacted.includes(canaryTitle));
  assert.ok(!redacted.includes(canaryEmail));
});

test("Scope Desk privacy-guard.js copy matches packages/scopeguard-rules/privacy-guard.js", () => {
  const pkg = fs.readFileSync(path.resolve(__dirname, "../packages/scopeguard-rules/privacy-guard.js"), "utf8");
  const site = fs.readFileSync(path.resolve(__dirname, "../sites/scope-desk/rules/privacy-guard.js"), "utf8");
  assert.equal(site, pkg);
});
