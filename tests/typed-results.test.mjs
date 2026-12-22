// Typed results (reason codes and a verdict) and reproducible answers (fingerprints and
// replay_result), as NEW_FEATURES.md #2 and #3 describe them.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { analyzeScope } from "../packages/fairscope-rules/scope-rules.js";
import { scanContractClauses } from "../packages/fairscope-rules/clause-rules.js";
import { CODES, clauseFindings, ruleCode, scopeFindings, verdictFor } from "../packages/fairscope-rules/result-codes.js";
import { canonicalJson, compareFingerprints, ENGINE_VERSION, hashResult } from "../packages/fairscope-rules/fingerprint.js";
import { scanContract as clauseGuardScan } from "../sites/clause-guard/clause-facts.js";
import {
  REPLAYABLE_ACTIONS,
  replayResult,
  runWithFingerprint,
  serviceActions,
} from "../sites/scope-desk/scope-service.js";
import { checkSchema, validateData } from "../sites/scope-desk/runtime/actions.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8"));
const pack = read("packages/fairscope-rules/rule-packs/default-web-dev.json");
const schema = read("packages/fairscope-rules/result-v1.schema.json");

// Scope Desk's two presets.
const RISKY_BRIEF =
  "Need a simple app just like the big online stores with ecommerce cart, auth login, Stripe payments, admin dashboard, AI chatbot, and more. Must be done ASAP this week with unlimited revisions and pay at the end after launch.";
const RISKY_CONTRACT =
  "Contractor will provide unlimited revisions until Client is completely satisfied. All IP vests immediately upon creation. Invoices are payable Net 90 days. Client may terminate at any time without liability upon cancellation. Contractor shall not work for any competitor for 12 months after termination.";
const CLEAN_BRIEF =
  "Build a responsive landing page, auth login with roles, PostgreSQL database CRUD backend, Stripe subscription billing, and Vercel deployment with QA testing.";
const CLEAN_CONTRACT =
  "40% upfront deposit, 30% staging demo, 30% on delivery. Includes two revision rounds per milestone; out-of-scope requests require a written change order. Payment Net 14 with 1.5% monthly late fee. IP transfers strictly upon full receipt of payment.";

// Terms a freelancer might push that are unfair to the client.
const GREEDY_TERMS =
  "100% upfront before any work starts. Contractor retains all intellectual property; Client receives a license only. Rates may change at any time.";

// --- A small JSON Schema check: the keywords result-v1.schema.json uses --------------------

function resolve(ref) {
  return ref.replace(/^#\//, "").split("/").reduce((node, key) => node[key], schema);
}

function typeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  return typeof value;
}

/** Errors for value against node, as "path: problem" strings. Empty when it matches. */
function validate(value, node, at = "$") {
  if (node.$ref) return validate(value, resolve(node.$ref), at);
  const errors = [];
  if (node.allOf) for (const sub of node.allOf) errors.push(...validate(value, sub, at));
  if (node.anyOf && !node.anyOf.some((sub) => validate(value, sub, at).length === 0)) {
    errors.push(`${at}: matches none of anyOf`);
  }
  if ("const" in node && value !== node.const) errors.push(`${at}: is not ${JSON.stringify(node.const)}`);
  if (node.enum && !node.enum.includes(value)) errors.push(`${at}: ${JSON.stringify(value)} is not in ${node.enum.join(", ")}`);
  if (node.type) {
    const types = [].concat(node.type);
    const actual = typeOf(value);
    if (!types.includes(actual) && !(actual === "integer" && types.includes("number"))) {
      errors.push(`${at}: is ${actual}, not ${types.join(" or ")}`);
      return errors;
    }
  }
  if (typeof value === "string" && node.pattern && !new RegExp(node.pattern).test(value)) {
    errors.push(`${at}: ${JSON.stringify(value)} does not match ${node.pattern}`);
  }
  if (typeof value === "number") {
    if (node.minimum !== undefined && value < node.minimum) errors.push(`${at}: is below ${node.minimum}`);
    if (node.maximum !== undefined && value > node.maximum) errors.push(`${at}: is above ${node.maximum}`);
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const key of node.required || []) if (!(key in value)) errors.push(`${at}: lacks ${key}`);
    for (const [key, sub] of Object.entries(node.properties || {})) {
      if (key in value) errors.push(...validate(value[key], sub, `${at}.${key}`));
    }
  }
  if (Array.isArray(value) && node.items) value.forEach((item, i) => errors.push(...validate(item, node.items, `${at}[${i}]`)));
  return errors;
}

