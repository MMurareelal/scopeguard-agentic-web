// The multi-site agent network, tested the way another agent site uses it.
//
// Each test drives a site's action bridge through the official runtime's own code
// (runtime/actions.js and runtime/runner.js), in the steps serveActionBridge and
// registerRemoteActions take in a browser: the bridge registers bridge/bridge-actions.js,
// shares with a caller only what lists its origin or "*", sends the catalog, checks each
// call against the input schema, runs it and copies the result with cloneData, which
// refuses anything over 64 KB. The caller then registers that catalog and asks the
// runner whether its agents may use each action.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { ActionRegistry, cloneData, validateData } from "../sites/scope-desk/runtime/actions.js";
import { websiteToolRefusal } from "../sites/scope-desk/runtime/runner.js";
import { sealSow } from "../sites/scope-desk/rules/sow-integrity.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pack = JSON.parse(fs.readFileSync(path.join(root, "packages/fairscope-rules/rule-packs/default-web-dev.json"), "utf8"));
const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
const directoryEntry = fs.readFileSync(path.join(root, "docs/AGENTIC_WEBSITES_ENTRY.md"), "utf8");

/** Another agent site, such as a freelance marketplace, that calls Fairscope. */
const CALLER = "https://marketplace.example";

/** Each site, its live origin and the reads the README says it shares. */
const SITES = [
  { dir: "scope-desk", network: "fairscope_desk", origin: "https://fairscope-scope-desk.vercel.app",
    shared: ["estimate_scope", "scan_contract", "draft_counter_proposal", "evaluate_offer", "compare_offers", "next_offer", "diff_scope", "verify_sow", "replay_result"] },
  { dir: "rate-benchmarker", network: "fairscope_rates", origin: "https://fairscope-rate-benchmarker.vercel.app",
    shared: ["get_rate_tiers"] },
  { dir: "clause-guard", network: "fairscope_clauses", origin: "https://fairscope-clause-guard.vercel.app",
    shared: ["get_clause_catalog", "scan_contract"] },
];

/**
 * Field names that would carry personal details. No shared action may ask for one.
 * clientOffer is the client's price and terms for the referee, not who the client is.
 */
const PERSONAL_FIELD = /name|email|phone|address|client(?!Text|Offer)|company|person|contact/i;

// The sites read their rule pack with fetch. In a browser that is an https URL on the
// site's own origin; here it is a file: URL, which Node's fetch does not read.
const networkFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  const href = String(url);
  if (href.startsWith("file:")) {
    return new Response(fs.readFileSync(fileURLToPath(href), "utf8"), { status: 200 });
  }
  return networkFetch(url, options);
};

const json = (...parts) => JSON.parse(fs.readFileSync(path.join(root, ...parts), "utf8"));

/**
 * Open a site's action bridge as another site would.
 *
 * :param site: An entry of SITES.
 * :param caller: The calling site's origin.
 * :return: {catalog, call(name, args)}, where call runs one shared action and returns
 *   its result as the bridge would post it back.
 */
async function openBridge(site, caller = CALLER) {
  const dir = path.join(root, "sites", site.dir);
  const bridgeManifest = json("sites", site.dir, "bridge/agent-manifest.json");
  const scope = { base: site.origin, network: bridgeManifest.networks[0].name };
  const registry = new ActionRegistry();
  const module = await import(pathToFileURL(path.join(dir, "bridge", bridgeManifest.actions.module)).href);
  await module.registerActions({ register: (definition) => registry.register(scope, definition) });
  const allowed = [...registry.entries.values()].filter(
    (e) => e.availability !== "local-only" && (e.callerOrigins.includes(caller) || e.callerOrigins.includes("*")),
  );
  const catalog = cloneData(allowed.map(({ name, description, inputSchema, outputSchema, effect, availability, slyData }) => (
    { name, description, inputSchema, outputSchema, effect, availability, slyData }
  )));
  const call = async (name, args) => {
    const entry = allowed.find((e) => e.name === name);
    if (!entry) throw new Error("Action is not exposed to this caller.");
    validateData(entry.inputSchema, args);
    const value = cloneData(await entry.execute(args, { requestId: `${name}:1`, callerOrigin: caller, slyData: {} }));
    if (entry.outputSchema) validateData(entry.outputSchema, value, "result");
    return value;
  };
  return { catalog, call, scope };
}

