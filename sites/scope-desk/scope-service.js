/**
 * Fairscope's scope check as a service: the estimate and clause scan run on text the
 * caller gives, not on this page's fields. Registered on the page (site-actions.js) and
 * shared with other agent sites (bridge/bridge-actions.js), so a marketplace or agency
 * site's assistant can check a brief or a contract with Fairscope's rules.
 * Changes nothing, stores nothing, and keeps no copy of the text it is given.
 */
import { analyzeScope, MAX_ANSWERS } from "./rules/scope-rules.js";
import { scanContractClauses } from "./rules/clause-rules.js";
import { buildCounterProposal } from "./rules/counter-proposal.js";
import { MAX_SOW_CHARS, verifySow } from "./rules/sow-integrity.js";
import { clauseFindings, scopeFindings, verdictFor } from "./rules/result-codes.js";
import { compareFingerprints, fingerprintResult, hashResult } from "./rules/fingerprint.js";
import { compareOffers, evaluateOffer } from "./rules/referee.js";
import { checkChangeRequest } from "./rules/change-request.js";
import { nextOffer, ROLES } from "./rules/negotiation.js";

export const RULE_PACK_URL = new URL("./rules/default-web-dev.json", import.meta.url).href;
export const RESULT_SCHEMA_URL = new URL("./rules/result-v1.schema.json", import.meta.url).href;
export const PAGE_URL = new URL("./", import.meta.url).href;

/** The longest brief and contract text accepted, to keep partner calls small. */
export const MAX_BRIEF_CHARS = 8000;
export const MAX_CONTRACT_CHARS = 20000;
export const MAX_TITLE_CHARS = 120;

/** The longest SOW diff_scope compares: a replayable result carries its inputs, and the
 * runtime caps a result at 64 KB. */
export const MAX_BASELINE_SOW_CHARS = 20000;

const LEVELS = ["junior", "mid", "senior"];

/** The actions whose results carry a fingerprint and can be replayed. */
export const REPLAYABLE_ACTIONS = Object.freeze(["estimate_scope", "scan_contract", "draft_counter_proposal", "evaluate_offer", "compare_offers", "diff_scope"]);

/**
 * Fetch the published rule pack.
 *
 * :return: A promise of the rule pack object.
 * :raises Error: When the rule pack cannot be read.
 */
export async function loadRulePack() {
  const response = await fetch(RULE_PACK_URL);
  if (!response.ok) {
    throw new Error(`The rule pack answered ${response.status}.`);
  }
  return response.json();
}

/**
 * Check a text argument.
 *
 * :param value: The argument.
 * :param label: Its name in the reason.
 * :param max: The longest length allowed.
 * :return: {text} or {reason}.
 */
function checkText(value, label, max) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) {
    return { reason: `Give the ${label} to check.` };
  }
  if (text.length > max) {
    return { reason: `The ${label} is ${text.length} characters; at most ${max} are accepted.` };
  }
  return { text };
}

/**
 * The budget and exchange rate as the engine reads them: a budget only when it is a number
 * above 0, and a rate only when it is a number. A rate outside USD_TO_INR_LIMITS is kept, so
 * the result carries the engine's warning that it was set aside for the rule pack default.
 * Anything else is left out, which means "not given" (for the rate: the rule pack's default,
 * which the rule pack hash covers). Left out, not null, because action arguments can't carry
 * null.
 */
function moneyInputs(args) {
  const money = {};
  const budget = Number(args.budgetUsd);
  if (args.budgetUsd !== undefined && args.budgetUsd !== null && args.budgetUsd !== "" && Number.isFinite(budget) && budget > 0) {
    money.budgetUsd = budget;
  }
  const rate = Number(args.usdToInr);
  if (args.usdToInr !== undefined && args.usdToInr !== null && args.usdToInr !== "" && Number.isFinite(rate)) {
    money.usdToInr = rate;
  }
  return money;
}

/** The longest question code or choice ID accepted in an answer. */
const MAX_ANSWER_CHARS = 64;

/**
 * Answers to clarifying questions, as the engine reads them: {code, choice} pairs with
 * two short strings, the first answer per code, sorted by code so the same answers in
 * any order give the same fingerprint. Left out when there are none.
 *
 * :return: {answers} or {} when none are given; {reason} when they can't be read.
 */
