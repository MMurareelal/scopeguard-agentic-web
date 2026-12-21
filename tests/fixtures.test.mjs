// Data-driven tests over the shared test data in tests/fixtures/. Each fixture file holds
// inputs written the way clients and freelancers write them, with the result Fairscope
// should give, worked out by a person from the rule pack and the README's method. This file
// runs every case through the engine and, where an outside site could send it, through the
// shared site actions, so the page, the assistant and partner sites are held to one answer.
//
// To add a case, add it to the fixture file; tests/fixtures/README.md explains the format.
// A case with "knownIssue" records the right answer for a gap the engine has today, and
// runs as a todo test until the gap is fixed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { analyzeScope, MILESTONE_SPLIT } from "../packages/fairscope-rules/scope-rules.js";
import { scanContractClauses } from "../packages/fairscope-rules/clause-rules.js";
import { buildCounterProposal } from "../packages/fairscope-rules/counter-proposal.js";
import { compareOffers, evaluateOffer } from "../packages/fairscope-rules/referee.js";
import { scopeFindings, verdictFor } from "../packages/fairscope-rules/result-codes.js";
import { RECEIPT_MARKER, sealSow, verifySow } from "../packages/fairscope-rules/sow-integrity.js";
import {
  assertNoCanaryLeak,
  cleanBusinessName,
  consentLogEntry,
  describePartnerSharing,
  partnerForOrigin,
  redactContactDetails,
  redactSensitiveText,
} from "../packages/fairscope-rules/privacy-guard.js";
import { replayResult, runWithFingerprint, serviceActions, MAX_BRIEF_CHARS } from "../sites/scope-desk/scope-service.js";
import { clauseCatalog, scanContract as clauseGuardScan } from "../sites/clause-guard/clause-facts.js";
import { rateTiers } from "../sites/rate-benchmarker/rate-facts.js";
import {
  ROOT,
  expand,
  expectedClauseScore,
  expectedNumbers,
  fixture,
  pack,
  schemaErrors,
  sorted,
} from "./fixtures/lib.mjs";

/** The runtime's limit on one action result, in bytes. */
const RESULT_LIMIT_BYTES = 64 * 1024;

const bytes = (value) => Buffer.byteLength(JSON.stringify(value), "utf8");
const moduleId = new Map(pack.featureModules.map((m) => [m.label, m.id]));
const LEVELS = ["junior", "mid", "senior"];

/** Run a case as a test, or as a todo test when it records a known gap. */
function caseTest(name, c, fn) {
  return c.knownIssue ? test(name, { todo: c.knownIssue }, fn) : test(name, fn);
}

/** Check a shared action's result: the schema, the size limit, and that replay reproduces it. */
async function checkSharedResult(action, result) {
  assert.deepEqual(schemaErrors(result), [], `${action} result does not match result-v1.schema.json`);
  assert.ok(bytes(result) < RESULT_LIMIT_BYTES, `${action} result is ${bytes(result)} bytes, over the 64 KB limit`);
  if (result.fingerprint) {
    const replay = await replayResult(pack, { action, result });
    assert.equal(replay.status, "reproduced", `${action} result does not replay: ${replay.status}`);
  }
}

// --- The fixtures themselves --------------------------------------------------------------

test("every fixture file is valid JSON with unique case ids", () => {
  const dir = path.join(ROOT, "tests/fixtures");
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const data = fixture(name);
    const lists = Object.values(data).filter((v) => Array.isArray(v) && v.some((c) => c && typeof c === "object" && "id" in c));
    for (const list of lists) {
      const ids = list.map((c) => c.id);
      assert.equal(new Set(ids).size, ids.length, `${name} repeats a case id`);
    }
  }
});