function assertMatches(value, defName) {
  assert.deepEqual(validate(value, { $ref: `#/$defs/${defName}` }), [], `the result does not match ${defName}`);
  assert.deepEqual(validate(value, schema), [], "the result does not match the top-level schema");
}

// --- Reason codes and verdict ----------------------------------------------------------

test("codes come from rule pack IDs and stay upper-case snake case", () => {
  assert.equal(ruleCode("CLAUSE_", "premature_ip_transfer"), "CLAUSE_PREMATURE_IP_TRANSFER");
  assert.equal(ruleCode("SCOPE_RISK_", "vague-scope"), "SCOPE_RISK_VAGUE_SCOPE");
  const pattern = new RegExp(schema.$defs.code.pattern);
  for (const rule of [...pack.clauseRules, ...pack.scopeRiskSignals]) {
    assert.match(ruleCode("CLAUSE_", rule.id), pattern);
  }
});

test("a lowball budget is declined, with BUDGET_LOWBALL first", () => {
  const scope = analyzeScope(RISKY_BRIEF, { level: "mid", budgetUsd: 800 }, pack);
  assert.equal(scope.budgetStatus, "lowball");
  const flags = [...scopeFindings(scope), ...clauseFindings(scanContractClauses(RISKY_CONTRACT, pack))];
  const verdict = verdictFor(flags);
  assert.equal(verdict.recommendation, "decline");
  assert.equal(verdict.reasonCodes[0], CODES.BUDGET_LOWBALL);
  assert.ok(verdict.reasonCodes.includes("CLAUSE_PREMATURE_IP_TRANSFER"));
  assert.ok(verdict.reasonCodes.includes("CLAUSE_UNLIMITED_REVISIONS_CLAUSE"));
});

test("the clean preset is accepted, with only informational flags", () => {
  const scope = analyzeScope(CLEAN_BRIEF, { level: "mid", budgetUsd: 6500 }, pack);
  const flags = [...scopeFindings(scope), ...clauseFindings(scanContractClauses(CLEAN_CONTRACT, pack))];
  const verdict = verdictFor(flags);
  assert.equal(verdict.recommendation, "accept", JSON.stringify(flags));
  assert.deepEqual(verdict.reasonCodes, []);
  assert.ok(flags.some((f) => f.code === CODES.BUDGET_FAIR || f.code === CODES.BUDGET_ABOVE_CEILING));
});

test("a fair budget with a risky clause is negotiate, not decline", () => {
  const scope = analyzeScope(CLEAN_BRIEF, { level: "mid", budgetUsd: 6500 }, pack);
  const flags = [...scopeFindings(scope), ...clauseFindings(scanContractClauses(RISKY_CONTRACT, pack))];
  const verdict = verdictFor(flags);
  assert.equal(verdict.recommendation, "negotiate");
  assert.equal(flags.find((f) => f.code === "CLAUSE_PREMATURE_IP_TRANSFER").severity, "critical");
});

test("every budget status maps to its code", () => {
  const cases = { none: undefined, lowball: 800, tight: null, fair: null, above: null, check: 1e7 };
  const base = analyzeScope(CLEAN_BRIEF, { level: "mid" }, pack).fairFeeUsd;
  cases.tight = Math.floor(base.min * 0.9);
  cases.fair = base.likely;
  cases.above = base.max * 2;
  const expected = {
    none: "BUDGET_NOT_GIVEN", lowball: "BUDGET_LOWBALL", tight: "BUDGET_BELOW_FLOOR", fair: "BUDGET_FAIR",
    above: "BUDGET_ABOVE_CEILING", check: "BUDGET_CHECK_FIGURE",
  };
  for (const [status, budgetUsd] of Object.entries(cases)) {
    const scope = analyzeScope(CLEAN_BRIEF, { level: "mid", budgetUsd }, pack);
    assert.equal(scope.budgetStatus, status);
    assert.equal(scopeFindings(scope)[0].code, expected[status]);
  }
});

test("a budget with no brief is reported as such, not as missing", () => {
  const scope = analyzeScope("", { budgetUsd: 5000 }, pack);
  assert.equal(scope.budgetStatus, "no_brief");
  assert.equal(scopeFindings(scope)[0].code, CODES.BUDGET_NO_BRIEF);
});