function answerInputs(args) {
  if (args.answers === undefined || args.answers === null) return {};
  if (!Array.isArray(args.answers) || args.answers.length > MAX_ANSWERS) {
    return { reason: `answers must be a list of at most ${MAX_ANSWERS} {code, choice} pairs.` };
  }
  const byCode = new Map();
  for (const a of args.answers) {
    const ok = a && typeof a.code === "string" && typeof a.choice === "string"
      && a.code.length <= MAX_ANSWER_CHARS && a.choice.length <= MAX_ANSWER_CHARS;
    if (!ok) {
      return { reason: "Each answer needs a code (such as ASK_AUTH) and a choice from that question's options." };
    }
    const code = a.code.trim();
    if (!byCode.has(code)) byCode.set(code, a.choice.trim());
  }
  const answers = [...byCode].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)).map(([code, choice]) => ({ code, choice }));
  return answers.length ? { answers } : {};
}

/** The answers argument, for every action that estimates a brief. */
export const ANSWERS_SCHEMA = {
  type: "array",
  maxItems: MAX_ANSWERS,
  description: "Answers to questions from an earlier result's missingInfo, to narrow the estimate: each {code, choice}.",
  items: {
    type: "object",
    additionalProperties: false,
    properties: {
      code: { type: "string", maxLength: MAX_ANSWER_CHARS, description: "The question's code, such as ASK_AUTH." },
      choice: { type: "string", maxLength: MAX_ANSWER_CHARS, description: "One of that question's option choices." },
    },
    required: ["code", "choice"],
  },
};

/**
 * Each replayable action's inputs, normalized to exactly what the engine uses: text
 * trimmed, defaults filled in, and values the engine ignores set to null. Two calls whose
 * normalized inputs are equal always give the same result, so the fingerprint hashes these.
 * Each returns {inputs} or {reason} when the input is refused.
 */
const NORMALIZE = {
  estimate_scope(args) {
    const brief = checkText(args.brief, "project brief", MAX_BRIEF_CHARS);
    if (brief.reason) return { reason: brief.reason };
    if (args.level !== undefined && !LEVELS.includes(args.level)) {
      return { reason: `level must be one of ${LEVELS.join(", ")}.` };
    }
    const answers = answerInputs(args);
    if (answers.reason) return { reason: answers.reason };
    return { inputs: { brief: brief.text, level: args.level || "mid", ...moneyInputs(args), ...answers } };
  },
  scan_contract(args) {
    const contract = checkText(args.contractText, "contract text", MAX_CONTRACT_CHARS);
    if (contract.reason) return { reason: contract.reason };
    return { inputs: { contractText: contract.text } };
  },
  draft_counter_proposal(args) {
    const scope = NORMALIZE.estimate_scope(args);
    if (scope.reason) return scope;
    let contractText = "";
    if (args.contractText !== undefined && String(args.contractText).trim()) {
      const contract = checkText(args.contractText, "contract text", MAX_CONTRACT_CHARS);
      if (contract.reason) return { reason: contract.reason };
      contractText = contract.text;
    }
    const title = typeof args.title === "string" ? args.title.trim().slice(0, MAX_TITLE_CHARS) : "";
    return { inputs: { ...scope.inputs, contractText, title } };
  },
};

/**
 * One side's offer: a price above 0, and the offered terms when given.
 *
 * :param offer: {budgetUsd, contractText}.
 * :param label: How to name it in a reason, such as "the client's offer".
 * :return: {offer} or {reason}.
 */
function offerInputs(offer, label) {
  if (!offer || typeof offer !== "object") return { reason: `Give ${label} as {budgetUsd, contractText}.` };
  const { budgetUsd } = moneyInputs(offer);
  if (budgetUsd === undefined) return { reason: `Give ${label}'s price as budgetUsd, a number above 0.` };
  const normalized = { budgetUsd };
  if (offer.contractText !== undefined && String(offer.contractText).trim()) {
    const contract = checkText(offer.contractText, `terms in ${label}`, MAX_CONTRACT_CHARS);
    if (contract.reason) return { reason: contract.reason };
    normalized.contractText = contract.text;
  }
  return { offer: normalized };
}

NORMALIZE.evaluate_offer = (args) => {
  const scope = NORMALIZE.estimate_scope(args);
  if (scope.reason) return scope;
  const offer = offerInputs(args, "the offer");
  if (offer.reason) return offer;
  return { inputs: { ...scope.inputs, ...offer.offer } };
};

NORMALIZE.compare_offers = (args) => {
  const scope = NORMALIZE.estimate_scope({ ...args, budgetUsd: undefined });
  if (scope.reason) return scope;
  const freelancer = offerInputs(args.freelancerOffer, "the freelancer's offer");
  if (freelancer.reason) return freelancer;
  const client = offerInputs(args.clientOffer, "the client's offer");
  if (client.reason) return client;
  return { inputs: { ...scope.inputs, freelancerOffer: freelancer.offer, clientOffer: client.offer } };
};