test("each site's copy of the rules and rule pack is identical to packages/fairscope-rules", () => {
  const source = path.join(ROOT, "packages/fairscope-rules");
  const files = new Map([
    ...fs.readdirSync(source).filter((f) => /\.(js|json)$/.test(f)).map((f) => [f, path.join(source, f)]),
    ["default-web-dev.json", path.join(source, "rule-packs/default-web-dev.json")],
  ]);
  let compared = 0;
  for (const site of ["scope-desk", "rate-benchmarker", "clause-guard"]) {
    const dir = path.join(ROOT, "sites", site, "rules");
    for (const file of fs.readdirSync(dir)) {
      assert.ok(files.has(file), `sites/${site}/rules/${file} has no source in packages/fairscope-rules`);
      assert.equal(fs.readFileSync(path.join(dir, file), "utf8"), fs.readFileSync(files.get(file), "utf8"), `sites/${site}/rules/${file} differs from its source`);
      compared += 1;
    }
  }
  assert.ok(compared >= 18, `compared ${compared} files`);
});

// --- Briefs: the scope audit and estimate_scope -------------------------------------------

const briefs = fixture("briefs.json");

for (const c of briefs.cases) {
  const brief = expand(c.brief);
  const options = { ...briefs.defaults, ...(c.options || {}) };
  const e = c.expect;

  caseTest(`brief ${c.id} (${c.category})`, c, async () => {
    const scope = analyzeScope(brief, options, pack);
    const fit = scope.briefFit;

    if (e.fit) assert.equal(fit.status, e.fit, "brief fit");
    if (e.priced !== undefined) assert.equal(fit.priced, e.priced, "priced");
    if (e.nonWebWork) assert.deepEqual(fit.nonWebWork, e.nonWebWork, "non-web work named");
    if (e.typos) assert.deepEqual(fit.likelyTypos.map((t) => t.word), e.typos, "likely typos");
    if (fit.priced === false) {
      assert.match(scope.budgetAssessment, /^Not priced: /);
    }

    if (e.modules) {
      const found = scope.detectedModules.map((m) => m.id);
      assert.deepEqual(sorted(found), sorted(e.modules), "feature modules");
      for (const m of scope.detectedModules) {
        if (m.id !== "general_mvp") assert.ok(m.evidence && brief.includes(m.evidence.replace(/^…|…$/g, "").split(" ")[0]), `${m.id} has evidence from the brief`);
      }
    }
    if (e.signals) assert.deepEqual(sorted(scope.riskSignals.map((s) => s.id)), sorted(e.signals), "scope-creep signals");

    // The written numbers must be what the README's method gives for the listed modules
    // and signals, so a stale fixture fails here, not quietly.
    if (e.hours && e.modules?.length) {
      const n = expectedNumbers({ modules: e.modules, signals: e.signals || [], level: options.level, answers: options.answers });
      assert.deepEqual({ riskScore: e.riskScore, bufferMultiplier: e.bufferMultiplier, hours: e.hours, feeUsd: e.feeUsd },
        { riskScore: n.riskScore, bufferMultiplier: n.bufferMultiplier, hours: n.hours, feeUsd: n.feeUsd }, "the fixture's numbers follow the method");
    }
    if (e.riskScore !== undefined) assert.equal(scope.riskScore, e.riskScore, "risk score");
    if (e.riskLevel) assert.equal(scope.riskLevel, e.riskLevel, "risk level");
    if (e.bufferMultiplier !== undefined) assert.equal(scope.bufferMultiplier, e.bufferMultiplier, "buffer");
    if (e.hours) assert.deepEqual(scope.estimatedHours, e.hours, "hours");
    if (e.feeUsd) assert.deepEqual(scope.fairFeeUsd, e.feeUsd, "fee in USD");

    // INR follows the rate actually used.
    const rate = scope.exchangeRate.usdToInr;
    assert.equal(scope.fairFeeInr.likely, Math.round(scope.fairFeeUsd.likely * rate));
    if (e.exchangeRateSource) assert.equal(scope.exchangeRate.source, e.exchangeRateSource, "rate source");
    if (e.usdToInr !== undefined) assert.equal(rate, e.usdToInr, "rate used");
    if (e.exchangeWarning !== undefined) assert.equal(Boolean(scope.exchangeRate.warning), e.exchangeWarning, "rate warning");

    if (e.level) assert.equal(scope.experienceLevel, e.level, "level");
    if (e.budgetStatus) assert.equal(scope.budgetStatus, e.budgetStatus, "budget verdict");
    if (e.verdict) assert.equal(verdictFor(scopeFindings(scope)).recommendation, e.verdict, "verdict for agents");
    if (e.answered) assert.deepEqual(scope.answered.map((a) => a.code), e.answered, "answered questions");
    if (e.ignoredAnswers) assert.deepEqual(scope.ignoredAnswers.map((a) => a.code), e.ignoredAnswers, "ignored answers");
    if (e.questions) {
      const codes = scope.missingInfo.map((q) => q.code);
      for (const code of e.questions) assert.ok(codes.includes(code), `asks ${code}; asks ${codes}`);
    }

    // Milestones are 40/30/30 of their basis and add up to it.
    const sum = scope.recommendedMilestones.reduce((acc, m) => acc + m.amountUsd, 0);
    assert.equal(sum, Math.round(scope.milestoneBasisUsd));
    assert.deepEqual(scope.recommendedMilestones.map((m) => m.sharePct), MILESTONE_SPLIT.map((m) => m.sharePct));
    if (scope.budgetStatus === "lowball" || scope.budgetStatus === "tight") assert.equal(scope.milestoneBasis, "likely_fee", "a short budget is never split into milestones");

    // The shared action gives the same estimate, or refuses what the engine won't price.
    const sendable = brief.trim() && brief.trim().length <= MAX_BRIEF_CHARS && (options.level === undefined || LEVELS.includes(options.level));
    if (!sendable) {
      const refused = await runWithFingerprint("estimate_scope", pack, { brief, ...c.options });
      assert.equal(refused.ok, false, "the shared action refuses this input");
      return;
    }
    const shared = await runWithFingerprint("estimate_scope", pack, { brief, ...c.options });
    if (!fit.priced) {
      assert.equal(shared.ok, false);
      assert.equal(shared.briefFit.status, "not_priced");
      assert.deepEqual(schemaErrors(shared), []);
      return;
    }
    assert.equal(shared.ok, true);
    await checkSharedResult("estimate_scope", shared);
    assert.deepEqual(shared.estimatedHours, scope.estimatedHours);
    assert.deepEqual(shared.detectedModules.map((m) => m.label), scope.detectedModules.map((m) => m.label));
    // The shared action reads only a budget above 0 (see service.json).
    if (Number(options.budgetUsd) > 0) {
      assert.equal(shared.budgetStatus, scope.budgetStatus);
      if (e.verdict) assert.equal(shared.verdict.recommendation, e.verdict, "shared verdict");
    }
  });
}