// --- What another site can reach ---------------------------------------------------------

for (const site of SITES) {
  test(`${site.dir}: another site gets exactly the reads the README lists, and its runtime accepts them`, async () => {
    const { catalog, scope } = await openBridge(site);
    assert.deepEqual(catalog.map((a) => a.name).sort(), [...site.shared].sort());

    // The README's table row names the same reads.
    const row = readme.split("\n").find((line) => line.includes(`${site.origin}/${site.network}`));
    assert.ok(row, `README has no row for ${site.origin}/${site.network}`);
    for (const name of site.shared) assert.match(row, new RegExp(`\\b${name}\\b`), `README row leaves out ${name}`);

    // The caller registers the catalog, and its runner lets the partner's agents use each read.
    const manifest = json("sites", site.dir, "agent-manifest.json");
    const network = json("sites", site.dir, `${site.network}.network.json`);
    const listed = network.tools.flatMap((agent) => agent.tools || []);
    const callerRegistry = new ActionRegistry();
    for (const definition of catalog) callerRegistry.register(scope, definition, async () => ({}));
    for (const action of callerRegistry.catalog(scope)) {
      assert.equal(websiteToolRefusal({ manifest, isTop: false }, action), "", `${action.name} would be refused`);
      assert.ok(listed.includes(`website_${action.name}`), `no agent in ${site.network} lists website_${action.name}`);
    }
  });

  test(`${site.dir}: shared reads take no private context and refuse fields for personal details`, async () => {
    const { catalog, call } = await openBridge(site);
    for (const action of catalog) {
      assert.equal(action.effect, "read");
      assert.deepEqual(action.slyData, { reads: [], writes: [] }, `${action.name} reads or writes private context`);
      const fields = (schema) => Object.entries(schema.properties || {}).flatMap(([k, v]) => [k, ...fields(v.items || v)]);
      for (const field of fields(action.inputSchema)) {
        assert.doesNotMatch(field, PERSONAL_FIELD, `${action.name} asks for ${field}`);
      }
      await assert.rejects(call(action.name, { clientEmail: "someone@example.com" }), /Unexpected arguments\.clientEmail|Missing arguments/);
    }
  });

  test(`${site.dir}: a caller with no "*" in callerOrigins would get nothing, so "*" is what shares`, async () => {
    // Guards the README promise "with every agent site": every shared read lists "*".
    const bridgeManifest = json("sites", site.dir, "bridge/agent-manifest.json");
    const module = await import(pathToFileURL(path.join(root, "sites", site.dir, "bridge", bridgeManifest.actions.module)).href);
    const definitions = [];
    await module.registerActions({ register: (d) => definitions.push(d) });
    for (const d of definitions) assert.deepEqual(d.callerOrigins, ["*"], `${d.name} is not shared with every site`);
  });
}

// --- Rate Desk -------------------------------------------------------------------------

test("Rate Desk's get_rate_tiers, called from another site, gives the pack's tiers with real sources", async () => {
  const { call } = await openBridge(SITES[1]);
  const tiers = await call("get_rate_tiers", {});
  for (const [level, band] of Object.entries(pack.hourlyRatesUsd)) {
    const tier = tiers.hourlyRateTiers[level];
    assert.deepEqual([tier.usdMin, tier.usdMax], [band.min, band.max]);
    assert.equal(tier.inrMin, Math.round(band.min * pack.currency.usdToInr));
    assert.equal(tier.inrMax, Math.round(band.max * pack.currency.usdToInr));
  }
  assert.deepEqual(Object.keys(tiers.hourlyRateTiers), ["junior", "mid", "senior"]);
  assert.equal(tiers.moduleBaselineHours.length, pack.featureModules.length);
  assert.equal(tiers.milestoneSplit.map((m) => m.sharePct).join("/"), "40/30/30");

  // The Devpost draft says the tiers cite Upwork and Arc and the INR default cites the RBI.
  const hosts = (sources) => sources.map((s) => new URL(s.url).hostname);
  assert.deepEqual(hosts(tiers.provenance.rates.sources), ["www.upwork.com", "arc.dev"]);
  assert.deepEqual(hosts(tiers.provenance.exchangeRate.sources), ["www.rbi.org.in"]);
  assert.equal(tiers.provenance.rates.estimate, false);
  // Feature hours have no source, and the read says they are an estimate.
  assert.equal(tiers.provenance.moduleHours.estimate, true);
  assert.match(tiers.source.note, /not a live market quote/i);
});