NORMALIZE.diff_scope = (args) => {
  const request = checkText(args.newRequest, "new request", MAX_BRIEF_CHARS);
  if (request.reason) return request;
  if (args.level !== undefined && !LEVELS.includes(args.level)) {
    return { reason: `level must be one of ${LEVELS.join(", ")}.` };
  }
  const hasSow = args.sowText !== undefined && String(args.sowText).trim();
  const baseline = hasSow
    ? checkText(args.sowText, "SOW", MAX_BASELINE_SOW_CHARS)
    : checkText(args.originalBrief, "sealed SOW or the original brief", MAX_BRIEF_CHARS);
  if (baseline.reason) return baseline;
  const { usdToInr } = moneyInputs(args);
  return {
    inputs: {
      newRequest: request.text,
      ...(hasSow ? { sowText: baseline.text } : { originalBrief: baseline.text }),
      ...(args.level ? { level: args.level } : {}),
      ...(usdToInr === undefined ? {} : { usdToInr }),
    },
  };
};

/**
 * The refusal for a brief Fairscope doesn't price (not web work, or not in English), so no
 * action makes up a web estimate, an offer or a verdict for it.
 *
 * :param scope: The analyzeScope result.
 * :return: {ok: false, reason, briefFit, source}, or null when the brief is priced.
 */
function notPriced(scope) {
  if (!scope.briefFit || scope.briefFit.priced) return null;
  return { ok: false, reason: scope.briefFit.reason, briefFit: scope.briefFit, source: PAGE_URL };
}

/** Each replayable action, run on normalized inputs. Pure. */
const RUN = {
  estimate_scope(pack, inputs) {
    const scope = analyzeScope(inputs.brief, inputs, pack);
    const refusal = notPriced(scope);
    if (refusal) return refusal;
    const flags = scopeFindings(scope);
    return {
      ok: true,
      rulePackId: scope.rulePackId,
      briefFit: scope.briefFit,
      experienceLevel: scope.experienceLevel,
      verdict: verdictFor(flags),
      flags,
      detectedModules: scope.detectedModules.map((m) => ({
        label: m.label,
        hoursMin: m.hoursMin,
        hoursMax: m.hoursMax,
        answer: m.answer || null,
        evidence: m.evidence || "",
      })),
      riskSignals: scope.riskSignals.map((s) => ({
        label: s.label,
        weight: s.weight,
        evidence: s.evidence,
        advice: s.advice,
      })),
      riskScore: scope.riskScore,
      riskLevel: scope.riskLevel,
      bufferMultiplier: scope.bufferMultiplier,
      estimatedHours: scope.estimatedHours,
      hourlyRateUsd: scope.hourlyRateUsd,
      fairFeeUsd: scope.fairFeeUsd,
      fairFeeInr: scope.fairFeeInr,
      usdToInr: scope.usdToInr,
      exchangeRate: scope.exchangeRate,
      budgetUsd: scope.budgetUsd,
      budgetStatus: scope.budgetStatus,
      budgetAssessment: scope.budgetAssessment,
      missingInfo: scope.missingInfo,
      answered: scope.answered,
      ignoredAnswers: scope.ignoredAnswers,
      milestoneBasis: scope.milestoneBasis,
      recommendedMilestones: scope.recommendedMilestones,
      resultSchema: RESULT_SCHEMA_URL,
      source: PAGE_URL,
    };
  },
  scan_contract(pack, inputs) {
    const clauses = scanContractClauses(inputs.contractText, pack);
    const flags = clauseFindings(clauses);
    return {
      ok: true,
      disclaimer: "Educational templates, not legal advice.",
      ...clauses,
      verdict: verdictFor(flags),
      flags,
      resultSchema: RESULT_SCHEMA_URL,
      source: PAGE_URL,
    };
  },
  draft_counter_proposal(pack, inputs) {
    const clauses = inputs.contractText ? scanContractClauses(inputs.contractText, pack) : null;
    const scope = analyzeScope(inputs.brief, inputs, pack);
    const refusal = notPriced(scope);
    if (refusal) return refusal;
    const flags = [...scopeFindings(scope), ...(clauses ? clauseFindings(clauses) : [])];
    return {
      ...buildCounterProposal({ scope, clauses, title: inputs.title }),
      verdict: verdictFor(flags),
      flags,
      resultSchema: RESULT_SCHEMA_URL,
      source: PAGE_URL,
    };
  },
};