// --- Contracts: the clause scan ------------------------------------------------------------

const contracts = fixture("contracts.json");

/** Apply a scan's redlines and add its missing protections, as the counter-proposal asks. */
function applyRedlines(text, scan) {
  let out = text;
  for (const f of scan.findings) out = out.replace(f.sentence, f.redline);
  return [out, ...scan.missingProtectionClauses.map((m) => m.clause)].join(" ");
}

for (const c of contracts.cases) {
  const text = expand(c.text, contracts);
  const e = c.expect;

  caseTest(`contract ${c.id} (${c.category})`, c, async () => {
    const scan = scanContractClauses(text, pack);
    assert.deepEqual(sorted(scan.findings.map((f) => f.id)), sorted(e.findings), "risky clauses");
    assert.deepEqual(sorted(scan.missingProtectionClauses.map((m) => m.id)), sorted(e.missing), "missing protections");
    if (e.level !== "NONE") {
      const method = expectedClauseScore(e.findings, e.missing);
      assert.deepEqual({ score: e.score, level: e.level }, method, "the fixture's score follows the method");
    }
    assert.equal(scan.clauseRiskScore, e.score, "clause risk score");
    assert.equal(scan.riskLevel, e.level, "risk level");
    for (const f of scan.findings) {
      assert.ok(f.redline && f.explanation, `${f.id} has a redline and an explanation`);
      assert.ok(f.sentence.length <= (e.maxSentenceChars ?? 402), `${f.id} quotes ${f.sentence.length} characters`);
    }

    // Applying the redlines and adding the protections leaves nothing to flag, as long as
    // each finding quoted its whole sentence.
    if (scan.findings.length && scan.findings.every((f) => text.replace(/\s+/g, " ").includes(f.sentence))) {
      const fixed = scanContractClauses(applyRedlines(text.replace(/\s+/g, " "), scan), pack);
      assert.deepEqual(fixed.findings.map((f) => f.id), [], "the redlined contract still has risky clauses");
      assert.deepEqual(fixed.missingProtectionClauses.map((m) => m.id), [], "the redlined contract still lacks protections");
    }

    // Scope Desk's and Clause Guard's shared scans agree with the engine and each other.
    if (text.trim() && text.trim().length <= 20000) {
      const desk = await runWithFingerprint("scan_contract", pack, { contractText: text });
      const guard = clauseGuardScan(pack, text);
      assert.equal(desk.ok, true);
      await checkSharedResult("scan_contract", desk);
      assert.equal(desk.clauseRiskScore, scan.clauseRiskScore);
      assert.deepEqual(guard.flags, desk.flags);
      assert.deepEqual(guard.verdict, desk.verdict);
      const blocking = scan.findings.some((f) => f.severity !== "low") || scan.missingProtectionClauses.length > 0;
      assert.equal(desk.verdict.recommendation, blocking ? "negotiate" : "accept", "a low-severity clause alone is informational");
    }
  });
}