test("a brief with no known feature is flagged SCOPE_UNSCOPED_BRIEF", () => {
  const scope = analyzeScope("Something nice for my cousin's bakery.", {}, pack);
  assert.ok(scopeFindings(scope).some((f) => f.code === CODES.SCOPE_UNSCOPED_BRIEF));
});

// --- The shared actions' results match the schema --------------------------------------

test("estimate_scope, scan_contract and draft_counter_proposal results match result-v1.schema.json", async () => {
  const estimate = await runWithFingerprint("estimate_scope", pack, { brief: RISKY_BRIEF, budgetUsd: 800 });
  assertMatches(estimate, "estimateResult");
  assert.equal(estimate.verdict.recommendation, "decline");

  const scan = await runWithFingerprint("scan_contract", pack, { contractText: RISKY_CONTRACT });
  assertMatches(scan, "scanResult");
  assert.ok(scan.findings[0].title, "the scan keeps its detailed clause findings");
  assert.ok(scan.flags.every((f) => f.source === "clause" || f.source === "missing_protection"));

  const counter = await runWithFingerprint("draft_counter_proposal", pack, { brief: RISKY_BRIEF, budgetUsd: 800, contractText: RISKY_CONTRACT });
  assertMatches(counter, "counterProposalResult");

  const refused = await runWithFingerprint("estimate_scope", pack, { brief: "" });
  assertMatches(refused, "refusal");
  assert.equal(refused.fingerprint, undefined);
});

test("Clause Guard's scan gives the same flags and verdict as Scope Desk's", async () => {
  const desk = await runWithFingerprint("scan_contract", pack, { contractText: RISKY_CONTRACT });
  const guard = clauseGuardScan(pack, RISKY_CONTRACT);
  assert.deepEqual(guard.flags, desk.flags);
  assert.deepEqual(guard.verdict, desk.verdict);
});

// --- Fingerprints and replay ------------------------------------------------------------

test("canonical JSON ignores key order and undefined fields", () => {
  assert.equal(canonicalJson({ b: 1, a: { d: [1, 2], c: undefined } }), canonicalJson({ a: { d: [1, 2] }, b: 1 }));
  assert.equal(canonicalJson({ b: 1, a: 2 }), '{"a":2,"b":1}');
});

test("the same inputs give the same fingerprint, whatever their spacing or default level", async () => {
  const a = await runWithFingerprint("estimate_scope", pack, { brief: `  ${RISKY_BRIEF}\n`, budgetUsd: 800 });
  const b = await runWithFingerprint("estimate_scope", pack, { brief: RISKY_BRIEF, level: "mid", budgetUsd: "800" });
  assert.deepEqual(a.fingerprint, b.fingerprint);
  assert.equal(a.fingerprint.engineVersion, ENGINE_VERSION);
  assert.equal(a.fingerprint.rulePackId, pack.id);
  assert.deepEqual(a.replayInputs, { brief: RISKY_BRIEF, level: "mid", budgetUsd: 800 });
});

test("different inputs or a different rule pack change the fingerprint", async () => {
  const base = await runWithFingerprint("estimate_scope", pack, { brief: RISKY_BRIEF, budgetUsd: 800 });
  const otherBudget = await runWithFingerprint("estimate_scope", pack, { brief: RISKY_BRIEF, budgetUsd: 900 });
  assert.notEqual(otherBudget.fingerprint.inputSha256, base.fingerprint.inputSha256);
  const changedPack = { ...pack, hourlyRatesUsd: { ...pack.hourlyRatesUsd, mid: { min: 1, max: 2 } } };
  const otherPack = await runWithFingerprint("estimate_scope", changedPack, { brief: RISKY_BRIEF, budgetUsd: 800 });
  assert.notEqual(otherPack.fingerprint.rulePackSha256, base.fingerprint.rulePackSha256);
});

test("where the result was served from doesn't change its hash", async () => {
  const result = await runWithFingerprint("scan_contract", pack, { contractText: RISKY_CONTRACT });
  const elsewhere = { ...result, source: "https://example.test/", resultSchema: "https://example.test/schema.json" };
  assert.equal(await hashResult(elsewhere), result.fingerprint.resultSha256);
});

