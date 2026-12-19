import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeScope } from "../packages/scopeguard-rules/scope-rules.js";
import { scanContractClauses } from "../packages/scopeguard-rules/clause-rules.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const packPath = path.resolve(__dirname, "../packages/scopeguard-rules/rule-packs/default-web-dev.json");
const rulePack = JSON.parse(fs.readFileSync(packPath, "utf8"));

test("analyzeScope detects modules, applies high-risk buffer, and flags lowball budget", () => {
  const brief =
    "Need ecommerce cart, auth login, Stripe payments, admin dashboard, and more. Done ASAP with unlimited revisions and pay at the end.";
  const res = analyzeScope(brief, { level: "mid", budgetUsd: 800 }, rulePack);

  assert.ok(res.detectedModules.length >= 4, "Should detect at least 4 modules");
  assert.equal(res.bufferMultiplier, 1.25, "High risk brief should apply 1.25x buffer");
  assert.equal(res.riskLevel, "HIGH");
  assert.ok(res.budgetAssessment.startsWith("Under-scoped / lowball alert"));
  assert.equal(res.recommendedMilestones.length, 3);
  assert.equal(
    res.recommendedMilestones.reduce((s, m) => s + m.sharePct, 0),
    100
  );
});

test("analyzeScope gives healthy verdict for well-scoped brief", () => {
  const brief = "Build a responsive landing page with auth login and Vercel deployment.";
  const res = analyzeScope(brief, { level: "mid", budgetUsd: 3500 }, rulePack);

  assert.equal(res.riskScore, 0);
  assert.equal(res.riskLevel, "LOW");
  assert.equal(res.bufferMultiplier, 1.0);
  assert.ok(res.budgetAssessment.startsWith("Fair range") || res.budgetAssessment.startsWith("Healthy margin"));
});

test("scanContractClauses catches predatory clauses and suggests redlines", () => {
  const contract =
    "Unlimited revisions until client is completely satisfied. All IP vests immediately upon creation. Invoices payable Net 90 days. Terminate at any time without liability upon cancellation.";
  const res = scanContractClauses(contract, rulePack);

  assert.equal(res.riskLevel, "HIGH");
  assert.ok(res.findings.length >= 4);
  for (const f of res.findings) {
    assert.ok(f.redline.length > 20, "Each finding must provide an actionable plain-English redline");
  }
  assert.ok(res.missingProtections.length >= 2);
});

test("scanContractClauses handles empty input cleanly", () => {
  const res = scanContractClauses("", rulePack);
  assert.equal(res.clauseRiskScore, 0);
  assert.equal(res.riskLevel, "NONE");
  assert.equal(res.findings.length, 0);
});

test("All site agent-manifest.json and .hocon files are valid JSON", () => {
  const files = [
    "../sites/scope-desk/agent-manifest.json",
    "../sites/scope-desk/scopeguard_desk.hocon",
    "../sites/rate-benchmarker/agent-manifest.json",
    "../sites/rate-benchmarker/scopeguard_rates.hocon",
    "../sites/clause-guard/agent-manifest.json",
    "../sites/clause-guard/scopeguard_clauses.hocon"
  ];
  for (const rel of files) {
    const parsed = JSON.parse(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
    assert.ok(parsed && typeof parsed === "object", `${rel} must parse to an object`);
  }
});
