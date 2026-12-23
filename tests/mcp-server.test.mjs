// The local MCP server (packages/fairscope-mcp): it offers only the shared reads, gives the
// same answers as the sites, refuses arguments it doesn't know, never shows a path on this
// machine, and speaks both the current MCP version and the ones before it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { argumentProblem, KEYWORDS } from "../packages/fairscope-mcp/check-arguments.js";
import { createHandler, LEGACY_VERSIONS } from "../packages/fairscope-mcp/protocol.js";
import { fairscopeTools } from "../packages/fairscope-mcp/tools.js";
import { sealSow } from "../packages/fairscope-rules/sow-integrity.js";
import { runWithFingerprint } from "../sites/scope-desk/scope-service.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pack = JSON.parse(fs.readFileSync(path.join(root, "packages/fairscope-rules/rule-packs/default-web-dev.json"), "utf8"));
const tools = fairscopeTools({ loadPack: async () => pack });
const handle = createHandler({ tools, version: "9.9.9" });

const BRIEF = "Build a responsive landing page, auth login with roles, Stripe subscription billing, and Vercel deployment with QA testing.";
const TERMS = "Contractor will provide unlimited revisions. Invoices are payable Net 90 days.";
const OFFERS = { brief: BRIEF, freelancerOffer: { budgetUsd: 9000 }, clientOffer: { budgetUsd: 3000, contractText: TERMS } };

const request = (method, params) => handle({ jsonrpc: "2.0", id: 1, method, ...(params ? { params } : {}) });
const call = async (name, args) => (await request("tools/call", { name, arguments: args })).result;
const modernMeta = (version = "2026-07-28") => ({
  _meta: { "io.modelcontextprotocol/protocolVersion": version, "io.modelcontextprotocol/clientCapabilities": {} },
});

test("the MCP server offers the shared reads and none of the page's own actions", async () => {
  const { result } = await request("tools/list");
  assert.deepEqual(result.tools.map((t) => t.name).sort(), [
    "compare_offers", "diff_scope", "draft_counter_proposal", "estimate_scope", "evaluate_offer", "get_clause_catalog",
    "get_rate_tiers", "next_offer", "replay_result", "scan_contract", "verify_sow",
  ]);
  for (const tool of result.tools) {
    assert.equal(tool.annotations.readOnlyHint, true, tool.name);
    assert.notEqual(tool.title, tool.name, `${tool.name} needs a title`);
    assert.doesNotMatch(JSON.stringify(tool), /\bpage\b/i, `${tool.name} mentions a page the client doesn't have`);
  }
});

test("a tool's result and fingerprint are the ones the sites give", async () => {
  const cases = { estimate_scope: { brief: BRIEF, budgetUsd: 3000 }, scan_contract: { contractText: TERMS }, compare_offers: OFFERS };
  for (const [name, args] of Object.entries(cases)) {
    const { structuredContent, content, isError } = await call(name, args);
    const site = await runWithFingerprint(name, pack, args);
    assert.equal(isError, false);
    assert.deepEqual(structuredContent.fingerprint, site.fingerprint, name);
    assert.deepEqual(structuredContent.verdict, site.verdict, name);
    assert.deepEqual(JSON.parse(content[0].text), JSON.parse(JSON.stringify(structuredContent)), name);
    const replay = await call("replay_result", { action: name, fingerprint: structuredContent.fingerprint, inputs: structuredContent.replayInputs });
    assert.equal(replay.structuredContent.status, "reproduced", name);
  }
});

test("no result shows a path on this machine", async () => {
  const estimate = (await call("estimate_scope", { brief: BRIEF })).structuredContent;
  const { document } = await sealSow("# SOW\n\nBuild a landing page.\n", { lockedAt: "2026-12-19T00:00:00Z", rulePackId: pack.id });
  const calls = {
    estimate_scope: { brief: BRIEF },
    scan_contract: { contractText: TERMS },
    draft_counter_proposal: { brief: BRIEF, budgetUsd: 3000, contractText: TERMS },
    evaluate_offer: { brief: BRIEF, budgetUsd: 3000 },
    compare_offers: OFFERS,
    next_offer: { brief: BRIEF, role: "freelancer", myOffer: { budgetUsd: 9000 }, theirOffer: { budgetUsd: 3000 }, limitUsd: 5500 },
    diff_scope: { newRequest: "Also add an AI chatbot.", originalBrief: BRIEF },
    verify_sow: { sowText: document },
    replay_result: { action: "estimate_scope", fingerprint: estimate.fingerprint, inputs: estimate.replayInputs },
    get_rate_tiers: {},
    get_clause_catalog: {},
  };
  assert.deepEqual(Object.keys(calls).sort(), tools.map((t) => t.name).sort(), "every tool is called here");
  for (const [name, args] of Object.entries(calls)) {
    const result = await call(name, args);
    const text = JSON.stringify(result);
    assert.equal(result.isError, false, `${name}: ${text.slice(0, 200)}`);
    assert.ok(!text.includes("file:") && !text.includes(root), `${name} shows a local path`);
  }
  assert.equal(estimate.source, "https://fairscope-scope-desk.vercel.app/");
});