test("replay_result reproduces an untouched result for every replayable action", async () => {
  const args = {
    estimate_scope: { brief: RISKY_BRIEF, budgetUsd: 800, usdToInr: 90 },
    scan_contract: { contractText: RISKY_CONTRACT },
    draft_counter_proposal: { brief: RISKY_BRIEF, budgetUsd: 800, contractText: RISKY_CONTRACT, title: "Quick Store" },
    evaluate_offer: { brief: CLEAN_BRIEF, budgetUsd: 12000, contractText: GREEDY_TERMS },
    compare_offers: { brief: CLEAN_BRIEF, freelancerOffer: { budgetUsd: 9000, contractText: CLEAN_CONTRACT }, clientOffer: { budgetUsd: 3000 } },
    diff_scope: { originalBrief: CLEAN_BRIEF, newRequest: "Drop the Stripe billing and add an AI chatbot." },
  };
  for (const action of REPLAYABLE_ACTIONS) {
    // A round trip through JSON, as a partner site would send it back.
    const result = JSON.parse(JSON.stringify(await runWithFingerprint(action, pack, args[action])));
    const replay = await replayResult(pack, { action, result });
    assert.equal(replay.status, "reproduced", `${action}: ${replay.message}`);
    assertMatches(replay, "replayResult");
  }
});

test("replay_result catches an edited result", async () => {
  const result = await runWithFingerprint("estimate_scope", pack, { brief: RISKY_BRIEF, budgetUsd: 800 });
  const edited = structuredClone(result);
  edited.verdict.recommendation = "accept";
  assert.equal((await replayResult(pack, { action: "estimate_scope", result: edited })).status, "result_differs");
  const cheaper = structuredClone(result);
  cheaper.fairFeeUsd.likely = 900;
  assert.equal((await replayResult(pack, { action: "estimate_scope", result: cheaper })).status, "result_differs");
});

test("replay_result names what changed: inputs, rule pack or engine", async () => {
  const result = await runWithFingerprint("estimate_scope", pack, { brief: RISKY_BRIEF, budgetUsd: 800 });

  const otherInputs = { ...result, replayInputs: { ...result.replayInputs, budgetUsd: 5000 } };
  assert.equal((await replayResult(pack, { action: "estimate_scope", result: otherInputs })).status, "inputs_differ");

  const changedPack = { ...pack, currency: { ...pack.currency, usdToInr: 50 } };
  assert.equal((await replayResult(changedPack, { action: "estimate_scope", result })).status, "rule_pack_differs");

  const oldEngine = { ...result, fingerprint: { ...result.fingerprint, engineVersion: "0.9.0" } };
  assert.equal((await replayResult(pack, { action: "estimate_scope", result: oldEngine })).status, "engine_differs");
});

test("replay_result works from a fingerprint and inputs alone", async () => {
  const result = await runWithFingerprint("scan_contract", pack, { contractText: RISKY_CONTRACT });
  const ok = await replayResult(pack, { action: "scan_contract", fingerprint: result.fingerprint, inputs: result.replayInputs });
  assert.equal(ok.status, "reproduced");
  const forged = { ...result.fingerprint, resultSha256: "0".repeat(64) };
  assert.equal(compareFingerprints(forged, result.fingerprint), "result_differs");
});

test("replay_result refuses an unknown action or a missing fingerprint", async () => {
  assert.equal((await replayResult(pack, { action: "verify_sow", result: {} })).ok, false);
  assert.equal((await replayResult(pack, { action: "scan_contract" })).ok, false);
  assert.equal((await replayResult(pack, { action: "scan_contract", fingerprint: { resultSha256: "x" }, inputs: {} })).ok, false);
});

test("replay_result is shared and read-only", () => {
  const replay = serviceActions().find((a) => a.name === "replay_result");
  assert.ok(replay, "replay_result is not registered");
  assert.equal(replay.effect, "read");
  assert.deepEqual(replay.inputSchema.properties.action.enum, [...REPLAYABLE_ACTIONS]);
});

test("every shared action's input schema passes the official runtime's checks", () => {
  for (const action of serviceActions()) {
    assert.doesNotThrow(() => checkSchema(action.inputSchema), `${action.name}'s inputSchema is refused by the runtime`);
  }
});