// --- Clause Guard ----------------------------------------------------------------------

test("Clause Guard, called from another site, lists the 17 clauses the docs promise and scans text", async () => {
  const { call } = await openBridge(SITES[2]);
  const catalog = await call("get_clause_catalog", {});
  assert.equal(catalog.riskyClauses.length, 17);
  assert.match(directoryEntry, /Catalog of 17 risky freelance contract clauses/);
  for (const id of ["unlimited_revisions_clause", "uncapped_indemnity", "pay_when_paid", "auto_renewal"]) {
    assert.ok(catalog.riskyClauses.some((c) => c.id === id), `${id} is missing`);
  }
  const scan = await call("scan_contract", { contractText: "This agreement renews automatically each year. Invoices are payable Net 90 days." });
  assert.equal(scan.ok, true);
  assert.deepEqual(scan.findings.map((f) => f.id).sort(), ["auto_renewal", "slow_payment_terms"]);
  assert.equal((await call("scan_contract", { contractText: "  " })).ok, false);
});

// --- Scope Desk as a service -----------------------------------------------------------

test("Scope Desk's shared reads work for another site and never fall back to the page", async () => {
  const { call } = await openBridge(SITES[0]);
  const brief = "Shopify store with Stripe checkout and an admin dashboard. Budget is tight.";
  const estimate = await call("estimate_scope", { brief, level: "senior", budgetUsd: 800 });
  assert.equal(estimate.ok, true);
  assert.ok(estimate.detectedModules.length >= 3);
  assert.match(estimate.budgetAssessment, /below|under|short|lowball/i);

  const scan = await call("scan_contract", { contractText: "Contractor will provide unlimited revisions." });
  assert.ok(scan.findings.some((f) => f.id === "unlimited_revisions_clause"));

  const counter = await call("draft_counter_proposal", { brief, budgetUsd: 800, contractText: "Invoices are payable Net 90 days." });
  assert.notEqual(counter.ok, false);
  // From another site there is no page, so no brief is a refusal, never the page's fields.
  const empty = await call("draft_counter_proposal", {});
  assert.equal(empty.ok, false);
  assert.match(empty.reason, /brief/);

  const { document, receipt } = await sealSow("# SOW\n\nBuild a landing page.\n", { lockedAt: "2026-12-19T00:00:00Z", rulePackId: pack.id });
  assert.equal((await call("verify_sow", { sowText: document, expectedCode: receipt.shortCode })).status, "intact");
  assert.equal((await call("verify_sow", { sowText: document.replace("landing page", "full app") })).status, "edited");
});

test("shared reads keep nothing between calls", async () => {
  const { call } = await openBridge(SITES[0]);
  await call("scan_contract", { contractText: "Zebracorp shall indemnify any and all claims. Marker-1234." });
  const second = await call("scan_contract", { contractText: "Contractor will provide unlimited revisions." });
  assert.doesNotMatch(JSON.stringify(second), /Zebracorp|Marker-1234/);
});