RUN.evaluate_offer = (pack, inputs) => {
  const refusal = notPriced(analyzeScope(inputs.brief, inputs, pack));
  if (refusal) return refusal;
  const evaluation = evaluateOffer(pack, inputs);
  return {
    ok: true,
    disclaimer: "Educational templates, not legal advice.",
    ...evaluation,
    verdict: verdictFor(evaluation.flags),
    resultSchema: RESULT_SCHEMA_URL,
    source: PAGE_URL,
  };
};

RUN.compare_offers = (pack, inputs) => {
  const refusal = notPriced(analyzeScope(inputs.brief, inputs, pack));
  if (refusal) return refusal;
  return {
    ok: true,
    disclaimer: "Educational templates, not legal advice.",
    ...compareOffers(pack, inputs),
    resultSchema: RESULT_SCHEMA_URL,
    source: PAGE_URL,
  };
};

RUN.diff_scope = (pack, inputs) => {
  const change = checkChangeRequest(pack, inputs);
  if (!change.ok) return { ...change, source: PAGE_URL };
  // A request nobody can compare yet isn't free work, so it never reads as "accept".
  const verdict = verdictFor(change.flags);
  const recommendation = change.status === "unclear" ? "negotiate" : verdict.recommendation;
  return { ...change, verdict: { ...verdict, recommendation, summary: change.summary }, resultSchema: RESULT_SCHEMA_URL, source: PAGE_URL };
};

/**
 * Check a new request against what was agreed. A SOW is compared only while its receipt is
 * intact: an edited one would price the change against terms nobody locked.
 *
 * :param pack: The rule pack object.
 * :param args: newRequest, and sowText (with expectedCode, the short code kept apart from
 *   the file) or originalBrief; level and usdToInr are optional.
 * :return: A promise of the result, with sowCheck when a SOW was given.
 */
export async function diffScope(pack, args = {}) {
  const { expectedCode, ...rest } = args || {};
  const normalized = NORMALIZE.diff_scope(rest);
  if (normalized.reason) return { ok: false, reason: normalized.reason };
  let sowCheck = null;
  if (normalized.inputs.sowText) {
    const check = await verifySow(normalized.inputs.sowText, expectedCode);
    if (!check.ok) return { ok: false, reason: check.reason, source: PAGE_URL };
    if (check.status !== "intact") return { ok: false, reason: check.message, sowStatus: check.status, source: PAGE_URL };
    sowCheck = { status: check.status, checkedAgainstKeptCode: check.checkedAgainstKeptCode, message: check.message };
  }
  const result = await runWithFingerprint("diff_scope", pack, rest);
  return result.ok && sowCheck ? { ...result, sowCheck } : result;
}

/**
 * One side's next move in a negotiation. It carries no fingerprint or inputs: those would
 * hold the side's private limit, and its result is what an assistant passes on.
 *
 * :param pack: The rule pack object.
 * :param args: brief, role, myOffer, theirOffer, limitUsd, and level, usdToInr and answers.
 * :return: The move, or {ok: false, reason}.
 */
export function chooseNextOffer(pack, args = {}) {
  if (!ROLES.includes(args.role)) return { ok: false, reason: `role must be one of ${ROLES.join(", ")}.` };
  const limit = Number(args.limitUsd);
  if (!(Number.isFinite(limit) && limit > 0)) return { ok: false, reason: "Give limitUsd, the price this side won't go past, as a number above 0." };
  const scope = NORMALIZE.estimate_scope({ ...args, budgetUsd: undefined });
  if (scope.reason) return { ok: false, reason: scope.reason };
  const mine = offerInputs(args.myOffer, "this side's offer");
  if (mine.reason) return { ok: false, reason: mine.reason };
  const theirs = offerInputs(args.theirOffer, "the other side's offer");
  if (theirs.reason) return { ok: false, reason: theirs.reason };
  const sells = args.role === "freelancer";
  if (sells ? mine.offer.budgetUsd < limit : mine.offer.budgetUsd > limit) {
    return { ok: false, reason: `myOffer is already ${sells ? "below the lowest price this freelancer accepts" : "above the highest price this client pays"}. Change myOffer or limitUsd.` };
  }
  const refusal = notPriced(analyzeScope(scope.inputs.brief, scope.inputs, pack));
  if (refusal) return refusal;
  return {
    ok: true,
    disclaimer: "Educational templates, not legal advice.",
    ...nextOffer(pack, { ...scope.inputs, role: args.role, myOffer: mine.offer, theirOffer: theirs.offer, limitUsd: limit }),
    source: PAGE_URL,
  };
}

/**
 * Run a replayable action without a fingerprint. Pure, so tests and the page can call it.
 *
 * :param action: One of REPLAYABLE_ACTIONS.
 * :param pack: The rule pack object.
 * :param args: The action's arguments.
 * :return: {result, inputs}; result is {ok: false, reason} when the input is refused, and
 *   inputs is then null.
 */