// --- Counter-proposals ----------------------------------------------------------------------

const counters = fixture("counter-proposals.json");

for (const c of counters.cases) {
  const brief = c.briefText ?? counters.briefs[c.brief];
  const contractText = c.contract ? counters.contracts[c.contract] : "";
  const e = c.expect;

  caseTest(`counter-proposal ${c.id}`, c, async () => {
    const scope = analyzeScope(brief, { level: "mid", budgetUsd: c.budgetUsd }, pack);
    const clauses = contractText ? scanContractClauses(contractText, pack) : null;
    const p = buildCounterProposal({ scope, clauses, title: "Fixture project" });
    const shared = await runWithFingerprint("draft_counter_proposal", pack, { brief, budgetUsd: c.budgetUsd, contractText, title: "Fixture project" });
    if (e.ok === false) {
      assert.equal(p.ok, false);
      assert.equal(shared.ok, false);
      return;
    }
    assert.equal(p.ok, true);
    if (e.decision) assert.equal(p.decision, e.decision, "decision");
    for (const key of ["revisedBudgetUsd", "totalAllPhasesUsd", "phase1OverBudget"]) {
      if (e[key] !== undefined) assert.equal(p[key], e[key], key);
    }
    (e.phases || []).forEach((want, i) => {
      const got = p.phases[i];
      assert.ok(got, `phase ${i + 1} exists`);
      if (want.name) assert.equal(got.name, want.name);
      if (want.modules) assert.deepEqual(got.modules.map((label) => moduleId.get(label)), want.modules, `${want.name} modules`);
      if (want.hours) assert.deepEqual([got.hours.min, got.hours.max], want.hours, `${want.name} hours`);
      if (want.feeUsd !== undefined) assert.equal(got.feeUsd, want.feeUsd, `${want.name} fee`);
      if (want.quoteUsd !== undefined) assert.equal(got.quoteUsd, want.quoteUsd, `${want.name} quote`);
      if (want.milestones) assert.deepEqual(got.milestones.map((m) => m.amountUsd), want.milestones, `${want.name} milestones`);
    });
    if (e.phases) assert.equal(p.phases.length, e.phases.length, "number of phases");
    for (const phase of p.phases) {
      assert.equal(phase.milestones.reduce((acc, m) => acc + m.amountUsd, 0), phase.quoteUsd, "milestones add up to the quote");
      if (p.decision !== "full_scope") assert.equal(phase.quoteUsd % 50, 0, "quotes are rounded to $50");
    }
    if (p.phases.length > 1) {
      assert.ok(p.phases.every((ph) => ph.modules.includes("Deployment, Testing & Handoff") || !scope.detectedModules.some((m) => m.id === "deployment_qa")));
    }
    if (e.clarifications !== undefined) assert.equal(p.clarifications.length, e.clarifications);
    if (e.clauseChanges !== undefined) assert.equal(p.clauseChanges.length, e.clauseChanges, "clause changes");
    if (e.addedClauses !== undefined) assert.equal(p.addedClauses.length, e.addedClauses, "protections added");
    if (e.changeIds) assert.deepEqual(p.clauseChanges.map((ch) => ch.ids), e.changeIds);
    if (e.changeSeverity) assert.deepEqual(p.clauseChanges.map((ch) => ch.severity), e.changeSeverity);
    if (e.diffLines) {
      const lines = p.redlineDiff.split("\n");
      assert.equal(lines.filter((l) => l.startsWith("- ")).length, e.diffLines.removed, "diff lines removed");
      assert.equal(lines.filter((l) => l.startsWith("+ ")).length, e.diffLines.added, "diff lines added");
    }
    for (const words of e.messageIncludes || []) assert.ok(p.message.includes(words), `the message says “${words}”`);
    assert.doesNotMatch(p.message, /undefined|NaN/);

    assert.equal(shared.ok, true);
    await checkSharedResult("draft_counter_proposal", shared);
    assert.equal(shared.revisedBudgetUsd, p.revisedBudgetUsd);
    assert.equal(shared.message, p.message);
  });
}