test("the largest text a caller may send still comes back under the runtime's 64 KB limit", async () => {
  // A contract pasted with no full stops or line breaks used to quote each finding's whole
  // "sentence": 20,000 characters per finding, so cloneData refused the result.
  const runOn = "the contractor will provide unlimited revisions and all ip vests immediately upon creation and invoices are payable net 90 days and the client may terminate at any time without liability upon cancellation and indemnify any and all claims and ";
  const contractText = runOn.repeat(Math.floor(19990 / runOn.length));
  const brief = "Marketplace with Stripe checkout, admin dashboard, chat, mobile app, search, maps, SEO and migration. ".repeat(80).slice(0, 7990);
  const desk = await openBridge(SITES[0]);
  const guard = await openBridge(SITES[2]);
  for (const result of [
    await guard.call("scan_contract", { contractText }),
    await desk.call("scan_contract", { contractText }),
    await desk.call("draft_counter_proposal", { brief, budgetUsd: 800, contractText }),
    await desk.call("estimate_scope", { brief, budgetUsd: 800 }),
  ]) {
    assert.notEqual(result.ok, false);
    assert.ok(JSON.stringify(result).length < 65536);
  }
  const scan = await guard.call("scan_contract", { contractText });
  assert.ok(scan.findings.length >= 4);
  assert.ok(scan.findings.every((f) => f.sentence.length <= 402));
});

// --- Published files -------------------------------------------------------------------

/** The files another site's browser reads from a partner, and must be allowed to read. */
function filesACallerReads(site) {
  return [
    "/agent-manifest.json",
    `/${site.network}.network.json`,
    "/links.json",
    "/.well-known/fairscope.json",
    "/.well-known/fairscope-agent.json",
    "/rules/default-web-dev.json",
  ];
}

for (const site of SITES) {
  test(`${site.dir}: vercel.json lets every site read its public files and frame its bridge`, () => {
    const vercel = json("sites", site.dir, "vercel.json");
    const rulesFor = (file) => vercel.headers.filter((h) => new RegExp(`^${h.source}$`).test(file));
    for (const file of filesACallerReads(site)) {
      assert.ok(fs.existsSync(path.join(root, "sites", site.dir, file)), `${file} is not in the site`);
      const cors = rulesFor(file).flatMap((h) => h.headers).find((h) => h.key === "Access-Control-Allow-Origin");
      assert.equal(cors?.value, "*", `${file} gets no Access-Control-Allow-Origin: *`);
    }
    for (const file of ["/bridge/action-bridge.html", "/bridge/agent-manifest.json", "/bridge/bridge-actions.js"]) {
      for (const header of rulesFor(file).flatMap((h) => h.headers)) {
        assert.notEqual(header.key.toLowerCase(), "x-frame-options", `${file} must stay frameable`);
        assert.doesNotMatch(String(header.value), /frame-ancestors/, `${file} must stay frameable`);
      }
    }
  });

  test(`${site.dir}: the docs' network and agent URLs match what the site publishes`, () => {
    const manifest = json("sites", site.dir, "agent-manifest.json");
    assert.equal(manifest.networks[0].name, site.network);
    assert.ok(readme.includes(`${site.origin}/${site.network}`), `README lacks ${site.origin}/${site.network}`);
    assert.ok(directoryEntry.includes(`${site.origin}/${site.network}.network.json`));
    assert.equal(manifest.networks[0].hocon, `./${site.network}.network.json`);
  });

  test(`${site.dir}: agents mention only website tools they have`, () => {
    const network = json("sites", site.dir, `${site.network}.network.json`);
    const strings = Object.entries(network.commondefs?.replacement_strings || {});
    for (const agent of network.tools.filter((a) => a.instructions)) {
      // Only the shared text this agent uses: what the model reads is its expanded instructions.
      const expanded = strings.reduce((text, [key, value]) => text.replaceAll(`{${key}}`, value), agent.instructions);
      const mentioned = new Set(expanded.match(/website_\w+/g) || []);
      for (const tool of mentioned) {
        assert.ok((agent.tools || []).includes(tool), `${agent.name} mentions ${tool} but does not have it`);
      }
    }
  });
}

test("Scope Desk calls the two live peers, and the peers call no one", () => {
  const desk = json("sites/scope-desk/agent-manifest.json");
  for (const peer of SITES.slice(1)) {
    assert.ok(desk.allowed_peers.includes(peer.origin));
    const manifest = json("sites", peer.dir, "agent-manifest.json");
    assert.deepEqual(manifest.allowed_peers, []);
    assert.equal(manifest.peer_policy.mode, "closed");
  }
});