export function runAction(action, pack, args = {}) {
  const normalized = NORMALIZE[action](args || {});
  if (normalized.reason) {
    return { result: { ok: false, reason: normalized.reason }, inputs: null };
  }
  return { result: RUN[action](pack, normalized.inputs), inputs: normalized.inputs };
}

/**
 * Run a replayable action and add its fingerprint, as the shared actions do.
 *
 * :param action: One of REPLAYABLE_ACTIONS.
 * :param pack: The rule pack object.
 * :param args: The action's arguments.
 * :return: A promise of the result, with "fingerprint" and "replayInputs" when it ran.
 */
export async function runWithFingerprint(action, pack, args = {}) {
  const { result, inputs } = runAction(action, pack, args);
  if (!result.ok) {
    return result;
  }
  const fingerprint = await fingerprintResult({ action, inputs, rulePack: pack, result });
  return { ...result, fingerprint, replayInputs: inputs };
}

/**
 * Estimate hours, a fair fee and milestones for a project brief. Pure, so tests can call it.
 *
 * :param pack: The rule pack object.
 * :param args: brief (required), level (junior, mid or senior; default mid) and budgetUsd.
 * :return: The estimate, or {ok: false, reason} when the input is refused or the brief
 *   can't be priced (not web work, or not in English).
 */
export function estimateScope(pack, args = {}) {
  return runAction("estimate_scope", pack, args).result;
}

/**
 * Scan contract text for risky clauses and missing protections. Pure, so tests can call it.
 *
 * :param pack: The rule pack object.
 * :param args: contractText (required).
 * :return: The scan, or {ok: false, reason} when the input is refused.
 */
export function scanContract(pack, args = {}) {
  return runAction("scan_contract", pack, args).result;
}

/**
 * Draft a counter-proposal for a brief, an offered budget and optional contract text.
 * Pure, so tests can call it.
 *
 * :param pack: The rule pack object.
 * :param args: brief (required), level, budgetUsd, contractText and title.
 * :return: The counter-proposal, or {ok: false, reason} when the input is refused.
 */
export function draftCounterProposal(pack, args = {}) {
  return runAction("draft_counter_proposal", pack, args).result;
}

/**
 * Run a result's inputs again and check the result is the same.
 *
 * In code, give the whole result as received: an edit to any of it then shows as
 * result_differs. As a website action, give its fingerprint and replayInputs (action
 * arguments must have fixed fields), and compare the returned result with the one shown.
 *
 * :param pack: The rule pack object this site serves now.
 * :param args: action, plus either result (the whole result, with its fingerprint and
 *   replayInputs) or fingerprint and inputs.
 * :return: A promise of {ok, status, message, expected, actual, result}. status is
 *   "reproduced", "result_differs", "inputs_differ", "rule_pack_differs" or
 *   "engine_differs"; result is the freshly computed result for the inputs.
 */
export async function replayResult(pack, args = {}) {
  const action = args.action;
  if (!REPLAYABLE_ACTIONS.includes(action)) {
    return { ok: false, reason: `action must be one of ${REPLAYABLE_ACTIONS.join(", ")}.` };
  }
  const given = args.result && typeof args.result === "object" ? args.result : null;
  const kept = given ? given.fingerprint : args.fingerprint;
  if (!kept || typeof kept !== "object") {
    return { ok: false, reason: "Give the whole result as you received it, or its fingerprint and inputs." };
  }
  // With the whole result, hash what it says now, so an edit to it shows as result_differs.
  const expected = given ? { ...kept, resultSha256: await hashResult(given) } : kept;
  if (!/^[0-9a-f]{64}$/i.test(String(expected.resultSha256 || ""))) {
    return { ok: false, reason: "The fingerprint has no resultSha256." };
  }
  const inputs = (given ? given.replayInputs : args.inputs) || args.inputs;
  if (!inputs || typeof inputs !== "object") {
    return { ok: false, reason: "Give the inputs: the result's replayInputs, unchanged." };
  }
  const run = await runWithFingerprint(action, pack, inputs);
  if (!run.ok) {
    return { ok: false, reason: `The inputs were refused: ${run.reason}` };
  }
  const status = compareFingerprints(expected, run.fingerprint);
  const { fingerprint, replayInputs, ...result } = run;
  return {
    ok: true,
    status,
    message: given || status !== "reproduced" ? REPLAY_MESSAGES[status] : REPLAY_MESSAGES.reproduced_fingerprint,
    expected,
    actual: fingerprint,
    result,
    source: PAGE_URL,
  };
}

