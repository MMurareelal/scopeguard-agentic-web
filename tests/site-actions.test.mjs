import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { analyzeScope, BUFFER_RULES, MILESTONE_SPLIT } from "../packages/scopeguard-rules/scope-rules.js";
import { rateTiers } from "../sites/rate-benchmarker/rate-facts.js";
import { clauseCatalog, scanContract as clauseGuardScan, MAX_CONTRACT_CHARS } from "../sites/clause-guard/clause-facts.js";
import { estimateScope, scanContract as deskScan, MAX_BRIEF_CHARS } from "../sites/scope-desk/scope-service.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pack = JSON.parse(fs.readFileSync(path.join(root, "packages/scopeguard-rules/rule-packs/default-web-dev.json"), "utf8"));

const SITES = [
  { dir: "scope-desk", network: "scopeguard_desk" },
  { dir: "rate-benchmarker", network: "scopeguard_rates" },
  { dir: "clause-guard", network: "scopeguard_clauses" },
];

/** Collect what a site's actions module registers. */
async function registered(file) {
  const list = [];
  const mod = await import(pathToFileURL(file).href);
  mod.registerActions({ register: (definition) => list.push(definition) });
  return list;
}

// --- Rate Desk -------------------------------------------------------------------------

test("Rate Desk publishes the same tiers, buffers and milestones the estimate uses", () => {
  const facts = rateTiers(pack);
  assert.equal(facts.rulePackId, pack.id);
  for (const [level, band] of Object.entries(pack.hourlyRatesUsd)) {
    assert.equal(facts.hourlyRateTiers[level].usdMin, band.min);
    assert.equal(facts.hourlyRateTiers[level].usdMax, band.max);
    assert.equal(facts.hourlyRateTiers[level].usdMid, (band.min + band.max) / 2);
  }
  assert.deepEqual(facts.effortBuffers, BUFFER_RULES.map((r) => ({ ...r })));
  assert.deepEqual(facts.milestoneSplit, MILESTONE_SPLIT.map((m) => ({ ...m })));
  assert.equal(facts.milestoneSplit.reduce((sum, m) => sum + m.sharePct, 0), 100);
  assert.equal(facts.moduleBaselineHours.length, pack.featureModules.length);
  // The fee method sentence must match the engine: the mid rate prices the likely fee.
  const scope = analyzeScope("landing page with auth login", { level: "senior" }, pack);
  assert.equal(scope.fairFeeUsd.likely, Math.round(scope.estimatedHours.likely * facts.hourlyRateTiers.senior.usdMid));
});

// --- Clause Guard ----------------------------------------------------------------------

test("Clause Guard's catalog lists every clause rule and the expected protections", () => {
  const catalog = clauseCatalog(pack);
  assert.deepEqual(catalog.riskyClauses.map((c) => c.id), pack.clauseRules.map((c) => c.id));
  assert.ok(catalog.riskyClauses.every((c) => c.redline && c.explanation));
  assert.ok(catalog.expectedProtections.length >= 3);
  assert.match(catalog.disclaimer, /not legal advice/);
});

for (const [name, scan] of [["Clause Guard", (text) => clauseGuardScan(pack, text)], ["Scope Desk", (text) => deskScan(pack, { contractText: text })]]) {
  test(`${name} scan_contract finds risky clauses and refuses empty or oversized text`, () => {
    const result = scan("Invoices are payable Net 90 days. Contractor will provide unlimited revisions.");
    assert.equal(result.ok, true);
    const ids = result.findings.map((f) => f.id);
    assert.ok(ids.includes("unlimited_revisions_clause"), ids.join(", "));
    assert.ok(result.clauseRiskScore > 0);
    assert.equal(scan("   ").ok, false);
    assert.equal(scan(undefined).ok, false);
    assert.equal(scan("x".repeat(MAX_CONTRACT_CHARS + 1)).ok, false);
  });
}

// --- Scope Desk as a service -----------------------------------------------------------

test("estimate_scope gives the same numbers as the page's audit for the same brief", () => {
  const brief = "Build a responsive landing page, auth login with roles, and Stripe subscription billing.";
  const service = estimateScope(pack, { brief, level: "senior", budgetUsd: 3000 });
  const engine = analyzeScope(brief, { level: "senior", budgetUsd: 3000 }, pack);
  assert.equal(service.ok, true);
  assert.deepEqual(service.estimatedHours, engine.estimatedHours);
  assert.deepEqual(service.fairFeeUsd, engine.fairFeeUsd);
  assert.deepEqual(service.recommendedMilestones, engine.recommendedMilestones);
  assert.equal(service.budgetAssessment, engine.budgetAssessment);
  // It returns no matched-keyword internals, only what a caller needs.
  assert.ok(service.detectedModules.every((m) => !("matchedKeywords" in m)));
});

test("estimate_scope refuses a missing or oversized brief and an unknown level", () => {
  assert.equal(estimateScope(pack, {}).ok, false);
  assert.equal(estimateScope(pack, { brief: "x".repeat(MAX_BRIEF_CHARS + 1) }).ok, false);
  assert.equal(estimateScope(pack, { brief: "landing page", level: "guru" }).ok, false);
  assert.equal(estimateScope(pack, { brief: "landing page" }).experienceLevel, "mid");
});

// --- Manifests, page actions and bridges agree -----------------------------------------

