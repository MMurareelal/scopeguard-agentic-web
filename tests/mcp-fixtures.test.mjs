// The shared test data, sent through the running MCP server: every brief, contract, offer
// and service call that npm test runs through the engine must give an MCP client the same
// answer the sites give. Also the server's own cases (tests/fixtures/mcp.json), whole deals
// from brief to change order, and the README's promises about the network and files.
//
// The expected numbers live in the other fixture files and are checked against the engine in
// tests/fixtures.test.mjs. Here the question is whether MCP changes an answer.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { buildCounterProposal } from "../packages/fairscope-rules/counter-proposal.js";
import { analyzeScope } from "../packages/fairscope-rules/scope-rules.js";
import { sealSow } from "../packages/fairscope-rules/sow-integrity.js";
import { createHandler } from "../packages/fairscope-mcp/protocol.js";
import { fairscopeTools } from "../packages/fairscope-mcp/tools.js";
import { validateData } from "../sites/scope-desk/runtime/actions.js";
import { chooseNextOffer, diffScope, replayResult, runWithFingerprint, serviceActions } from "../sites/scope-desk/scope-service.js";
import { buildSowMarkdown } from "../sites/scope-desk/sow-document.js";
import { ROOT, expand, fixture, pack, schemaErrors } from "./fixtures/lib.mjs";
import { McpTestClient } from "./fixtures/mcp-client.mjs";

const mcp = fixture("mcp.json");
const briefs = fixture("briefs.json");
const contracts = fixture("contracts.json");
const counters = fixture("counter-proposals.json");
const offers = fixture("offers.json");
const service = fixture("service.json");

/** The actions as Scope Desk's bridge shares them. */
const shared = new Map(serviceActions().map((action) => [action.name, action]));

const json = (value) => JSON.parse(JSON.stringify(value));

/** One server for the whole file: a client keeps it open, so an earlier call must not matter. */
let client;
before(async () => {
  client = new McpTestClient();
  await client.open();
});
after(async () => {
  assert.equal(await client.close(), 0, "the server exits when its client closes it");
  assert.equal(client.stderr, "", "the server logged something");
  assert.deepEqual(client.unexpected, [], "the server sent a message nobody asked for");
});

/** What the sites answer, without the fields that name where a result was served from. */
function siteAnswer(action, args) {
  if (action === "replay_result") return replayResult(pack, args);
  if (action === "next_offer") return chooseNextOffer(pack, args);
  if (action === "diff_scope") return diffScope(pack, args);
  return runWithFingerprint(action, pack, args);
}

function withoutPlace(result) {
  const { source, resultSchema, ...rest } = json(result);
  return rest;
}

/**
 * Send a fixture's call to the server and compare it with the sites' answer.
 *
 * :param where: "file.json/case-id", to look up in stricterThanEngine.
 */
async function sameAsSite(where, action, args) {
  const sent = json(args);
  const { result, isError, text } = await client.call(action, sent);
  assert.deepEqual(JSON.parse(text), result, "the text and the structured answer agree");
  assert.equal(isError, result.ok === false);
  assert.deepEqual(schemaErrors(result), []);
  const stricter = mcp.stricterThanEngine[where];
  if (stricter) {
    assert.equal(result.ok, false);
    assert.ok(result.reason.startsWith(stricter), result.reason);
    const { inputSchema } = shared.get(action);
    assert.throws(() => validateData(inputSchema, sent), "the partner bridge refuses it too");
    return;
  }
  const site = await siteAnswer(action, sent);
  if (!site.ok && !site.briefFit) {
    // Both refuse. The server can name the argument sooner, so the words can differ.
    assert.equal(result.ok, false, `the site refuses this: ${site.reason}`);
    assert.ok(result.reason);
    return;
  }
  assert.deepEqual(withoutPlace(result), withoutPlace(site));
}

// --- The shared data, through the server ------------------------------------------------------

for (const c of briefs.cases) {
  test(`MCP: brief ${c.id}`, () => sameAsSite(`briefs.json/${c.id}`, "estimate_scope", { brief: expand(c.brief), ...c.options }));
}

for (const c of contracts.cases) {
  test(`MCP: contract ${c.id}`, () => sameAsSite(`contracts.json/${c.id}`, "scan_contract", { contractText: expand(c.text, contracts) }));
}

for (const c of counters.cases) {
  test(`MCP: counter-proposal ${c.id}`, () => sameAsSite(`counter-proposals.json/${c.id}`, "draft_counter_proposal", {
    brief: c.briefText ?? counters.briefs[c.brief],
    budgetUsd: c.budgetUsd,
    contractText: c.contract ? counters.contracts[c.contract] : "",
    title: "Fixture project",
  }));
}

