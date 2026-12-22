/**
 * Change-order check: is a new request part of what was agreed, or extra work? Compares the
 * request with the original brief or, better, with a sealed Fairscope SOW, prices only what
 * is new and drafts the change order.
 *
 * It compares feature modules, not meaning: it can tell that an AI chat wasn't in the SOW,
 * but not that a tenth page is one more than agreed. When a request asks for more of
 * something already agreed it answers "unclear" and gives the question to settle, rather
 * than calling it free or extra.
 *
 * Pure ES module, zero dependencies, no clock and no randomness. It doesn't check a SOW's
 * receipt: call verifySow first, as the diff_scope action does.
 */
import { analyzeScope } from "./scope-rules.js";
import { QUOTE_STEP_USD } from "./counter-proposal.js";
import { CODE_PREFIXES, ruleCode } from "./result-codes.js";

const UNSCOPED = "general_mvp";
const LEVELS = ["junior", "mid", "senior"];
const usd = (n) => `$${Number(n).toLocaleString("en-US")}`;
const roundUp = (n) => Math.ceil(n / QUOTE_STEP_USD) * QUOTE_STEP_USD;

// A clause that takes work away starts with one of these verbs. The words after them that
// mean something else ("drop-down", "cancel button", "cancel their order") are product talk.
const REMOVAL_VERB = new RegExp(
  "\\b(?:remove(?!\\s+buttons?)|drop(?![- ]?(?:downs?|ship\\w*|shadows?|zones?|offs?|in|menus?)\\b)|cut(?![- ]?(?:offs?|outs?)\\b)" +
  "|skip(?!\\s+(?:links?|buttons?|to|or|and)\\b)|cancel(?!\\s+(?:their|his|her|its|or|and|buttons?|links?|options?|any ?time)\\b)" +
  "|leave out|take out|get rid of)\\b", "i");