for (const site of SITES) {
  test(`${site.dir}: every agent tool is registered on the page, and the bridge shares only reads`, async () => {
    const dir = path.join(root, "sites", site.dir);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "agent-manifest.json"), "utf8"));
    const agentTools = manifest.actions?.agentTools || [];
    assert.ok(agentTools.length > 0, "the site has no website actions, so the conformance check fails N10");

    const page = await registered(path.join(dir, manifest.actions.module));
    const pageNames = page.map((a) => a.name);
    for (const name of agentTools) {
      assert.ok(pageNames.includes(name), `${name} is in agentTools but the page does not register it`);
    }
    for (const action of page) {
      assert.equal(action.availability, undefined, `${action.name} on the page must stay local-only`);
    }

    const bridge = await registered(path.join(dir, "bridge/bridge-actions.js"));
    assert.ok(bridge.length > 0, "the bridge shares nothing, so no other site can use this one");
    for (const action of bridge) {
      assert.ok(agentTools.includes(action.name), `${action.name} is shared but not in agentTools`);
      assert.equal(action.effect, "read", `${action.name}: only reads are shared`);
      assert.equal(action.availability, "bridge");
      assert.ok(Array.isArray(action.callerOrigins) && action.callerOrigins.length > 0);
      const twin = page.find((a) => a.name === action.name);
      assert.ok(twin, `${action.name}: the page has no action with the same name`);
      assert.deepEqual(action.inputSchema, twin.inputSchema, `${action.name}: page and bridge take different input`);
    }

    const network = JSON.parse(fs.readFileSync(path.join(dir, `${site.network}.hocon`), "utf8"));
    const listed = network.tools.flatMap((agent) => agent.tools || []).filter((t) => t.startsWith("website_"));
    for (const tool of listed) {
      assert.ok(agentTools.includes(tool.slice("website_".length)), `${tool} is not in agentTools`);
    }
  });

  test(`${site.dir}: the page mounts the chat and serves the sandbox worker with its CSP`, () => {
    const dir = path.join(root, "sites", site.dir);
    const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
    assert.match(html, /<script type="module" src="\.\/site\.js"><\/script>/);
    assert.match(html, /id="agent-app"/);
    assert.match(html, /data-ns-slot="chat"/);
    const vercel = JSON.parse(fs.readFileSync(path.join(dir, "vercel.json"), "utf8"));
    const worker = vercel.headers.find((h) => h.source === "/runtime/sandbox-worker.js");
    assert.ok(worker, "vercel.json must set the sandbox worker's Content-Security-Policy");
    assert.match(worker.headers[0].value, /connect-src 'none'/);
  });
}

// --- Partner sites ---------------------------------------------------------------------

for (const site of SITES) {
  test(`${site.dir}: every partner network is HTTPS, allowed in the manifest and labelled for the consent card`, () => {
    const dir = path.join(root, "sites", site.dir);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "agent-manifest.json"), "utf8"));
    const network = JSON.parse(fs.readFileSync(path.join(dir, `${site.network}.hocon`), "utf8"));
    const partners = network.tools.flatMap((agent) => agent.tools || []).filter((t) => /^[a-z]+:\/\//i.test(t));
    for (const url of partners) {
      const parsed = new URL(url);
      assert.equal(parsed.protocol, "https:", `${url} must use HTTPS`);
      assert.ok(manifest.allowed_peers.includes(parsed.origin), `${parsed.origin} is called but not in allowed_peers`);
      assert.ok(network.link_labels?.[url], `${url} has no consent-card label in link_labels`);
    }
    // No origin is allowed that no agent calls.
    for (const origin of manifest.allowed_peers) {
      assert.ok(partners.some((url) => new URL(url).origin === origin), `${origin} is in allowed_peers but no agent calls it`);
    }
  });
}

test("Scope Desk calls ContractLens, another team's site, and links to it on the page", () => {
  const dir = path.join(root, "sites/scope-desk");
  const network = JSON.parse(fs.readFileSync(path.join(dir, "scopeguard_desk.hocon"), "utf8"));
  assert.ok(network.tools[0].tools.includes("https://zoupeng-ai.github.io/contractlens/contractlens"));
  const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  assert.match(html, /id="partner-contractlens-link" href="https:\/\/zoupeng-ai\.github\.io\/contractlens\/"/);
});

test("Scope Desk calls Counterparty Check, another team's site, and gives the assistant its link", () => {
  const dir = path.join(root, "sites/scope-desk");
  const network = JSON.parse(fs.readFileSync(path.join(dir, "scopeguard_desk.hocon"), "utf8"));
  const url = "https://foxapis.com/agentic/counterparty_check";
  assert.ok(network.tools[0].tools.includes(url));
  assert.match(network.link_labels[url], /Counterparty Check/);
  // The partner rules tell the assistant to give each partner's link from website_get_workspace_state.
  const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  assert.match(html, /id="partner-counterparty-link" href="https:\/\/foxapis\.com\/agentic\/"/);
  const app = fs.readFileSync(path.join(dir, "app.js"), "utf8");
  assert.match(app, /counterpartyCheck: el\("partner-counterparty-link"\)\.href/);
  // The assistant sends only the business name, lets the visitor pick, and adds no verdict.
  const instructions = network.tools[0].instructions;
  assert.match(instructions, /agentic_counterparty_check \(another team\), only the business name the visitor gives, no person's name/);
  assert.match(instructions, /the visitor picks one/);
  assert.match(instructions, /no verdict; add none/);
});