const offer = (o) => ({ budgetUsd: o.budgetUsd, contractText: o.terms ? offers.terms[o.terms] : undefined });

for (const c of offers.evaluate) {
  test(`MCP: referee evaluates ${c.id}`, () => sameAsSite(`offers.json/${c.id}`, "evaluate_offer", { brief: c.brief ?? offers.brief, ...offer(c) }));
}

for (const c of offers.compare) {
  test(`MCP: referee compares ${c.id}`, () => sameAsSite(`offers.json/${c.id}`, "compare_offers", {
    brief: offers.brief, freelancerOffer: offer(c.freelancer), clientOffer: offer(c.client),
  }));
}

for (const c of offers.refused) {
  test(`MCP: referee refuses ${c.id}`, () => sameAsSite(`offers.json/${c.id}`, c.action, expand(c.args)));
}

// Clause Guard's own scan isn't an MCP tool: scan_contract is Scope Desk's.
for (const c of service.cases.filter((s) => s.action !== "clause_guard_scan")) {
  test(`MCP: service ${c.id}`, () => sameAsSite(`service.json/${c.id}`, c.action, expand(c.args)));
}

test("MCP: every stricterThanEngine entry names a case that exists", () => {
  for (const where of Object.keys(mcp.stricterThanEngine)) {
    const [file, id] = where.split("/");
    assert.ok(fixture(file).cases.some((c) => c.id === id), where);
  }
});

// --- The server's own cases -------------------------------------------------------------------

for (const c of mcp.arguments) {
  test(`MCP arguments: ${c.id}`, async () => {
    const { result, isError, text } = await client.call(c.tool, expand(c.args));
    assert.equal(isError, true);
    assert.equal(result.ok, false);
    assert.ok(result.reason.includes(c.reason), `reason “${result.reason}” should mention “${c.reason}”`);
    for (const hidden of c.hides || []) assert.ok(!text.includes(hidden), `the refusal repeats “${hidden}”`);
  });
}

const handle = createHandler({ tools: fairscopeTools({ loadPack: async () => pack }), version: "0.0.0" });

for (const c of mcp.messages) {
  test(`MCP message: ${c.id}`, async () => {
    const reply = await handle(c.message);
    if (c.reply === null) {
      assert.equal(reply, null);
      return;
    }
    assert.equal(reply.jsonrpc, "2.0");
    assert.equal(reply.id, c.reply.id);
    if (c.reply.code) {
      assert.equal(reply.error?.code, c.reply.code);
      assert.ok(!("result" in reply));
    } else {
      assert.deepEqual(reply.result, c.reply.result);
    }
  });
}

test("MCP: a tool that breaks says so without repeating the caller's text", async () => {
  const broken = createHandler({
    version: "0.0.0",
    tools: [{ name: "broken", title: "Broken", description: "", inputSchema: { type: "object" }, call: async (args) => { throw new Error(`Cannot read ${args.brief}`); } }],
  });
  const reply = await broken({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "broken", arguments: { brief: "Zebracorp's secret plan" } } });
  assert.equal(reply.result.isError, true);
  assert.equal(reply.result.structuredContent.reason, "broken failed on this input.");
  assert.doesNotMatch(JSON.stringify(reply), /Zebracorp/);
});

// --- Whole deals, as an assistant works through them ------------------------------------------

test("MCP deal: the answers to missingInfo narrow the fee, and the question goes away", async () => {
  const brief = "Landing page with login and Stripe payments.";
  const first = (await client.call("estimate_scope", { brief })).result;
  const question = first.missingInfo.find((q) => q.code === "ASK_AUTH");
  assert.ok(question, "asks about sign-in");
  const second = (await client.call("estimate_scope", { brief, answers: [{ code: "ASK_AUTH", choice: "email_one_role" }] })).result;
  const width = ({ fairFeeUsd }) => fairFeeUsd.max - fairFeeUsd.min;
  assert.ok(width(second) < width(first), `${width(second)} is narrower than ${width(first)}`);
  assert.ok(!second.missingInfo.some((q) => q.code === "ASK_AUTH"));
  assert.deepEqual(second.answered.map((a) => a.code), ["ASK_AUTH"]);
});