// --- The referee ----------------------------------------------------------------------------

const offers = fixture("offers.json");
const terms = (key) => (key ? offers.terms[key] : undefined);

for (const c of offers.evaluate) {
  const e = c.expect;
  const args = { brief: c.brief ?? offers.brief, level: "mid", budgetUsd: c.budgetUsd, contractText: terms(c.terms) };

  caseTest(`referee evaluates ${c.id}`, c, async () => {
    const r = evaluateOffer(pack, args);
    for (const key of ["score", "priceScore", "termsScore", "status", "favors"]) {
      if (e[key] !== undefined) assert.equal(r.fairness[key], e[key], key);
    }
    if (e.harm) assert.deepEqual(r.fairness.harm, e.harm, "harm");
    if (e.flags) assert.deepEqual(sorted(r.flags.map((f) => f.code)), sorted(e.flags), "flags");
    for (const [code, side] of Object.entries(e.harms || {})) {
      assert.equal(r.flags.find((f) => f.code === code)?.harms, side, `${code} harms ${side}`);
    }
    if (e.counterPriceUsd !== undefined) assert.equal(r.counterOffer.priceUsd, e.counterPriceUsd, "counter-offer price");
    assert.equal(r.counterOffer.milestones.reduce((acc, m) => acc + m.amountUsd, 0), r.counterOffer.priceUsd);
    if (e.clauseChanges !== undefined) assert.equal(r.counterOffer.clauseChanges.length, e.clauseChanges);
    if (e.addClauses !== undefined) assert.equal(r.counterOffer.addClauses.length, e.addClauses);

    const shared = await runWithFingerprint("evaluate_offer", pack, args);
    assert.equal(shared.ok, true);
    await checkSharedResult("evaluate_offer", shared);
    assert.deepEqual(shared.fairness, r.fairness);
    if (e.verdict) assert.equal(shared.verdict.recommendation, e.verdict, "verdict for agents");
  });
}