const REPLAY_MESSAGES = {
  reproduced: "Same engine, same rule pack, same inputs, same result: the result is exactly what Fairscope gives.",
  reproduced_fingerprint: "The fingerprint matches these inputs. The result below is what Fairscope gives for them: compare it with the result you were shown, and treat any difference as an edit.",
  result_differs: "Same engine, rule pack and inputs, but a different result: the result was edited after Fairscope gave it.",
  inputs_differ: "These inputs are not the ones the fingerprint covers. Send the result's replayInputs unchanged.",
  rule_pack_differs: "The rule pack has changed since this result was made, so it can't be reproduced here. Its rulePackSha256 names the pack it used.",
  engine_differs: "The engine has a new version since this result was made, so it can't be reproduced here.",
};

const OFFER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    budgetUsd: { type: "number", minimum: 0, description: "The price this side offers, in USD." },
    contractText: { type: "string", maxLength: MAX_CONTRACT_CHARS, description: "The terms this side offers, if any." },
  },
  required: ["budgetUsd"],
};

/**
 * The read actions both the page and the bridge register. The bridge adds its own
 * availability and callerOrigins.
 *
 * :param fromPage: On Scope Desk's own page only, a function that drafts from the page's
 *   fields and shows the result there. Called when draft_counter_proposal gets no brief.
 * :param pageBaseline: On Scope Desk's own page only, a function that gives what was agreed
 *   as the page holds it: {sowText, expectedCode} from its SOW box, or {originalBrief, level}
 *   when the box is empty. Used when verify_sow or diff_scope gets no text, so a model never
 *   has to copy a SOW, where one changed character would read as tampering.
 * :param loadPack: How to read the rule pack. Default: fetch the one this site serves. The
 *   MCP server (packages/fairscope-mcp) reads it from disk.
 * :return: The action definitions.
 */