test("a result's fingerprint and replayInputs pass as replay_result arguments, as an agent sends them", async () => {
  const replay = serviceActions().find((a) => a.name === "replay_result");
  for (const [action, args] of [
    ["estimate_scope", { brief: RISKY_BRIEF }],
    ["estimate_scope", { brief: RISKY_BRIEF, budgetUsd: 800, usdToInr: 90 }],
    ["scan_contract", { contractText: RISKY_CONTRACT }],
    ["draft_counter_proposal", { brief: RISKY_BRIEF, budgetUsd: 800 }],
  ]) {
    const result = await runWithFingerprint(action, pack, args);
    const call = { action, fingerprint: result.fingerprint, inputs: result.replayInputs };
    assert.doesNotThrow(() => validateData(replay.inputSchema, call), `${action}: the runtime refuses the replay arguments`);
    const answer = await replayResult(pack, call);
    assert.equal(answer.status, "reproduced");
    assert.deepEqual(answer.result.verdict, result.verdict);
  }
});

// --- Missing-information questions (NEW_FEATURES.md #4) --------------------------------

const band = (r) => r.fairFeeUsd.max - r.fairFeeUsd.min;

test("every feature module has a question whose options split its hours without gaps", () => {
  for (const mod of pack.featureModules) {
    const options = mod.clarify?.options;
    assert.ok(mod.clarify?.question && options?.length >= 2, `${mod.id} has no clarifying question`);
    assert.equal(options[0].hoursMin, mod.hoursMin, `${mod.id}: the first option must start at the module's minimum`);
    assert.equal(options.at(-1).hoursMax, mod.hoursMax, `${mod.id}: the last option must end at the module's maximum`);
    options.forEach((o, i) => {
      assert.ok(o.hoursMin < o.hoursMax, `${mod.id}.${o.id} has an empty range`);
      if (i > 0) assert.equal(o.hoursMin, options[i - 1].hoursMax, `${mod.id}.${o.id} leaves a gap or overlap`);
    });
    assert.equal(new Set(options.map((o) => o.id)).size, options.length, `${mod.id} repeats an option id`);
  }
});

test("a vague brief gets questions, sorted by how much they narrow the range", async () => {
  const result = await runWithFingerprint("estimate_scope", pack, { brief: RISKY_BRIEF, budgetUsd: 800 });
  assertMatches(result, "estimateResult");
  const gains = result.missingInfo.map((q) => q.narrowsBandByUpToUsd);
  assert.deepEqual(gains, [...gains].sort((a, b) => b - a));
  assert.equal(result.missingInfo[0].code, "ASK_ECOMMERCE");
  assert.ok(result.missingInfo.every((q) => q.kind === "edit_brief" || q.options.length >= 2));
  assert.ok(result.missingInfo.some((q) => q.code === "ASK_VAGUE_SCOPE" && q.kind === "edit_brief"));
});

test("answering a question narrows the range and takes it off the list", async () => {
  const before = await runWithFingerprint("estimate_scope", pack, { brief: RISKY_BRIEF, budgetUsd: 800 });
  const q = before.missingInfo[0];
  const after = await runWithFingerprint("estimate_scope", pack, {
    brief: RISKY_BRIEF,
    budgetUsd: 800,
    answers: [{ code: q.code, choice: q.options[1].choice }],
  });
  assert.ok(band(after) < band(before), "the fee range did not narrow");
  assert.ok(!after.missingInfo.some((x) => x.code === q.code), "the answered question is still open");
  assert.deepEqual(after.answered.map((a) => [a.code, a.choice]), [[q.code, q.options[1].choice]]);
  const mod = after.detectedModules.find((m) => m.answer);
  assert.deepEqual([mod.hoursMin, mod.hoursMax], [q.options[1].hoursMin, q.options[1].hoursMax]);
});

test("the narrowest option narrows the range by about what the question promised", () => {
  const before = analyzeScope(CLEAN_BRIEF, { level: "mid" }, pack);
  for (const q of before.missingInfo.filter((x) => x.kind === "choose")) {
    const narrowest = q.options.reduce((a, b) => (b.hoursMax - b.hoursMin < a.hoursMax - a.hoursMin ? b : a));
    const after = analyzeScope(CLEAN_BRIEF, { level: "mid", answers: [{ code: q.code, choice: narrowest.choice }] }, pack);
    const gained = band(before) - band(after);
    // Hours are rounded after the buffer, so allow a rounding step at each end.
    assert.ok(Math.abs(gained - q.narrowsBandByUpToUsd) <= 2 * before.hourlyRateUsd.mid, `${q.code}: promised ${q.narrowsBandByUpToUsd}, gained ${gained}`);
  }
});