for (const c of offers.compare) {
  const e = c.expect;
  const side = (o) => ({ budgetUsd: o.budgetUsd, ...(o.terms ? { contractText: terms(o.terms) } : {}) });
  const args = { brief: offers.brief, level: "mid", freelancerOffer: side(c.freelancer), clientOffer: side(c.client) };

  caseTest(`referee compares ${c.id}`, c, async () => {
    const r = compareOffers(pack, args);
    for (const key of ["closerToFair", "priceGapUsd", "agreement"]) {
      if (e[key] !== undefined) assert.equal(r[key], e[key], key);
    }
    if (e.settlementPriceUsd !== undefined) assert.equal(r.settlement.priceUsd, e.settlementPriceUsd, "settlement price");
    if (e.freelancerMovesUsd !== undefined) assert.equal(r.settlement.freelancerMovesUsd, e.freelancerMovesUsd);
    if (e.clientMovesUsd !== undefined) assert.equal(r.settlement.clientMovesUsd, e.clientMovesUsd);
    if (e.freelancerScore !== undefined) assert.equal(r.freelancer.fairness.score, e.freelancerScore);
    if (e.clientScore !== undefined) assert.equal(r.client.fairness.score, e.clientScore);
    if (e.clauseChanges) assert.deepEqual(r.settlement.clauseChanges.map((x) => x.code), e.clauseChanges, "settlement clause changes, each once");
    if (e.addClauses) assert.deepEqual(r.settlement.addClauses.map((x) => x.code), e.addClauses, "settlement protections, each once");
    // The settlement price is always inside the fair range and a quote step.
    assert.ok(r.settlement.priceUsd >= r.fairFeeUsd.min && r.settlement.priceUsd <= r.fairFeeUsd.max);
    assert.equal(r.settlement.priceUsd % 50, 0);
    assert.equal(r.settlement.milestones.reduce((acc, m) => acc + m.amountUsd, 0), r.settlement.priceUsd);

    const shared = await runWithFingerprint("compare_offers", pack, args);
    assert.equal(shared.ok, true);
    await checkSharedResult("compare_offers", shared);
    assert.equal(shared.agreement, r.agreement);
  });
}

for (const c of offers.refused) {
  test(`referee refuses ${c.id}`, async () => {
    const result = await runWithFingerprint(c.action, pack, expand(c.args));
    assert.equal(result.ok, false);
    assert.ok(result.reason.includes(c.reason), `reason “${result.reason}” should mention “${c.reason}”`);
    assert.deepEqual(schemaErrors(result), []);
  });
}

// --- SOW lock, seal and verify ----------------------------------------------------------------

const sow = fixture("sow.json");
const verifyAction = serviceActions().find((a) => a.name === "verify_sow");

async function sealed(body = sow.body) {
  return sealSow(body, { lockedAt: sow.lockedAt, rulePackId: sow.rulePackId });
}

async function mutate(kind) {
  const { document } = await sealed();
  const at = document.indexOf(RECEIPT_MARKER);
  switch (kind) {
    case "none": return document;
    case "editAbove": return document.replace("$3,900", "$3,800");
    case "appendBelow": return `${document}\nAlso: Client gets free hosting forever.\n`;
    case "removeMarker": return document.replace(RECEIPT_MARKER, "");
    case "truncate": return document.slice(0, at);
    case "swapHash": return document.replace(/`[0-9a-f]{64}`/, `\`${"0".repeat(64)}\``);
    case "crlf": return document.replace(/\n/g, "\r\n");
    case "trailingSpaces": return document.split("\n").map((l) => `${l}   `).join("\n");
    case "bom": return `\uFEFF${document}`;
    case "nfd": return document.normalize("NFD");
    case "resealEdited": return (await sealed(sow.body.replace("$3,900", "$3,800"))).document;
    case "empty": return "";
    case "oversize": return "x".repeat(50001);
    default: throw new Error(`Unknown mutation ${kind}`);
  }
}

async function keptCode(kind) {
  if (!kind) return undefined;
  const { receipt } = await sealed();
  const hex = receipt.sha256;
  return {
    shortCode: receipt.shortCode,
    shortCodeNoDashesUpper: receipt.shortCode.replace(/-/g, "").toUpperCase(),
    shortCodeSpaced: receipt.shortCode.replace(/-/g, " "),
    fullHash: hex,
    fullHashPlus: `${hex}ab`,
    eightHex: hex.slice(0, 8),
    wrongCode: `${hex[0] === "f" ? "0" : "f"}${hex.slice(1, 12)}`,
  }[kind];
}

for (const c of sow.cases) {
  caseTest(`SOW verify ${c.id}`, c, async () => {
    const text = await mutate(c.mutation);
    const code = await keptCode(c.kept);
    const result = await verifySow(text, code);
    assert.equal(result.ok, c.expect.ok, JSON.stringify(result));
    if (c.expect.status) assert.equal(result.status, c.expect.status, "status");
    if (c.expect.checkedAgainstKeptCode !== undefined) assert.equal(result.checkedAgainstKeptCode, c.expect.checkedAgainstKeptCode);
    if (c.expect.reason) assert.ok(result.reason.includes(c.expect.reason), result.reason);
    if (c.expect.message) assert.ok(result.message.includes(c.expect.message), result.message);
    // The shared action gives the same answer.
    assert.deepEqual(await verifyAction.execute({ sowText: text, expectedCode: code }), result);
  });
}