// "We no longer need the blog". Only the people making the request count: "users don't need
// to sign in" says how the product works.
const NOT_NEEDED = /(?:^\W*|\b(?:we|i|they|(?:the |our |my )?client) (?:(?:also|really|actually|now) )?)(?:no longer|don['’]?t|do(?:es)? not|doesn['’]?t|won['’]?t|will not) (?:really |actually )?(?:need|want)\b(?!\s+to\s+(?:lose|change|break)\b)/i;
const NO_LONGER_NEEDED = /\b(?:is|are) (?:no longer|not) (?:needed|required|wanted)\b|\bcan (?:go|be (?:dropped|removed|skipped|cut|cancelled|canceled|left out))\b/i;

/** The words a person asking for a change puts before its verb: "can you please also". */
const ASKING = new Set(
  ("and but then plus also so ok okay hi hello hey thanks now actually instead first finally lastly just please kindly maybe perhaps " +
   "let let's lets us can could would will shall should you we i we'd i'd we'll i'll the my our client client's customer is are has " +
   "have do does want wants wanted need needs like prefer decided agreed asked asks think it best better to for me").split(" ")
);
/** A longer lead-in that still ends in someone asking: "for budget reasons we should". */
const ASKING_END = /(?:\bplease|\bwhat if (?:we|i|they|(?:the |our |my )?client)|\blet['’]?s|\b(?:we|i|client|you|they)(?:['’](?:d|ll))? (?:\w+ )?(?:wants?|wanted|needs?|would|should|decided|like|have|asked|asks|prefer)(?: like| you)?(?: to)?)(?: just| also| now)?\s*$/i;

/** What the product lets its users do: "let customers cancel", "admins can remove products". */
const PRODUCT_TALK = /\b(?:let|lets|allow(?:s|ing)?|enabl(?:e|es|ing))\s+(?!us\b)|\b(?:where|who|which|ability|able)\b|\b(?:users?|customers?|clients|members?|admins?|people|visitors?|buyers?|guests?|students?|patients?|staff|they)\s+(?:can|could|may|should|to|must|will)\b/i;

const ADD_VERB = /^(?:add|build|includ|creat|implement|integrat|introduc|mak|set|put|giv|install|connect|support|allow|let|enabl|chang|updat|us(?:e|ing)$|switch|upgrad|develop|design|writ|show|send|offer|extend)/i;

// Where one clause of a request ends and the next starts. "Drag and drop" is one thing.
const CLAUSE_BREAK = /(\s*,(?!\d)\s*(?:(?:and|but|then|plus)\s+)?|\s+[-–—]\s+|(?<!\bdrag)\s+(?:and|but|then|plus)\s+|\s+(?:so(?: that)?|because|since)\s+)/i;

/** More of something already agreed: a quantity the module rules can't compare. */
const MORE_OF_IT = /\b(?:more|additional|extra|another|second|third|bigger|larger|double|unlimited)\b/i;

/**
 * Read back what a Fairscope SOW covers. The brief is quoted with ">", so a heading typed
 * into it can't pass for one of the SOW's own.
 *
 * :param sowText: The SOW Markdown buildSowMarkdown wrote.
 * :return: {brief, level, included, notIncluded, shortCode}, the two lists as module labels;
 *   or null when the text isn't a Fairscope SOW.
 */
export function readSow(sowText) {
  const sow = { brief: "", level: null, included: [], notIncluded: [], shortCode: null };
  const brief = [];
  let section = "";
  for (const line of String(sowText ?? "").split(/\r\n?|\n/)) {
    if (line.startsWith("## ")) {
      section = line.slice(3);
      continue;
    }
    if (section === "Client Brief" && line.startsWith(">")) brief.push(line.slice(1).trim());
    if (line.startsWith("- ")) {
      const label = line.slice(2).replace(/ \(\d+(?:\.\d+)?–\d+(?:\.\d+)? hrs before risk buffer\)$/, "").trim();
      if (section.startsWith("Included in This SOW")) sow.included.push(label);
      if (section.startsWith("Not Included")) sow.notIncluded.push(label);
    }
    const tier = /^- \*\*Rate Tier:\*\* (\w+)/.exec(line);
    if (tier && !section && LEVELS.includes(tier[1])) sow.level = tier[1];
    const code = /^- \*\*Short code:\*\* `([0-9a-f-]+)`/.exec(line);
    if (code) sow.shortCode = code[1];
  }
  sow.brief = brief.join("\n").trim();
  return sow.included.length ? sow : null;
}

/** Hours and the fee for a list of modules, at a scope's rate and risk buffer. */
function priceModules(modules, scope) {
  const sum = (key) => Math.round(modules.reduce((acc, m) => acc + m[key], 0) * scope.bufferMultiplier);
  const hours = { min: sum("hoursMin"), max: sum("hoursMax") };
  hours.likely = Math.round((hours.min + hours.max) / 2);
  const fee = (h) => Math.round(h * scope.hourlyRateUsd.mid);
  return { hours, feeUsd: { min: fee(hours.min), max: fee(hours.max), likely: fee(hours.likely) } };
}

/**
 * Read one clause of a request.
 *
 * :param clause: The clause, without the word that joined it to the one before.
 * :param before: What came earlier in its sentence: {kind, product, reason}, where product
 *   is true once the sentence describes what the product's users can do, and reason is true
 *   for a clause joined with "so" or "because".
 * :return: {kind, adds, removes}. kind is "add", "remove", "aside" (a reason, or something to
 *   keep) or "" for a greeting; adds and removes are the parts of the clause that count.
 */
function readClause(clause, before) {
  const passive = NO_LONGER_NEEDED.exec(clause);
  if (passive && !PRODUCT_TALK.test(clause)) return { kind: "remove", removes: clause.slice(0, passive.index) };
  const notNeeded = NOT_NEEDED.exec(clause);
  if (notNeeded) return { kind: "remove", removes: clause.slice(notNeeded.index + notNeeded[0].length) };

  // "Add an admin panel so we can cancel orders": the reason isn't a request.
  const removal = before.reason ? null : REMOVAL_VERB.exec(clause);
  if (removal) {
    const lead = clause.slice(0, removal.index).trim();
    const rest = clause.slice(removal.index + removal[0].length);
    const asking = lead.split(/\s+/).every((word) => ASKING.has(word.toLowerCase().replace(/’/g, "'").replace(/[^a-z']/g, "")) || !/\w/.test(word));
    // "Customers can pause, skip or cancel": inside product talk, a bare verb goes on with it.
    const goesOn = before.product && !lead && !(/^(?:drop|remove|cut|leave|take|get)/i.test(removal[0]) && /^\s+(?:the|that|this|our)\b/i.test(rest));
    if (!goesOn && (asking || (ASKING_END.test(lead) && !PRODUCT_TALK.test(lead)))) {
      // More than a lead-in, such as "Add a chatbot please drop the login", is its own request.
      return { kind: "remove", removes: rest, adds: !asking && ADD_VERB.test(lead) ? lead : "" };
    }
  }

  const words = clause.toLowerCase().replace(/’/g, "'").match(/[a-z']+/g) || [];
  const at = words.findIndex((word) => !ASKING.has(word));
  if (at === -1) return { kind: "" };
  if (/^(?:keep|retain|leave)/.test(words[at])) return { kind: "aside" };
  const asksFor = words.slice(0, at).some((word) => /^(?:needs?|wants?|like)$/.test(word));
  if (ADD_VERB.test(words[at]) || asksFor || /\binstead\b(?!\s+of\b)/i.test(clause)) return { kind: "add", adds: clause };
  // No verb of its own: it goes on with the clause before, as in "drop the blog and the chat".
  if (before.reason && before.kind !== "add") return { kind: "aside" };
  return { kind: before.kind, [before.kind === "remove" ? "removes" : "adds"]: clause };
}

/** Split a request into the text that adds work and the text that takes it away. */
function splitRequest(text) {
  const out = { adds: "", removes: "" };
  for (const sentence of text.split(/(?<=[.!?;])\s+|\n+/)) {
    // Clauses and the words that join them, in turn.
    const parts = sentence.split(CLAUSE_BREAK);
    const before = { kind: "add", product: false, reason: false };
    let last = "";
    for (let i = 0; i < parts.length; i += 2) {
      const clause = parts[i];
      if (!clause.trim()) continue;
      const joiner = i ? parts[i - 1] : "";
      before.reason = /\b(?:so|because|since)\b/i.test(joiner) || (before.reason && before.kind === "aside");
      const read = readClause(clause, before);
      if (!read.kind) continue;
      // Neighbours of one kind keep the words between them, which some features need to match.
      const put = (key, value) => {
        if (!value?.trim()) return;
        out[key] += `${out[key] ? (last === key ? joiner : "\n") : ""}${value}`;
        last = key;
      };
      put("adds", read.adds);
      put("removes", read.removes);
      before.kind = read.kind;
      before.product ||= read.kind === "add" && PRODUCT_TALK.test(clause);
    }
  }
  return out;
}

function changeOrderText({ added, removed, price, creditUsd, quoteUsd, request, shortCode }) {
  const lines = [
    "# Change order",
    "",
    `**Original SOW:** ${shortCode ? `code \`${shortCode}\`` : "the brief as first agreed"}`,
    "**Requested:**",
    ...request.split("\n").map((line) => `> ${line}`.trimEnd()),
    "",
    "## Added work",
    ...added.map((m) => `- ${m.label} (${m.hoursMin}–${m.hoursMax} hrs before risk buffer)`),
    "",
    `**Effort:** ${price.hours.min}–${price.hours.max} hrs`,
    `**Price:** ${usd(quoteUsd)} (fair range ${usd(price.feeUsd.min)}–${usd(price.feeUsd.max)})`,
  ];
  if (removed.length) {
    lines.push("", "## Removed work", ...removed.map((m) => `- ${m.label}`), "", `**Suggested credit if not started:** ${usd(creditUsd)}`);
  }
  lines.push("", "The other terms of the original SOW stay the same, and its delivery date moves by the added effort. Work on this change starts once both sides agree to it in writing.");
  return lines.join("\n");
}

/**
 * Check a new request against what was agreed.
 *
 * :param rulePack: The rule pack.
 * :param args: {newRequest, sowText or originalBrief, level, usdToInr}. The SOW wins when
 *   both are given. level defaults to the SOW's rate tier, then mid.
 * :return: {ok: false, reason} when the texts can't be compared; otherwise {ok: true,
 *   status, summary, baseline, experienceLevel, tierAssumed, added, covered, removed, hours, feeUsd, quoteUsd, creditUsd,
 *   netUsd, questions, changeOrder, flags}. status is "change_order" (at least one new
 *   module), "likely_in_scope" (everything it names was agreed), "removal" (it only takes
 *   work away) or "unclear". tierAssumed is true when the price uses the mid tier only
 *   because the SOW doesn't name one.
 */
export function checkChangeRequest(rulePack, { newRequest, sowText, originalBrief, level, usdToInr } = {}) {
  const sow = sowText ? readSow(sowText) : null;
  if (sowText && !sow) {
    return { ok: false, reason: "That text isn't a Fairscope SOW: it has no list of included work. Give the original brief instead." };
  }
  const tier = level || sow?.level || "mid";
  // SOWs locked before the rate tier was written into them don't say which one was agreed.
  const tierAssumed = Boolean(sow && !sow.level && !level);
  const options = { level: tier, usdToInr };
  const priced = (scope) => scope.briefFit?.priced !== false;

  let agreed;
  let excluded = [];
  if (sow) {
    const byLabel = new Map((rulePack.featureModules || []).map((m) => [m.label, m.id]));
    agreed = sow.included.map((label) => byLabel.get(label) || label);
    excluded = sow.notIncluded.map((label) => byLabel.get(label) || label).filter((id) => !agreed.includes(id));
  } else {
    const original = analyzeScope(originalBrief, options, rulePack);
    if (!priced(original)) return { ok: false, reason: `The original brief can't be compared. ${original.briefFit.reason}` };
    agreed = original.detectedModules.map((m) => m.id);
  }

  const request = String(newRequest ?? "").trim();
  const { adds, removes } = splitRequest(request);
  const scope = analyzeScope(adds, options, rulePack);
  if (adds && !priced(scope)) return { ok: false, reason: `The new request can't be priced. ${scope.briefFit.reason}` };

  const view = (m, extra) => ({ id: m.id, label: m.label, hoursMin: m.hoursMin, hoursMax: m.hoursMax, evidence: m.evidence || "", ...extra });
  const named = scope.detectedModules.filter((m) => m.id !== UNSCOPED);
  const added = named
    .filter((m) => !agreed.includes(m.id))
    .map((m) => view(m, { why: excluded.includes(m.id) ? "listed_as_not_included" : "not_in_agreed_scope" }));
  const covered = named.filter((m) => agreed.includes(m.id)).map((m) => view(m));
  const removed = (removes ? analyzeScope(removes, options, rulePack).detectedModules : [])
    .filter((m) => m.id !== UNSCOPED && agreed.includes(m.id))
    .map((m) => view(m));

  const price = priceModules(added, scope);
  const quoteUsd = added.length ? roundUp(price.feeUsd.likely) : 0;
  const creditUsd = removed.length ? priceModules(removed, { ...scope, bufferMultiplier: 1 }).feeUsd.likely : 0;
  const moreOfIt = !added.length && covered.length > 0 && MORE_OF_IT.test(adds);
  const status = added.length ? "change_order" : removed.length && !named.length ? "removal" : covered.length && !moreOfIt ? "likely_in_scope" : "unclear";

  const names = (list) => list.map((m) => m.label).join(", ");
  const onlySmall = added.length === 1 && added[0].id === "small_task";
  const outcome = {
    change_order: onlySmall
      ? `A small change: quote ${usd(quoteUsd)}, unless it repairs something you delivered that doesn't work as agreed.`
      : `Extra work: ${names(added)} ${added.length === 1 ? "isn't" : "aren't"} in the agreed scope. Quote ${usd(quoteUsd)} as a change order before starting.`,
    likely_in_scope: `Likely already covered: ${names(covered)}. This compares features, not amounts, so check it asks for no more than was agreed.`,
    removal: `This takes work away: ${names(removed)}. Agree the credit in writing.`,
    unclear: moreOfIt
      ? `${names(covered)} ${covered.length === 1 ? "is" : "are"} in the agreed scope, but this asks for more of it. Agree the amount before starting.`
      : "This request names no feature the rules know, so it can't be compared. Ask what exactly should change.",
  }[status];
  const priceNote = tierAssumed && (added.length || removed.length)
    ? ` This SOW doesn't name its rate tier, so the price uses the ${tier} tier: check that this is the one you agreed.`
    : "";
  const summary = `${outcome}${priceNote}`;

  const packModules = new Map((rulePack.featureModules || []).map((m) => [m.id, m]));
  const questions = [...(moreOfIt ? covered : added)].map((m) => packModules.get(m.id)?.clarify?.question).filter(Boolean);
  return {
    ok: true,
    rulePackId: rulePack.id,
    status,
    summary,
    baseline: { source: sow ? "sow" : "brief", shortCode: sow?.shortCode || null, agreedModules: sow ? sow.included : agreed.map((id) => packModules.get(id)?.label || id) },
    experienceLevel: tier,
    tierAssumed,
    added,
    covered,
    removed,
    hours: price.hours,
    feeUsd: price.feeUsd,
    quoteUsd,
    creditUsd,
    netUsd: quoteUsd - creditUsd,
    questions: status === "unclear" && !questions.length ? ["What exactly should change, and what should the result do?"] : questions,
    changeOrder: added.length ? changeOrderText({ added, removed, price, creditUsd, quoteUsd, request, shortCode: sow?.shortCode }) : "",
    flags: added.map((m) => ({
      code: ruleCode(CODE_PREFIXES.change, m.id),
      severity: "warning",
      source: "change",
      ruleId: m.id,
      message: `${m.label} ${m.why === "listed_as_not_included" ? "is listed as not included in the SOW" : "wasn't in the agreed scope"}: quote it before starting.`,
      evidence: m.evidence,
    })),
  };
}