test("arguments that don't fit come back as a reason, without the caller's text", async () => {
  const cases = [
    ["estimate_scope", { brief: BRIEF, budget: 3000 }, /^budget is not an argument\. Use .*budgetUsd/],
    ["estimate_scope", { brief: BRIEF, budgetUsd: "3000" }, /^budgetUsd must be of type number, not string/],
    ["estimate_scope", {}, /^brief is required/],
    ["draft_counter_proposal", { budgetUsd: 3000 }, /^brief is required/],
    ["verify_sow", {}, /^sowText is required/],
    ["scan_contract", { contractText: "z".repeat(20001) }, /at most 20000/],
    ["compare_offers", { ...OFFERS, clientOffer: { price: 3000 } }, /^clientOffer\.budgetUsd is required/],
    ["get_rate_tiers", { level: "mid" }, /This tool takes none/],
    ["estimate_scope", { brief: BRIEF, level: "secret-level" }, /^level must be one of junior, mid, senior/],
  ];
  for (const [name, args, reason] of cases) {
    const { isError, structuredContent } = await call(name, args);
    assert.equal(isError, true, name);
    assert.match(structuredContent.reason, reason);
    assert.doesNotMatch(structuredContent.reason, /secret-level|zzz/);
  }
});

test("next_offer never sends the private limit back", async () => {
  const { structuredContent } = await call("next_offer", { brief: BRIEF, role: "freelancer", myOffer: { budgetUsd: 9000 }, theirOffer: { budgetUsd: 3000 }, limitUsd: 5437 });
  assert.equal(structuredContent.ok, true);
  assert.doesNotMatch(JSON.stringify(structuredContent), /5,?437/);
});

test("the argument check knows every schema keyword the tools use", () => {
  const walk = (schema, where) => {
    for (const key of Object.keys(schema)) assert.ok(KEYWORDS.includes(key), `${where} uses ${key}`);
    if (schema.items) walk(schema.items, `${where}[]`);
    for (const [key, value] of Object.entries(schema.properties || {})) walk(value, `${where}.${key}`);
  };
  for (const tool of tools) walk(tool.inputSchema, tool.name);
  assert.equal(argumentProblem({ type: "integer" }, 1), null);
  assert.match(argumentProblem({ type: "integer" }, 1.5), /type integer/);
});

test("a client on an earlier MCP version opens with initialize", async () => {
  for (const version of LEGACY_VERSIONS) {
    assert.equal((await request("initialize", { protocolVersion: version })).result.protocolVersion, version);
  }
  const { result } = await request("initialize", { protocolVersion: "1999-01-01" });
  assert.equal(result.protocolVersion, LEGACY_VERSIONS[0]);
  assert.equal(result.serverInfo.version, "9.9.9");
  // Asked to lock a SOW, a model without this offered to write its own.
  assert.match(result.instructions, /Lock & export SOW button on the Fairscope Scope Desk site/);
  assert.equal(await handle({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
  assert.deepEqual((await request("ping")).result, {});
});

test("a client on MCP 2026-07-28 names the version in each request", async () => {
  const discovered = (await request("server/discover", modernMeta())).result;
  assert.equal(discovered.resultType, "complete");
  assert.deepEqual(discovered.supportedVersions, ["2026-07-28"]);
  const listed = (await request("tools/list", modernMeta())).result;
  assert.equal(listed.resultType, "complete");
  assert.equal(listed.cacheScope, "public");
  const called = (await request("tools/call", { ...modernMeta(), name: "get_rate_tiers", arguments: {} })).result;
  assert.equal(called.resultType, "complete");
  assert.equal(called._meta["io.modelcontextprotocol/serverInfo"].name, "fairscope");

  const other = await request("tools/list", modernMeta("2099-01-01"));
  assert.equal(other.error.code, -32022);
  assert.deepEqual(other.error.data, { supported: ["2026-07-28"], requested: "2099-01-01" });
  const bare = await request("tools/list", { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } });
  assert.equal(bare.error.code, -32602);
});

test("messages the server can't use get the right error", async () => {
  assert.equal((await handle(null)).error.code, -32600);
  assert.equal((await handle([])).error.code, -32600);
  assert.equal((await handle({ jsonrpc: "2.0", id: null, method: "ping" })).error.code, -32600);
  assert.equal((await request("resources/list")).error.code, -32601);
  assert.equal((await request("tools/call", { name: "lock_approved_scope" })).error.code, -32602);
});

test("the server runs over stdio from any folder, writes only MCP messages and exits with its client", async () => {
  const child = spawn(process.execPath, [path.join(root, "packages/fairscope-mcp/server.js")], { cwd: path.parse(root).root });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const lines = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "estimate_scope", arguments: { brief: `${BRIEF}\nNaïve café — ₹` } } },
  ];
  child.stdin.end(`${lines.map((l) => JSON.stringify(l)).join("\n")}\nnot json\n`);
  const code = await new Promise((resolve) => { child.on("close", resolve); });
  assert.equal(code, 0);
  assert.equal(stderr, "");
  const replies = stdout.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(replies.length, 3);
  assert.equal(replies.find((r) => r.id === 2).result.structuredContent.ok, true);
  assert.equal(replies.find((r) => r.id === null).error.code, -32700);
});