test("SOW: sealing is deterministic for the same text and time, and refuses a sealed file", async () => {
  const a = await sealed();
  const b = await sealed();
  assert.equal(a.document, b.document);
  assert.match(a.receipt.shortCode, /^[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}$/);
  await assert.rejects(sealSow(a.document, { lockedAt: sow.lockedAt }), /already sealed/);
});

// --- Shared scope check, as another site calls it --------------------------------------------

const service = fixture("service.json");

for (const c of service.cases) {
  const args = expand(c.args);

  caseTest(`shared action ${c.action}: ${c.id}`, c, async () => {
    const run = async (a) => {
      if (c.action === "clause_guard_scan") return clauseGuardScan(pack, a.contractText);
      if (c.action === "replay_result") return replayResult(pack, a);
      return runWithFingerprint(c.action, pack, a);
    };
    const result = await run(args);
    if (c.refused) {
      assert.equal(result.ok, false, `expected a refusal, got ${JSON.stringify(result).slice(0, 200)}`);
      assert.ok(result.reason.includes(c.refused), `reason “${result.reason}” should mention “${c.refused}”`);
      if (c.action !== "clause_guard_scan") assert.deepEqual(schemaErrors(result), []);
      if (c.expect?.briefFitStatus) assert.equal(result.briefFit.status, c.expect.briefFitStatus);
      return;
    }
    const e = c.expect || {};
    assert.equal(result.ok, true, result.reason);
    if (c.action !== "clause_guard_scan") await checkSharedResult(c.action, result);
    assert.ok(bytes(result) < RESULT_LIMIT_BYTES, `${bytes(result)} bytes`);
    if (e.budgetStatus) assert.equal(result.budgetStatus, e.budgetStatus);
    if (e.exchangeRateSource) assert.equal(result.exchangeRate.source, e.exchangeRateSource);
    if (e.exchangeWarning !== undefined) assert.equal(Boolean(result.exchangeRate.warning), e.exchangeWarning);
    if (e.verdict) assert.equal(result.verdict.recommendation, e.verdict);
    if (e.reasonCodes) assert.deepEqual(result.verdict.reasonCodes, e.reasonCodes);
    if (e.findings) assert.deepEqual(result.findings.map((f) => f.id), e.findings);
    if (e.findingCount !== undefined) assert.equal(result.findings.length, e.findingCount);
    if (e.titleLength !== undefined) assert.equal(result.title.length, e.titleLength);
    if (e.clauseChanges !== undefined) assert.equal(result.clauseChanges.length, e.clauseChanges);
    if (e.addedClauses !== undefined) assert.equal(result.addedClauses.length, e.addedClauses);
    if (e.sameFlagsAsDesk) {
      const desk = await runWithFingerprint("scan_contract", pack, args);
      assert.deepEqual(result.flags, desk.flags);
    }
    if (c.sameFingerprintAs) {
      const other = await runWithFingerprint(c.action, pack, c.sameFingerprintAs);
      assert.deepEqual(other.fingerprint, result.fingerprint);
    }
  });
}

// --- Privacy guard ----------------------------------------------------------------------------

const privacy = fixture("privacy.json");

for (const c of privacy.redact) {
  test(`privacy: redact ${c.id}`, () => {
    const out = redactContactDetails(c.text);
    assert.equal(out.text, c.expect);
    assert.equal(out.removed, c.removed);
  });
}

for (const c of privacy.secrets) {
  test(`privacy: private values ${c.id}`, () => {
    assert.equal(redactSensitiveText(c.text, c.secrets), c.expect);
  });
}