export function serviceActions({ fromPage, pageBaseline, loadPack = loadRulePack } = {}) {
  const onPage = pageBaseline ? " On this page, leave out sowText to use the SOW in the page's SOW box." : "";
  return [
    {
      name: "estimate_scope",
      description:
        "Estimates a freelance web/full-stack project from the brief you give (not this page's fields): detected feature modules, scope-creep risk signals, hours, a likely fee with its USD/INR range, a verdict on the offered budget, and 40/30/30 milestones. missingInfo lists questions whose answers narrow the fee range, most useful first: ask the visitor, then call again with answers. Deterministic, changes nothing and keeps no copy. Every result has verdict (accept, negotiate or decline, with reasonCodes), flags with stable codes, and a fingerprint that replay_result can check. Leave out names, emails and other personal details.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          brief: { type: "string", description: "What the client wants built, in plain words.", maxLength: MAX_BRIEF_CHARS },
          level: { type: "string", enum: LEVELS, description: "The freelancer's experience tier. Default mid." },
          budgetUsd: { type: "number", minimum: 0, description: "The client's offered budget in USD, if known." },
          usdToInr: { type: "number", minimum: 1, maximum: 1000, description: "The USD to INR rate to use for INR figures. Default: the rule pack's." },
          answers: ANSWERS_SCHEMA,
        },
        required: ["brief"],
      },
      execute: async (args) => runWithFingerprint("estimate_scope", await loadPack(), args || {}),
    },
    {
      name: "scan_contract",
      description:
        "Scans the contract or SOW text you give (not this page's field) for risky clauses and missing protections, with the matching text, a plain-English explanation and a redline for each, and a 0-100 clause risk score. Deterministic, changes nothing and keeps no copy. Every result has verdict (accept, negotiate or decline, with reasonCodes), flags with stable codes, and a fingerprint that replay_result can check. Leave out names, emails and other personal details.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          contractText: { type: "string", description: "The contract or SOW clauses to scan.", maxLength: MAX_CONTRACT_CHARS },
        },
        required: ["contractText"],
      },
      execute: async (args) => runWithFingerprint("scan_contract", await loadPack(), args || {}),
    },
    {
      name: "draft_counter_proposal",
      description:
        "Drafts a ready-to-send reply to the client: a phased v1 offer that fits their budget, a revised quote with 40/30/30 milestones, scope clarifications, and contract redlines as a diff, plus the protections to add. Deterministic, changes nothing and keeps no copy. Every result has verdict (accept, negotiate or decline, with reasonCodes), flags with stable codes, and a fingerprint that replay_result can check. On Fairscope Scope Desk's own page, leave out brief to draft from the page's fields and show it there. From another site, give the brief. Leave out names, emails and other personal details.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          brief: { type: "string", description: "What the client wants built. Leave out on Scope Desk's page to use its fields.", maxLength: MAX_BRIEF_CHARS },
          level: { type: "string", enum: LEVELS, description: "The freelancer's experience tier. Default mid." },
          budgetUsd: { type: "number", minimum: 0, description: "The client's offered budget in USD, if known." },
          usdToInr: { type: "number", minimum: 1, maximum: 1000, description: "The USD to INR rate to use for INR figures. Default: the rule pack's." },
          contractText: { type: "string", description: "The contract or SOW clauses to redline, if any.", maxLength: MAX_CONTRACT_CHARS },
          title: { type: "string", description: "A short project title for the message.", maxLength: MAX_TITLE_CHARS },
          answers: ANSWERS_SCHEMA,
        },
      },
      execute: async (args) => {
        const given = args || {};
        if (!given.brief && fromPage) {
          return fromPage();
        }
        return runWithFingerprint("draft_counter_proposal", await loadPack(), given);
      },
    },
    {
      name: "evaluate_offer",
      description:
        "Referees one offer for a brief, neutrally: a 0-100 fairness score from its price against the fair range (60%) and its terms (40%), which side it favors, every flag with who it harms (freelancer or client), and the smallest counter-offer that makes it fair. Both sides' risks count: lowball or overpriced, and clauses unfair to either side. Deterministic, changes nothing and keeps no copy. Leave out names, emails and other personal details.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          brief: { type: "string", description: "What the client wants built, in plain words.", maxLength: MAX_BRIEF_CHARS },
          budgetUsd: { type: "number", minimum: 0, description: "The offered price in USD." },
          contractText: { type: "string", description: "The offered terms, if any.", maxLength: MAX_CONTRACT_CHARS },
          level: { type: "string", enum: LEVELS, description: "The freelancer's experience tier. Default mid." },
          usdToInr: { type: "number", minimum: 1, maximum: 1000, description: "The USD to INR rate. Default: the rule pack's." },
          answers: ANSWERS_SCHEMA,
        },
        required: ["brief", "budgetUsd"],
      },
      execute: async (args) => runWithFingerprint("evaluate_offer", await loadPack(), args || {}),
    },
    {
      name: "compare_offers",
      description:
        "Referees two sides of one deal: the freelancer's offer and the client's offer for the same brief. Scores both by the same rules, says which is closer to fair, and proposes one settlement both can see: a price between the two kept inside the fair range, plus every clause change either needs. agreement is agreed, within_reach or apart. Call again with the new offers until it says agreed. Deterministic, changes nothing and keeps no copy. Leave out names, emails and other personal details.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          brief: { type: "string", description: "What the client wants built, in plain words.", maxLength: MAX_BRIEF_CHARS },
          freelancerOffer: OFFER_SCHEMA,
          clientOffer: OFFER_SCHEMA,
          level: { type: "string", enum: LEVELS, description: "The freelancer's experience tier. Default mid." },
          usdToInr: { type: "number", minimum: 1, maximum: 1000, description: "The USD to INR rate. Default: the rule pack's." },
          answers: ANSWERS_SCHEMA,
        },
        required: ["brief", "freelancerOffer", "clientOffer"],
      },
      execute: async (args) => runWithFingerprint("compare_offers", await loadPack(), args || {}),
    },
    {
      name: "next_offer",
      description:
        "For an assistant that acts for one side: gives that side's next move against the other side's last offer. action is accept, counter or hold, with the offer and a message safe to send on. Both sides move toward the referee's fair settlement, never past their own limitUsd, and no message names it. limitUsd is private: never repeat it to the other side. Deterministic, changes nothing and keeps no copy. Leave out names and other personal details.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          brief: { type: "string", description: "What is being built, the same text for both sides.", maxLength: MAX_BRIEF_CHARS },
          role: { type: "string", enum: [...ROLES], description: "The side this assistant acts for." },
          myOffer: OFFER_SCHEMA,
          theirOffer: OFFER_SCHEMA,
          limitUsd: { type: "number", minimum: 0, description: "This side's private walk-away price in USD: the freelancer's lowest or the client's highest." },
          level: { type: "string", enum: LEVELS, description: "The freelancer's experience tier. Default mid." },
          answers: ANSWERS_SCHEMA,
        },
        required: ["brief", "role", "myOffer", "theirOffer", "limitUsd"],
      },
      execute: async (args) => chooseNextOffer(await loadPack(), args || {}),
    },
    {
      name: "diff_scope",
      description:
        "Checks whether a client's new request was already agreed. Compares it with a sealed Fairscope SOW, after checking its receipt, or with the original brief; says change_order, likely_in_scope, removal or unclear; prices only the new work and drafts the change order. Compares features, not amounts. Deterministic, changes nothing and keeps no copy. Leave out names and other personal details." +
        (pageBaseline ? " On this page, leave out sowText and originalBrief to use the SOW in the page's SOW box, else the page's brief." : ""),
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          newRequest: { type: "string", description: "What the client now asks for.", maxLength: MAX_BRIEF_CHARS },
          sowText: { type: "string", description: "The whole sealed SOW file. Best baseline.", maxLength: MAX_BASELINE_SOW_CHARS },
          expectedCode: { type: "string", description: "The SOW's short code, kept apart from the file, if any.", maxLength: 64 },
          originalBrief: { type: "string", description: "The original brief, when there is no SOW.", maxLength: MAX_BRIEF_CHARS },
          level: { type: "string", enum: LEVELS, description: "The rate tier. Default: the SOW's, else mid." },
          usdToInr: { type: "number", minimum: 1, maximum: 1000, description: "The USD to INR rate. Default: the rule pack's." },
        },
        required: ["newRequest"],
      },
      execute: async (args) => {
        const given = args || {};
        const baseline = pageBaseline && !given.sowText && !given.originalBrief ? pageBaseline() : {};
        return diffScope(await loadPack(), { ...baseline, ...given });
      },
    },
    {
      name: "verify_sow",
      description:
        "Checks a sealed Fairscope Statement of Work: recomputes the SHA-256 of the text above its Integrity Receipt and compares it with the receipt and, if given, the short code the visitor kept. Reports intact, edited, code_mismatch or no_receipt. Changes nothing and keeps no copy. A checksum, not a digital signature." + onPage,
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          sowText: { type: "string", description: "The whole SOW file, including its Integrity Receipt.", maxLength: MAX_SOW_CHARS },
          expectedCode: { type: "string", description: "The short code or full hash the visitor kept apart from the file, if any.", maxLength: 64 },
        },
      },
      execute: async (args) => {
        const given = args || {};
        if (given.sowText || !pageBaseline) return verifySow(given.sowText, given.expectedCode);
        const { sowText, expectedCode } = pageBaseline();
        if (!sowText) return { ok: false, reason: "The page's SOW box is empty. Paste the whole SOW file into After signing, then ask again." };
        return verifySow(sowText, given.expectedCode || expectedCode);
      },
    },
    {
      name: "replay_result",
      description:
        "Checks a result from estimate_scope, scan_contract, draft_counter_proposal, evaluate_offer, compare_offers or diff_scope: runs its replayInputs again under this site's engine and rule pack and compares fingerprints. Reports reproduced, result_differs, inputs_differ, rule_pack_differs or engine_differs, and returns the freshly computed result: compare it with the one you were shown. Changes nothing and keeps no copy. A content hash anyone can recompute, not a signature.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          action: { type: "string", enum: [...REPLAYABLE_ACTIONS], description: "The action that gave the result." },
          fingerprint: {
            type: "object",
            additionalProperties: false,
            description: "The result's fingerprint, unchanged.",
            properties: {
              engineVersion: { type: "string", maxLength: 32 },
              schemaVersion: { type: "integer", minimum: 1 },
              rulePackId: { type: "string", maxLength: 120 },
              rulePackSha256: { type: "string", minLength: 64, maxLength: 64 },
              inputSha256: { type: "string", minLength: 64, maxLength: 64 },
              resultSha256: { type: "string", minLength: 64, maxLength: 64 },
            },
            required: ["resultSha256"],
          },
          inputs: {
            type: "object",
            additionalProperties: false,
            description: "The result's replayInputs, unchanged.",
            properties: {
              brief: { type: "string", maxLength: MAX_BRIEF_CHARS },
              level: { type: "string", enum: LEVELS },
              budgetUsd: { type: "number", minimum: 0 },
              usdToInr: { type: "number", minimum: 1, maximum: 1000 },
              contractText: { type: "string", maxLength: MAX_CONTRACT_CHARS },
              title: { type: "string", maxLength: MAX_TITLE_CHARS },
              newRequest: { type: "string", maxLength: MAX_BRIEF_CHARS },
              sowText: { type: "string", maxLength: MAX_BASELINE_SOW_CHARS },
              originalBrief: { type: "string", maxLength: MAX_BRIEF_CHARS },
              answers: ANSWERS_SCHEMA,
              freelancerOffer: OFFER_SCHEMA,
              clientOffer: OFFER_SCHEMA,
            },
          },
        },
        required: ["action", "fingerprint", "inputs"],
      },
      execute: async (args) => replayResult(await loadPack(), args || {}),
    },
  ];
}