test("answers that match no open question are reported, not applied", () => {
  const scope = analyzeScope(CLEAN_BRIEF, {
    answers: [
      { code: "ASK_ECOMMERCE", choice: "small_catalog" },
      { code: "ASK_AUTH", choice: "no_such_choice" },
      { code: "ASK_PAYMENTS", choice: "one_time" },
    ],
  }, pack);
  assert.deepEqual(scope.answered.map((a) => a.code), ["ASK_PAYMENTS"]);
  assert.deepEqual(scope.ignoredAnswers, [
    { code: "ASK_ECOMMERCE", choice: "small_catalog" },
    { code: "ASK_AUTH", choice: "no_such_choice" },
  ]);
});

test("a brief with no known feature asks what v1 includes", () => {
  const scope = analyzeScope("Something nice for my cousin's bakery.", {}, pack);
  assert.equal(scope.missingInfo[0].code, "ASK_GENERAL_MVP");
  assert.equal(scope.missingInfo[0].kind, "edit_brief");
});

test("answers in any order give the same fingerprint, and replay with them", async () => {
  const answers = [
    { code: "ASK_PAYMENTS", choice: "subscriptions" },
    { code: "ASK_AUTH", choice: "email_one_role" },
  ];
  const a = await runWithFingerprint("estimate_scope", pack, { brief: CLEAN_BRIEF, answers });
  const b = await runWithFingerprint("estimate_scope", pack, { brief: CLEAN_BRIEF, answers: [...answers].reverse() });
  assert.deepEqual(a.fingerprint, b.fingerprint);
  assert.deepEqual(a.replayInputs.answers.map((x) => x.code), ["ASK_AUTH", "ASK_PAYMENTS"]);

  const replay = serviceActions().find((x) => x.name === "replay_result");
  const call = { action: "estimate_scope", fingerprint: a.fingerprint, inputs: a.replayInputs };
  assert.doesNotThrow(() => validateData(replay.inputSchema, call));
  assert.equal((await replayResult(pack, call)).status, "reproduced");

  const estimate = serviceActions().find((x) => x.name === "estimate_scope");
  assert.doesNotThrow(() => validateData(estimate.inputSchema, { brief: CLEAN_BRIEF, answers }));
});

test("answers reach the counter-proposal too", async () => {
  const plain = await runWithFingerprint("draft_counter_proposal", pack, { brief: RISKY_BRIEF, budgetUsd: 800 });
  const answered = await runWithFingerprint("draft_counter_proposal", pack, {
    brief: RISKY_BRIEF,
    budgetUsd: 800,
    answers: [{ code: "ASK_ECOMMERCE", choice: "small_catalog" }],
  });
  assert.ok(answered.fullScope.feeUsd.max < plain.fullScope.feeUsd.max);
});

test("answers that can't be read are refused", async () => {
  for (const answers of ["ASK_AUTH=basic", [{ code: "ASK_AUTH" }], Array(21).fill({ code: "A", choice: "b" })]) {
    const result = await runWithFingerprint("estimate_scope", pack, { brief: CLEAN_BRIEF, answers });
    assert.equal(result.ok, false, JSON.stringify(answers).slice(0, 40));
  }
});

test("evaluate_offer and compare_offers results match result-v1.schema.json", async () => {
  const evaluation = await runWithFingerprint("evaluate_offer", pack, { brief: CLEAN_BRIEF, budgetUsd: 12000, contractText: GREEDY_TERMS });
  assertMatches(evaluation, "evaluateResult");
  assert.equal(evaluation.verdict.recommendation, "decline");
  assert.equal(evaluation.verdict.reasonCodes[0], "BUDGET_OVERPRICED");
  const comparison = await runWithFingerprint("compare_offers", pack, {
    brief: CLEAN_BRIEF,
    freelancerOffer: { budgetUsd: 9000, contractText: CLEAN_CONTRACT },
    clientOffer: { budgetUsd: 3000, contractText: RISKY_CONTRACT },
  });
  assertMatches(comparison, "compareResult");
});

test("diff_scope results match result-v1.schema.json, whatever the status", async () => {
  for (const [newRequest, status] of [
    ["Drop the Stripe billing and add an AI chatbot.", "change_order"],
    ["Change the login to support roles", "likely_in_scope"],
    ["Please remove the Stripe billing.", "removal"],
    ["Make it pop", "unclear"],
  ]) {
    const result = await runWithFingerprint("diff_scope", pack, { originalBrief: CLEAN_BRIEF, newRequest });
    assert.equal(result.status, status, newRequest);
    assertMatches(result, "changeResult");
  }
});