for (const c of privacy.businessNames) {
  test(`privacy: business name ${c.id}`, () => {
    const name = cleanBusinessName(expand(c.value));
    if (c.expect !== undefined) assert.equal(name, c.expect);
    if (c.expectLength !== undefined) assert.equal(name.length, c.expectLength);
  });
}

for (const c of privacy.consent) {
  test(`privacy: consent log ${c.id}`, () => {
    const now = new Date("2026-12-19T12:00:00Z");
    const entry = consentLogEntry(expand(c.info), c.secrets || [], now);
    const e = c.expect;
    for (const key of ["partner", "origin", "decision", "request", "source"]) {
      if (e[key] !== undefined) assert.equal(entry[key], e[key], key);
    }
    if (e.requestStartsWith) assert.ok(entry.request.startsWith(e.requestStartsWith), entry.request);
    if (e.requestMaxLength) assert.ok(entry.request.length <= e.requestMaxLength);
    assert.equal(entry.timestamp, now.toISOString());
    assert.doesNotMatch(JSON.stringify(entry), /@[a-z]+\.[a-z]+|\d{3}[ -]\d{3}[ -]\d{4}/i, "no contact details in the log");
  });
}

test("privacy: only the four partners' exact origins are known", () => {
  for (const c of privacy.partners) {
    assert.equal(partnerForOrigin(c.origin)?.key ?? null, c.key, c.origin);
  }
});

for (const c of privacy.panel) {
  test(`privacy: panel preview ${c.id}`, () => {
    const rows = Object.fromEntries(describePartnerSharing(expand(c.state)).map((r) => [r.key, r.preview]));
    const e = c.expect;
    for (const key of ["rates", "clauses", "contractlens", "counterparty"]) {
      if (e[key] !== undefined) assert.equal(rows[key], e[key], key);
    }
    if (e.contractlensIncludes) assert.ok(rows.contractlens.includes(e.contractlensIncludes), rows.contractlens);
    if (e.clausesIncludes) assert.ok(rows.clauses.includes(e.clausesIncludes), rows.clauses);
  });
}

for (const c of privacy.canary) {
  test(`privacy: leak check ${c.id}`, () => {
    if (c.throws) assert.throws(() => assertNoCanaryLeak(c.payload, c.forbidden), /blocked an outbound leak/);
    else assert.equal(assertNoCanaryLeak(c.payload, c.forbidden), true);
  });
}

// --- Peer sites --------------------------------------------------------------------------------

const peers = fixture("peer-sites.json");

test("Rate Desk's get_rate_tiers publishes the expected tiers, buffers and split", () => {
  const facts = rateTiers(pack);
  assert.deepEqual(facts.hourlyRateTiers, peers.rateTiers);
  assert.equal(facts.usdToInr, peers.usdToInr);
  assert.equal(facts.moduleBaselineHours.length, peers.moduleCount);
  assert.deepEqual(facts.effortBuffers, peers.effortBuffers);
  assert.deepEqual(facts.milestoneSplit.map((m) => m.sharePct), peers.milestoneSplit);
  assert.ok(bytes(facts) < RESULT_LIMIT_BYTES);
});

test("Clause Guard's get_clause_catalog lists every rule with its severity", () => {
  const catalog = clauseCatalog(pack);
  assert.deepEqual(catalog.riskyClauses.map((r) => r.id), peers.clauseCatalog.ids);
  assert.equal(catalog.expectedProtections.length, peers.clauseCatalog.expectedProtections);
  const severities = {};
  for (const r of catalog.riskyClauses) severities[r.severity] = (severities[r.severity] || 0) + 1;
  assert.deepEqual(severities, peers.clauseCatalog.severities);
  assert.ok(bytes(catalog) < RESULT_LIMIT_BYTES);
});

for (const [site, names] of Object.entries(peers.actions)) {
  test(`${site} registers exactly ${names.join(", ")}, all reads`, async () => {
    const list = [];
    const mod = await import(pathToFileURL(path.join(ROOT, "sites", site, "site-actions.js")).href);
    mod.registerActions({ register: (definition) => list.push(definition) });
    assert.deepEqual(list.map((a) => a.name), names);
    assert.ok(list.every((a) => a.effect === "read"));
  });
}
