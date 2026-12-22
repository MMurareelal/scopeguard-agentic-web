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

/** "Drop the chatbot", "we no longer need the blog": a sentence that takes work away. */
const REMOVAL = /\b(?:remove|drop|cut|skip|cancel|leave out|take out|get rid of|(?:we |i )?(?:no longer|don['’]t) (?:need|want))\b/i;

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

/** Split a request into the text that adds work and the text that takes it away. */
function splitRequest(text) {
  const adds = [];
  const removes = [];
  for (const sentence of text.split(/(?<=[.!?;])\s+|\n+/)) {
    if (!sentence.trim()) continue;
    const removal = REMOVAL.exec(sentence);
    if (!removal) {
      adds.push(sentence);
      continue;
    }
    // "Drop the blog and add a chatbot instead": the part after "add" is new work.
    const rest = sentence.slice(removal.index + removal[0].length);
    const addAt = /\b(?:and|but|then)\s+(?:instead\s+)?(?:add|build|include|create)\b/i.exec(rest);
    const before = sentence.slice(0, removal.index).trim();
    if (before.split(/\s+/).length > 3) adds.push(before);
    removes.push(addAt ? rest.slice(0, addAt.index) : rest);
    if (addAt) adds.push(rest.slice(addAt.index));
  }
  return { adds: adds.join("\n"), removes: removes.join("\n") };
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
 *   status, summary, baseline, added, covered, removed, hours, feeUsd, quoteUsd, creditUsd,
 *   netUsd, questions, changeOrder, flags}. status is "change_order" (at least one new
 *   module), "likely_in_scope" (everything it names was agreed), "removal" (it only takes
 *   work away) or "unclear".
 */
export function checkChangeRequest(rulePack, { newRequest, sowText, originalBrief, level, usdToInr } = {}) {
  const sow = sowText ? readSow(sowText) : null;
  if (sowText && !sow) {
    return { ok: false, reason: "That text isn't a Fairscope SOW: it has no list of included work. Give the original brief instead." };
  }
  const tier = level || sow?.level || "mid";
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
  const summary = {
    change_order: onlySmall
      ? `A small change: quote ${usd(quoteUsd)}, unless it repairs something you delivered that doesn't work as agreed.`
      : `Extra work: ${names(added)} ${added.length === 1 ? "isn't" : "aren't"} in the agreed scope. Quote ${usd(quoteUsd)} as a change order before starting.`,
    likely_in_scope: `Likely already covered: ${names(covered)}. This compares features, not amounts, so check it asks for no more than was agreed.`,
    removal: `This takes work away: ${names(removed)}. Agree the credit in writing.`,
    unclear: moreOfIt
      ? `${names(covered)} ${covered.length === 1 ? "is" : "are"} in the agreed scope, but this asks for more of it. Agree the amount before starting.`
      : "This request names no feature the rules know, so it can't be compared. Ask what exactly should change.",
  }[status];

  const packModules = new Map((rulePack.featureModules || []).map((m) => [m.id, m]));
  const questions = [...(moreOfIt ? covered : added)].map((m) => packModules.get(m.id)?.clarify?.question).filter(Boolean);
  return {
    ok: true,
    rulePackId: rulePack.id,
    status,
    summary,
    baseline: { source: sow ? "sow" : "brief", shortCode: sow?.shortCode || null, agreedModules: sow ? sow.included : agreed.map((id) => packModules.get(id)?.label || id) },
    experienceLevel: tier,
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