test("MCP deal: two assistants reach a fair price inside both limits, and neither sees the other's", async () => {
  // Limits that aren't round prices, so either showing up in a reply can only be a leak.
  const limits = { freelancer: 5437, client: 6963 };
  const brief = "Build a responsive landing page, auth login with roles, PostgreSQL database CRUD backend, Stripe subscription billing, and Vercel deployment with QA testing.";
  let current = { freelancer: { budgetUsd: 9000 }, client: { budgetUsd: 3000 } };
  let done = false;
  for (let round = 0; round < 12 && !done; round += 1) {
    const move = async (role, other) => {
      const { result, text } = await client.call("next_offer", { brief, role, myOffer: current[role], theirOffer: current[other], limitUsd: limits[role] });
      assert.equal(result.ok, true, result.reason);
      assert.doesNotMatch(text, /5,?437|6,?963/, `${role}'s reply shows a limit`);
      return result;
    };
    const [freelancer, buyer] = await Promise.all([move("freelancer", "client"), move("client", "freelancer")]);
    const next = (m) => ({ budgetUsd: m.offer.budgetUsd ?? m.offer.priceUsd, ...(m.offer.contractText ? { contractText: m.offer.contractText } : {}) });
    current = { freelancer: next(freelancer), client: next(buyer) };
    done = freelancer.action === "accept" || buyer.action === "accept";
  }
  assert.ok(done, `no deal: ${JSON.stringify(current)}`);
  const { result } = await client.call("compare_offers", { brief, freelancerOffer: current.freelancer, clientOffer: current.client });
  assert.ok(result.priceGapUsd <= 50, `still $${result.priceGapUsd} apart`);
  for (const { budgetUsd } of Object.values(current)) {
    assert.ok(budgetUsd >= limits.freelancer && budgetUsd <= limits.client, `${budgetUsd} is outside a limit`);
    assert.ok(budgetUsd >= result.fairFeeUsd.min && budgetUsd <= result.fairFeeUsd.max, `${budgetUsd} is not fair`);
  }
});

/** Lock a SOW the way Scope Desk's page does. */
async function lockedSow(brief, budgetUsd) {
  const scope = analyzeScope(brief, { level: "mid", budgetUsd }, pack);
  const proposal = buildCounterProposal({ scope, clauses: null, title: "Portal" });
  const body = buildSowMarkdown({ audit: { title: "Portal", brief, scope, combinedRisk: 0, combinedLevel: "LOW" }, proposal, exchangeRateLabel: "x", date: "2026-12-22" });
  return sealSow(body, { lockedAt: "2026-12-22T00:00:00Z", rulePackId: pack.id });
}

test("MCP deal: a sealed SOW verifies, prices a new request, and is refused once edited", async () => {
  const { document, receipt } = await lockedSow("Landing page with login and Stripe payments.", 4000);
  const kept = { expectedCode: receipt.shortCode };
  assert.equal((await client.call("verify_sow", { sowText: document, ...kept })).result.status, "intact");

  const ask = async (newRequest) => (await client.call("diff_scope", { sowText: document, ...kept, newRequest })).result;
  const extra = await ask("Please also add an AI chatbot that answers support questions.");
  assert.equal(extra.status, "change_order");
  assert.deepEqual(extra.added.map((m) => m.id), ["ai_features"]);
  assert.ok(extra.quoteUsd > 0);
  assert.equal(extra.sowCheck.status, "intact");
  assert.equal((await ask("Users should be able to log in with their email.")).status, "likely_in_scope");

  const edited = document.replace("$4,000", "$1,000");
  assert.notEqual(edited, document);
  const check = await client.call("verify_sow", { sowText: edited, ...kept });
  assert.equal(check.result.status, "edited");
  assert.equal(check.isError, false, "an edited SOW is an answer, not a failed call");
  const refused = await client.call("diff_scope", { sowText: edited, ...kept, newRequest: "Add an AI chatbot." });
  assert.equal(refused.isError, true);
  assert.equal(refused.result.sowStatus, "edited");
});

test("MCP deal: replay catches changed inputs and a changed result", async () => {
  const { result } = await client.call("evaluate_offer", { brief: offers.brief, budgetUsd: 3000 });
  const replay = async (fingerprint, inputs) => (await client.call("replay_result", { action: "evaluate_offer", fingerprint, inputs })).result.status;
  assert.equal(await replay(result.fingerprint, result.replayInputs), "reproduced");
  assert.equal(await replay(result.fingerprint, { ...result.replayInputs, budgetUsd: 9000 }), "inputs_differ");
  assert.equal(await replay({ ...result.fingerprint, resultSha256: "0".repeat(64) }, result.replayInputs), "result_differs");
  assert.equal(await replay({ ...result.fingerprint, rulePackSha256: "0".repeat(64) }, result.replayInputs), "rule_pack_differs");
});

// --- Over stdio -------------------------------------------------------------------------------

test("MCP stdio: 50 calls sent at once each get their own answer", async () => {
  const budgets = Array.from({ length: 50 }, (_, i) => 1000 + i);
  const answers = await Promise.all(budgets.map((budgetUsd) => client.call("estimate_scope", { brief: "Landing page with login.", budgetUsd })));
  assert.deepEqual(answers.map((a) => a.result.budgetUsd), budgets);
});

test("MCP stdio: a message split mid-character, blank lines and Windows line endings are read", async () => {
  const brief = "Landing page with login for Café Zoë — ₹50,000 🚀";
  const bytes = Buffer.from(`\r\n\n${JSON.stringify({ jsonrpc: "2.0", id: "split", method: "tools/call", params: { name: "estimate_scope", arguments: { brief } } })}\r\n`);
  const reply = client.reply("split");
  const cut = bytes.indexOf(Buffer.from("🚀")) + 2;
  client.write(bytes.subarray(0, cut));
  await new Promise((resolve) => { setTimeout(resolve, 50); });
  client.write(bytes.subarray(cut));
  assert.equal((await reply).result.structuredContent.replayInputs.brief, brief);
});

test("MCP stdio: a line that isn't JSON gets a parse error, and the next call still works", async () => {
  const error = client.reply(null);
  client.write("{not json\n");
  assert.equal((await error).error.code, -32700);
  assert.equal((await client.call("get_rate_tiers")).isError, false);
});

/** Loaded before the server: any connection or open port stops it, with the reason on stderr. */
const NO_NETWORK = `data:text/javascript,${encodeURIComponent(`
import net from "node:net";
import dns from "node:dns";
import dgram from "node:dgram";
const stop = (what) => () => { process.stderr.write("NETWORK " + what); process.exit(9); };
net.Socket.prototype.connect = stop("connect");
net.Server.prototype.listen = stop("listen");
dgram.createSocket = stop("dgram");
dns.lookup = stop("dns");
globalThis.fetch = stop("fetch");
`)}`;

/** One good call to every tool. */
async function callEveryTool(mcpClient) {
  const brief = "Landing page with login.";
  const estimate = (await mcpClient.call("estimate_scope", { brief })).result;
  const { document } = await sealSow("# SOW\n\nBuild a landing page.\n", { lockedAt: "2026-12-19T00:00:00Z", rulePackId: pack.id });
  const calls = {
    estimate_scope: { brief },
    scan_contract: { contractText: "Invoices are payable Net 90 days." },
    draft_counter_proposal: { brief, budgetUsd: 500 },
    evaluate_offer: { brief, budgetUsd: 500 },
    compare_offers: { brief, freelancerOffer: { budgetUsd: 3000 }, clientOffer: { budgetUsd: 500 } },
    next_offer: { brief, role: "client", myOffer: { budgetUsd: 500 }, theirOffer: { budgetUsd: 3000 }, limitUsd: 2500 },
    diff_scope: { newRequest: "Add an AI chatbot.", originalBrief: brief },
    verify_sow: { sowText: document },
    replay_result: { action: "estimate_scope", fingerprint: estimate.fingerprint, inputs: estimate.replayInputs },
    get_rate_tiers: {},
    get_clause_catalog: {},
  };
  const listed = (await mcpClient.request("tools/list")).result.tools.map((t) => t.name);
  assert.deepEqual(Object.keys(calls).sort(), [...listed].sort(), "every tool is called");
  for (const [name, args] of Object.entries(calls)) {
    const { isError, text } = await mcpClient.call(name, args);
    assert.equal(isError, false, `${name}: ${text.slice(0, 200)}`);
  }
}

test("MCP privacy: every tool works with the network cut off, and the server never reaches for it", async () => {
  const offline = new McpTestClient({ nodeArgs: ["--import", NO_NETWORK] });
  await offline.open();
  await callEveryTool(offline);
  assert.equal(await offline.close(), 0);
  assert.equal(offline.stderr, "");
});

test("MCP privacy: every tool works when the server may only read this repository's code", {
  skip: process.allowedNodeEnvironmentFlags.has("--permission") ? false : "needs Node 22.13+ (--permission)",
}, async () => {
  // Node then refuses any file write, any read elsewhere, and any child process.
  const folder = fs.realpathSync(ROOT);
  const locked = new McpTestClient({ nodeArgs: ["--permission", `--allow-fs-read=${path.join(folder, "packages")}${path.sep}*`, `--allow-fs-read=${path.join(folder, "sites")}${path.sep}*`] });
  await locked.open();
  await callEveryTool(locked);
  assert.equal(await locked.close(), 0);
  assert.equal(locked.stderr, "");
});

test("MCP docs: the README lists exactly the tools the server offers", async () => {
  const readme = fs.readFileSync(path.join(ROOT, "packages/fairscope-mcp/README.md"), "utf8");
  const documented = [...readme.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]);
  const { result } = await client.request("tools/list");
  assert.deepEqual(documented.sort(), result.tools.map((t) => t.name).sort());
});
