import { analyzeScope, combineRisk, exchangeRateWarning, USD_TO_INR_LIMITS, questionCode } from "./rules/scope-rules.js";
import { scanContractClauses } from "./rules/clause-rules.js";
import { clauseFindings, scopeFindings, verdictFor } from "./rules/result-codes.js";
import { diffScope, runAction } from "./scope-service.js";
import { exampleOffers } from "./referee-example.js";
import { readSow } from "./rules/change-request.js";
import { runNegotiation } from "./rules/negotiation.js";
import { buildCounterProposal } from "./rules/counter-proposal.js";
import { sealSow, verifySow } from "./rules/sow-integrity.js";
import { buildSowMarkdown } from "./sow-document.js";
import { openSection } from "./views.js";
import { priceChange, reportLead } from "./report.js";
import { markUpContract } from "./contract-markup.js";
import { consentLogEntry, describePartnerSharing } from "./rules/privacy-guard.js";

const RULE_PACK_URL = "./rules/default-web-dev.json";

const PRESETS = {
  risky: {
    title: "Quick E-Commerce Store & AI Chat",
    brief:
      "Need a simple app just like the big online stores with ecommerce cart, auth login, Stripe payments, admin dashboard, AI chatbot, and more. Must be done ASAP this week with unlimited revisions and pay at the end after launch.",
    level: "mid",
    budgetUsd: 800,
    contractText:
      "Contractor will provide unlimited revisions until Client is completely satisfied. All IP vests immediately upon creation. Invoices are payable Net 90 days. Client may terminate at any time without liability upon cancellation. Contractor shall not work for any competitor for 12 months after termination."
  },
  clean: {
    title: "SaaS Billing Portal v1",
    brief:
      "Build a responsive landing page, auth login with roles, PostgreSQL database CRUD backend, Stripe subscription billing, and Vercel deployment with QA testing.",
    level: "mid",
    budgetUsd: 6500,
    contractText:
      "40% upfront deposit, 30% staging demo, 30% on delivery. Includes two revision rounds per milestone; out-of-scope requests require a written change order. Payment Net 14 with 1.5% monthly late fee. IP transfers strictly upon full receipt of payment."
  }
};

/**
 * Which of these texts are still one of the page's examples.
 *
 * :return: "brief", "contract", "brief and contract", or "".
 */
function exampleParts({ brief, contractText }) {
  const presets = Object.values(PRESETS);
  return [
    presets.some((p) => p.brief === brief.trim()) && "brief",
    presets.some((p) => p.contractText === contractText.trim()) && "contract"
  ].filter(Boolean).join(" and ");
}

/** Say by the form which fields still hold the example, as the visitor edits them. */
function renderExampleHint() {
  const parts = exampleParts({ brief: el("project-brief").value, contractText: el("contract-text").value });
  el("example-hint").hidden = !parts;
  el("example-hint").textContent = parts ? `The ${parts} below ${parts.includes(" and ") ? "are examples. Replace them" : "is an example. Replace it"} with your own text, then run the audit.` : "";
}

/** Name the brief the Negotiate view judges, since its field is in another view. */
function renderNegotiateBrief() {
  const brief = el("project-brief").value;
  const title = el("project-title").value.trim() || "Untitled project";
  const link = document.createElement("a");
  link.href = "#check";
  link.textContent = brief.trim() ? "Change the brief" : "Add one in Check a deal";
  const example = exampleParts({ brief, contractText: "" }) ? ", our example brief" : "";
  el("negotiate-brief").replaceChildren(brief.trim() ? `For “${title}”${example}. ` : "There is no brief to judge offers against. ", link, ".");
}

let rulePack = null;
let lastAudit = null;
let lastProposal = null;
let lastReceipt = null;
/** The visitor's answers to the audit's questions: question code to choice. */
let pageAnswers = new Map();

function answersList() {
  return [...pageAnswers].map(([code, choice]) => ({ code, choice }));
}

const consentLog = [];
const CONSENT_LOG_LIMIT = 50;

const el = (id) => document.getElementById(id);

function fmtUsd(n) {
  return `$${Number(n).toLocaleString("en-US")}`;
}
function fmtInr(n) {
  return `₹${Number(n).toLocaleString("en-IN")}`;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function milestoneBasisLabel(audit) {
  return audit.scope.milestoneBasis === "budget" ? "of agreed budget" : "of likely fee";
}

export function runAuditFromInputs() {
  const title = el("project-title").value.trim() || "Untitled Project";
  const brief = el("project-brief").value;
  const level = el("experience-level").value;
  const budgetUsd = el("budget-usd").value ? Number(el("budget-usd").value) : null;
  const usdToInr = el("usd-to-inr").value ? Number(el("usd-to-inr").value) : null;
  const contractText = el("contract-text").value;

  const scope = analyzeScope(brief, { level, budgetUsd, usdToInr, answers: answersList() }, rulePack);
  const clauses = scanContractClauses(contractText, rulePack);
  const { score: combinedRisk, level: combinedLevel } = combineRisk(scope.riskScore, clauses.clauseRiskScore, Boolean(contractText.trim()));

  // The same reason codes and verdict the shared actions give other agents.
  const flags = [...scopeFindings(scope), ...(contractText.trim() ? clauseFindings(clauses) : [])];
  const verdict = verdictFor(flags);

  lastAudit = { title, brief, contractText, scope, clauses, combinedRisk, combinedLevel, flags, verdict };
  renderAudit(lastAudit);
  return lastAudit;
}

const RATE_DESK_URL = "https://fairscope-rate-benchmarker.vercel.app/";

function exchangeRateLabel(fx) {
  if (fx.source === "visitor") {
    return `₹${fx.usdToInr} per USD (your rate)`;
  }
  if (fx.rejectedRate !== undefined) {
    return `₹${fx.usdToInr} per USD (rule pack default; your ${String(fx.rejectedRate).slice(0, 20)} was outside ${USD_TO_INR_LIMITS.min}–${USD_TO_INR_LIMITS.max})`;
  }
  const sources = rulePack?.provenance?.currency?.sources || [];
  const sourced = sources.length ? `${sources.length} source${sources.length > 1 ? "s" : ""}` : "source not recorded";
  return `₹${fx.usdToInr} per USD (rule pack default${fx.asOf ? `, set ${fx.asOf}` : ""}; ${sourced})`;
}

function provenanceLabel(section) {
  if (!section) return "not recorded";
  const sourced = Array.isArray(section.sources) && section.sources.length > 0;
  return `${sourced ? `${section.sources.length} source${section.sources.length > 1 ? "s" : ""}` : "maintainers' estimate, no published source"}${section.asOf ? `, as of ${section.asOf}` : ""}`;
}

function benchmarkNote(scope) {
  const prov = rulePack?.provenance || {};
  const link = document.createElement("a");
  link.href = RATE_DESK_URL;
  link.textContent = "Rate Desk";
  return [
    `INR at ${exchangeRateLabel(scope.exchangeRate)}. Hourly rates: ${provenanceLabel(prov.hourlyRatesUsd)}. Feature hours: ${provenanceLabel(prov.featureModules)}. Details on the `,
    link,
    "."
  ];
}

/** Bring the new verdict into view when it is off screen, as it is on a phone. */
function showReport() {
  const verdict = el("results-heading").getBoundingClientRect();
  if (verdict.top >= 0 && verdict.bottom <= window.innerHeight) return;
  el("results-heading").focus({ preventScroll: true });
  el("results-heading").scrollIntoView({ block: "start" });
}

/** A row of the change list: its title, with the reasons and wording behind a click. */
function changeRow(title, body) {
  const li = node("li", "change");
  const details = node("details");
  details.append(node("summary", "", title), ...body);
  li.append(details);
  return li;
}

/** A row that leads to its place in the marked-up contract. */
function changeLink(title, id, level = "") {
  const li = node("li", "change");
  const a = node("a", "change__link", title);
  a.href = `#${id}`;
  if (level) a.append(" ", node("span", `change__level ${level}`, level));
  li.append(a);
  return li;
}

/** Why a sentence changes: a note beside it, with the new wording to copy. */
function clauseNote(findings) {
  return findings.map((f) => {
    const note = node("div", "contract__note");
    note.id = `clause-${f.id}`;
    note.tabIndex = -1;
    const head = node("h3", "", f.title);
    head.append(" ", node("span", `change__level ${f.severity}`, f.severity));
    note.append(head, node("p", "", f.explanation), copyButton(f.redline, f.title));
    return note;
  });
}

function copyButton(text, title) {
  const copy = node("button", "btn btn-sm btn-secondary copy-redline-btn", "Copy");
  copy.type = "button";
  copy.dataset.copyText = text;
  copy.setAttribute("aria-label", `Copy the suggested wording for ${title}`);
  return copy;
}

/** Struck or added wording, named for a screen reader as well as coloured. */
function edit(tag, text) {
  const n = node(tag);
  n.append(node("span", "visually-hidden", tag === "del" ? "Strike: " : "Use: "), text);
  return n;
}

// Unchanged text longer than this folds away, so a long contract still shows its changes.
const LONG_UNCHANGED_CHARS = 600;

/** One row of the contract: its wording, and the notes on it beside or below. */
function contractRow(wording, notes = []) {
  const row = node("div", "contract__row");
  const text = node("div", "contract__text");
  text.append(...wording);
  row.append(text);
  if (notes.length) {
    const side = node("div", "contract__notes");
    side.append(...notes);
    row.append(side);
  }
  return row;
}

/** Show the visitor's contract with each flagged sentence struck and its replacement. */
function renderContract({ clauses, contractText }) {
  const { parts, unplaced, additions } = markUpContract(contractText, clauses);
  el("contract-section").hidden = !clauses.findings.length && !additions.length;
  const rows = [];
  for (const part of parts) {
    if (part.findings) {
      rows.push(contractRow([edit("del", part.text), " ", edit("ins", part.replacement)], clauseNote(part.findings)));
    } else if (part.text.trim()) {
      const text = part.text.trim();
      if (text.length <= LONG_UNCHANGED_CHARS) {
        rows.push(contractRow([text]));
      } else {
        const fold = node("details");
        fold.append(node("summary", "", `Unchanged text, ${text.split(/\s+/).length.toLocaleString("en-US")} words`), node("p", "", text));
        rows.push(contractRow([fold]));
      }
    }
  }
  for (const f of unplaced) {
    const where = node("p", "muted", `This one runs on too long to mark in place. Look for: “${f.evidence}”`);
    rows.push(contractRow([where, edit("ins", f.redline)], clauseNote([f])));
  }
  if (additions.length) {
    const head = node("h3", "contract__additions", "Add at the end");
    head.id = "contract-additions";
    head.tabIndex = -1;
    rows.push(contractRow([head]), ...additions.map((a) => {
      const note = node("div", "contract__note");
      note.append(node("p", "", a.message), copyButton(a.clause, a.id.replaceAll("_", " ")));
      return contractRow([edit("ins", a.clause)], [note]);
    }));
  }
  el("contract-markup").replaceChildren(...rows);
}

function changeGroup(title, rows) {
  if (!rows.length) return [];
  const list = node("ul", "change-list");
  list.append(...rows);
  return [node("h4", "", title), list];
}

function foundIn(evidence) {
  return evidence ? [node("p", "muted", `Found in: “${evidence}”`)] : [];
}

/** One list of everything to change: the price, the contract, then the brief. */
function renderChanges({ scope, clauses, contractText }) {
  const priced = !scope.briefFit || scope.briefFit.priced;
  const price = priced ? priceChange(scope) : null;
  const contract = contractText.trim() ? clauses.findings.map((f) => changeLink(f.title, `clause-${f.id}`, f.severity)) : [];
  if (contractText.trim() && clauses.missingProtections.length) {
    const n = clauses.missingProtections.length;
    contract.push(changeLink(`Add ${n} missing protection${n === 1 ? "" : "s"}`, "contract-additions"));
  }
  const brief = priced ? scope.riskSignals.map((s) => changeRow(s.label, [node("p", "", s.advice), ...foundIn(s.evidence)])) : [];
  if (priced && scope.detectedModules.some((m) => m.id === "general_mvp")) {
    brief.unshift(changeRow("Ask for a feature list", [node("p", "", "No known feature was found in the brief, so the estimate is for a generic first version.")]));
  }
  const groups = [
    ...changeGroup("Price", price ? [changeRow(price.title, [node("p", "", price.detail)])] : []),
    ...changeGroup("Contract", contract),
    ...changeGroup("Brief", brief),
  ];
  el("changes-list").replaceChildren(...(groups.length ? groups : [node("p", "muted", scope.fairFeeUsd.max > 0 || contractText.trim() ? "Nothing to change." : "Add a brief or a contract to see what to change.")]));
}

const VERDICT_TONES = { accept: "low", negotiate: "medium", decline: "high" };

/** Show the verdict and reason codes an agent would get for these inputs. */
function renderVerdict(verdict) {
  const badge = el("verdict-badge");
  badge.textContent = verdict.recommendation;
  badge.className = `status-badge ${VERDICT_TONES[verdict.recommendation]}`;
  el("verdict-summary").textContent = verdict.summary;
  const codes = verdict.reasonCodes.map((code) => {
    const chip = document.createElement("li");
    chip.className = "chip";
    const text = document.createElement("code");
    text.textContent = code;
    chip.append(text);
    return chip;
  });
  el("verdict-codes").replaceChildren(...codes);
}

/**
 * Show the questions that would tighten the estimate. Each feature with answer choices
 * gets a select, answered or not, so an answer can be changed; questions answered by
 * rewriting the brief are listed as text.
 */
function renderQuestions(scope) {
  const open = new Map(scope.missingInfo.map((q) => [q.code, q]));
  const packModules = new Map((rulePack.featureModules || []).map((m) => [m.id, m]));
  const rows = [];
  for (const mod of scope.detectedModules) {
    const clarify = packModules.get(mod.id)?.clarify;
    if (!clarify) continue;
    const code = questionCode(mod.id);
    rows.push({ code, about: mod.label, question: clarify.question, options: clarify.options, answer: mod.answer, gain: open.get(code)?.narrowsBandByUpToUsd ?? 0 });
  }
  rows.sort((a, b) => Number(Boolean(a.answer)) - Number(Boolean(b.answer)) || b.gain - a.gain);

  const items = rows.map((row) => {
    const li = document.createElement("li");
    li.className = "question";
    const label = document.createElement("label");
    label.htmlFor = `answer-${row.code}`;
    const strong = document.createElement("strong");
    strong.textContent = row.about;
    label.append(strong, ` — ${row.question}`);
    const select = document.createElement("select");
    select.id = `answer-${row.code}`;
    select.dataset.code = row.code;
    select.add(new Option("Not answered yet", ""));
    for (const o of row.options) {
      select.add(new Option(`${o.label} (${o.hoursMin}–${o.hoursMax} hrs)`, o.id));
    }
    select.value = row.answer?.choice || "";
    const note = document.createElement("div");
    note.className = "muted";
    note.textContent = row.answer ? "Answered: the estimate uses this choice." : `Answering can narrow the fee range by up to ${fmtUsd(row.gain)}.`;
    li.append(label, select, note);
    return li;
  });
  for (const q of scope.missingInfo.filter((x) => x.kind === "edit_brief")) {
    const li = document.createElement("li");
    li.className = "question";
    const strong = document.createElement("strong");
    strong.textContent = q.about;
    const note = document.createElement("div");
    note.className = "muted";
    note.textContent = q.narrowsBandByUpToUsd > 0
      ? `Answer it in the brief. Removing this wording can narrow the range by up to ${fmtUsd(q.narrowsBandByUpToUsd)}.`
      : "Answer it in the brief.";
    li.append(strong, ` — ${q.question}`, note);
    items.push(li);
  }
  const unanswered = scope.missingInfo.length;
  el("questions").hidden = !items.length;
  el("questions-count").textContent = unanswered
    ? `${unanswered} question${unanswered === 1 ? "" : "s"} could narrow this range`
    : "Your answers";
  el("questions-list").replaceChildren(...items);
}

function renderAudit(audit) {
  renderExampleHint();
  renderNegotiateBrief();
  const example = exampleParts(audit);
  el("example-note").hidden = !example;
  el("example-note").textContent = example ? `This is an example: it uses our sample ${example}, not yours.` : "";

  const { headline, lead } = reportLead(audit);
  el("results-heading").textContent = headline;
  el("answer-lead").textContent = lead;

  const badge = el("overall-badge");
  badge.textContent = `${audit.combinedLevel.toLowerCase()} risk, ${audit.combinedRisk}/100`;
  badge.className = `status-badge ${audit.combinedLevel.toLowerCase()}`;

  const gauge = el("risk-gauge");
  gauge.dataset.level = audit.combinedLevel.toLowerCase();
  gauge.style.setProperty("--value", String(audit.combinedRisk));

  el("kpi-hours").textContent = `${audit.scope.estimatedHours.min}–${audit.scope.estimatedHours.max} hrs`;
  const { fairFeeUsd: fee, fairFeeInr: inr } = audit.scope;
  el("kpi-fee-usd").textContent = `${fmtUsd(fee.min)}–${fmtUsd(fee.max)}`;
  el("kpi-fee-likely").textContent = fmtUsd(fee.likely);
  el("kpi-fee-inr").textContent = `${fmtInr(inr.min)}–${fmtInr(inr.max)}`;
  const outOf = document.createElement("small");
  outOf.textContent = "/100";
  el("kpi-risk").replaceChildren(String(audit.combinedRisk), outOf);
  el("modules-count").textContent = audit.scope.detectedModules.length || "";
  el("benchmark-note").replaceChildren(...benchmarkNote(audit.scope));

  renderChanges(audit);
  renderContract(audit);
  renderVerdict(audit.verdict);
  renderQuestions(audit.scope);

  const modList = el("modules-list");
  modList.innerHTML = audit.scope.detectedModules.length
    ? audit.scope.detectedModules
        .map(
          (m) =>
            `<li><strong>${escapeHtml(m.label)}</strong>: ${m.hoursMin}–${m.hoursMax} hrs` +
            (m.evidence ? `<div class="muted">Found in: “${escapeHtml(m.evidence)}”</div>` : "") +
            `</li>`
        )
        .join("")
    : `<li class="muted">Enter a project brief to see the features it finds.</li>`;

  el("milestones-list").innerHTML = audit.scope.recommendedMilestones
    .map((m) => `<li><strong>${escapeHtml(m.name)}</strong> — ${m.sharePct}% (${fmtUsd(m.amountUsd)} ${milestoneBasisLabel(audit)})</li>`)
    .join("");

  renderBriefFit(audit.scope);
  markStaleReply(audit);
  showRateWarning(audit.scope.exchangeRate.warning || "");
  renderPrivacyPanel();
}

// What each partner receives, with this page's own data, for the privacy panel.
function privacySharing() {
  return describePartnerSharing({
    contractText: el("contract-text")?.value || "",
    clientName: el("demo-client")?.value || ""
  });
}

function renderPrivacyPanel() {
  const list = el("privacy-partner-list");
  if (!list) return;
  list.innerHTML = privacySharing()
    .map(
      (p) => `<li><strong>${escapeHtml(p.label)}</strong> <span class="muted">(run by ${escapeHtml(p.runBy)})</span>
        <div>${escapeHtml(p.receives)}</div>
        <div class="muted">From this page now: ${escapeHtml(p.preview)}</div></li>`
    )
    .join("");
}

function renderConsentLog() {
  const list = el("consent-log-list");
  if (!list) return;
  if (consentLog.length === 0) {
    list.innerHTML = `<li class="muted">No partner has been asked yet in this visit.</li>`;
    return;
  }
  list.innerHTML = consentLog
    .map((entry) => {
      const where = entry.source === "demo" ? "scripted demo" : "assistant";
      const request = entry.request ? `<div class="muted"><code>${escapeHtml(entry.request)}</code></div>` : "";
      return `<li><strong>${escapeHtml(entry.decision)}</strong> · ${escapeHtml(entry.partner)} <span class="muted">(${escapeHtml(where)}, <time datetime="${escapeHtml(entry.timestamp)}">${escapeHtml(entry.timestamp.slice(11, 19))} UTC</time>)</span>${request}</li>`;
    })
    .join("");
}

/**
 * Show what Fairscope couldn't read in the brief. A brief it can't price (not a web or
 * app build, or not in English) shows no estimate at all, rather than a made-up web
 * estimate; one it read only in part keeps its estimate with a note on what was missed.
 *
 * :param scope: The analyzeScope result.
 */
function renderBriefFit(scope) {
  const fit = scope.briefFit;
  let box = el("brief-fit-note");
  if (!box) {
    box = document.createElement("div");
    box.id = "brief-fit-note";
    box.tabIndex = -1;
    el("answer-lead").after(box);
  }
  if (!fit || fit.status === "ok") {
    // An empty brief isn't refused, but there is no fee to show or reply to draft.
    const empty = scope.fairFeeUsd.max <= 0;
    el("fee").hidden = empty;
    el("reply-from-report").hidden = empty;
    box.className = "callout hidden";
    box.replaceChildren();
    return;
  }
  el("fee").hidden = !fit.priced;
  el("reply-from-report").hidden = !fit.priced;
  if (fit.priced) {
    box.className = "callout tone-warn";
    box.replaceChildren(node("strong", "", "Part of this brief wasn't read."), ` ${fit.notes.join(" ")}`);
    return;
  }
  // The verdict itself says why it isn't priced.
  box.className = "callout hidden";
  box.replaceChildren();
  el("modules-count").textContent = "";
  el("modules-list").innerHTML = `<li class="muted">${escapeHtml(fit.reason)}</li>`;
  el("milestones-list").innerHTML = `<li class="muted">No milestones: this brief isn't priced.</li>`;
  // Agents get {ok: false, reason} for this brief, with no verdict or questions, so show that.
  const badge = el("verdict-badge");
  badge.textContent = "Not priced";
  badge.className = "status-badge neutral";
  el("verdict-summary").textContent = "An agent gets no estimate for this brief, only the reason it can't be priced.";
  el("verdict-codes").replaceChildren();
}

/**
 * Show, or clear, a warning under the USD to INR field when its rate can't be used.
 *
 * :param warning: The warning text, or "" to restore the field's usual hint.
 */
function showRateWarning(warning) {
  const input = el("usd-to-inr");
  const hint = el("usd-to-inr-hint");
  if (!("defaultText" in hint.dataset)) hint.dataset.defaultText = hint.textContent;
  hint.textContent = warning || hint.dataset.defaultText;
  hint.classList.toggle("field__hint--warning", Boolean(warning));
  if (warning) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

/**
 * The warning for the rate now in the field, checked as the visitor types, before any
 * audit runs. The field's own min and max say the same, but a browser only shows that on
 * submit, and this page has no form to submit.
 *
 * :return: The warning text, or "".
 */
function liveRateWarning() {
  const input = el("usd-to-inr");
  if (input.validity.badInput) {
    return `That isn't a number, so the rule pack default of ₹${rulePack?.currency?.usdToInr} per USD is used instead.`;
  }
  if (input.value === "") return "";
  const n = Number(input.value);
  return Number.isFinite(n) && n >= USD_TO_INR_LIMITS.min && n <= USD_TO_INR_LIMITS.max
    ? ""
    : exchangeRateWarning(input.value, rulePack?.currency?.usdToInr);
}

const DECISION_LABELS = {
  phased: "Phased v1",
  full_scope: "Full scope",
  no_budget: "Full scope, no budget given",
  no_cheaper_phase: "Full scope, can't be split"
};

function counterSummary(p) {
  if (p.decision === "phased") {
    const fit = p.phase1OverBudget
      ? `Even the smallest working Phase 1 (${fmtUsd(p.revisedBudgetUsd)}) is above the ${fmtUsd(p.offeredBudgetUsd)} budget.`
      : `Phase 1 at ${fmtUsd(p.revisedBudgetUsd)} fits the ${fmtUsd(p.offeredBudgetUsd)} budget.`;
    return `${fit} Full scope: ${fmtUsd(p.fullScope.feeUsd.likely)}. Both phases: ${fmtUsd(p.totalAllPhasesUsd)} (each phase carries its own testing and handoff).`;
  }
  if (p.decision === "full_scope") {
    return `The ${fmtUsd(p.offeredBudgetUsd)} budget covers the full scope (fair range ${fmtUsd(p.fullScope.feeUsd.min)}–${fmtUsd(p.fullScope.feeUsd.max)}). Quote: ${fmtUsd(p.revisedBudgetUsd)}.`;
  }
  if (p.decision === "no_cheaper_phase") {
    return `The scope can't be split into a smaller working phase. Quote: ${fmtUsd(p.revisedBudgetUsd)} against a ${fmtUsd(p.offeredBudgetUsd)} budget.`;
  }
  return `No client budget entered. Quote at the likely fee: ${fmtUsd(p.revisedBudgetUsd)}.`;
}

function renderDiff(diff) {
  const pre = el("counter-diff");
  if (!diff) {
    pre.textContent = "No clause changes: paste contract text by the brief to get redlines.";
    return;
  }
  pre.replaceChildren(
    ...diff.split("\n").map((line) => {
      const span = document.createElement("span");
      span.className = line.startsWith("- ") ? "del" : line.startsWith("+ ") ? "add" : line.startsWith("# ") ? "note" : "";
      span.textContent = `${line}\n`;
      return span;
    })
  );
}

function renderCounterProposal(p) {
  const badge = el("counter-badge");
  badge.textContent = DECISION_LABELS[p.decision] || "Drafted";
  badge.className = `status-badge ${p.phase1OverBudget ? "high" : p.decision === "phased" ? "medium" : "low"}`;
  el("counter-summary").textContent = counterSummary(p);
  el("counter-phases").replaceChildren(
    ...p.phases.map((ph) => {
      const row = document.createElement("tr");
      for (const text of [ph.name, ph.modules.join(", "), `${ph.hours.min}–${ph.hours.max} hrs`, fmtUsd(ph.quoteUsd)]) {
        const td = document.createElement("td");
        td.textContent = text;
        row.append(td);
      }
      return row;
    })
  );
  el("counter-message").value = p.message;
  renderDiff(p.redlineDiff);
  el("counter-output").classList.remove("hidden");
  el("copy-counter").disabled = false;
  el("download-counter").disabled = false;
  el("counter-status").textContent = "";
}

/** What a reply was drafted from, to tell when the audit has moved on. */
const auditKey = ({ title, brief, contractText, scope }) => JSON.stringify([title, brief, contractText, scope.budgetUsd, scope.fairFeeUsd]);
let draftedFrom = "";

/** Warn beside a drafted reply when the audit no longer matches it. */
function markStaleReply(audit) {
  const drafted = !el("counter-output").classList.contains("hidden");
  el("counter-status").textContent = drafted && auditKey(audit) !== draftedFrom
    ? "The audit changed after this was drafted. Draft it again before you send it."
    : "";
}

export function draftCounterProposal() {
  const audit = runAuditFromInputs();
  lastProposal = buildCounterProposal({ scope: audit.scope, clauses: audit.clauses, title: audit.title });
  if (lastProposal.ok === false) {
    renderNoProposal(lastProposal.reason);
    return lastProposal;
  }
  draftedFrom = auditKey(audit);
  renderCounterProposal(lastProposal);
  return lastProposal;
}

/** Clear the counter-proposal and say why none was drafted. */
function renderNoProposal(reason) {
  const badge = el("counter-badge");
  badge.textContent = "Not drafted";
  badge.className = "status-badge neutral";
  el("counter-output").classList.add("hidden");
  el("copy-counter").disabled = true;
  el("download-counter").disabled = true;
  el("counter-status").textContent = `No counter-proposal: ${reason}`;
}

function counterMarkdown() {
  const message = el("counter-message").value;
  const diff = lastProposal?.redlineDiff;
  return diff ? `${message}\n\n---\n\n## Contract redlines\n\n\`\`\`diff\n${diff}\n\`\`\`\n` : `${message}\n`;
}

function renderReceipt(receipt) {
  el("receipt-code").textContent = receipt.shortCode;
  el("receipt-hash").textContent = receipt.sha256;
  el("receipt-time").textContent = receipt.lockedAt;
  el("receipt-box").classList.remove("hidden");
  el("verify-code").value = receipt.shortCode;
}

const VERIFY_STYLES = { intact: "ok", edited: "bad", code_mismatch: "bad", no_receipt: "warn" };

async function runVerify() {
  const out = el("verify-result");
  const result = await verifySow(el("verify-text").value, el("verify-code").value);
  // Intact against its own receipt only is not proof: a resealed copy passes that too.
  const style = result.ok && result.status === "intact" && !result.checkedAgainstKeptCode ? "warn" : VERIFY_STYLES[result.status];
  out.className = `callout verify-${result.ok ? style : "warn"}`;
  out.textContent = result.ok ? result.message : result.reason;
  if (result.ok && result.actualShortCode) {
    const detail = document.createElement("div");
    detail.className = "muted";
    detail.textContent = `This file's short code: ${result.actualShortCode} · SHA-256 ${result.actualSha256}`;
    out.append(detail);
  }
  return result;
}

function downloadMarkdown(filename, content) {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const AGREEMENT = {
  agreed: { tone: "ok", title: "Agreed", text: "Both offers are fair and within one $50 step of each other." },
  within_reach: { tone: "ok", title: "Within reach", text: "Both prices are inside the fair range. Settle on the price below." },
  apart: { tone: "warn", title: "Apart", text: "At least one price is outside the fair range. The settlement below is the fair middle." },
};
// The same comparison under a deal the agents reached: it describes where they started.
const OPENING = {
  agreed: "Both were already fair and within one $50 step of each other.",
  within_reach: "Both prices were inside the fair range.",
  apart: "At least one price was outside the fair range.",
};
const SIDE_NAMES = { freelancer: "Freelancer", client: "Client" };
const FAVORS = { freelancer: "leans toward the freelancer", client: "leans toward the client", balanced: "balanced" };
const STATUS_TONES = { fair: "low", needs_changes: "medium", unfair: "high" };

function node(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

function signedUsd(n) {
  return n === 0 ? "no change" : `${n > 0 ? "+" : "−"}${fmtUsd(Math.abs(n))}`;
}

/** Read both offers and the brief from the page, referee them, and show the result. */
export function refereeFromPage() {
  const offer = (side) => {
    const price = el(`ref-${side}-price`).value;
    const terms = el(`ref-${side}-terms`).value;
    return { budgetUsd: price ? Number(price) : 0, ...(terms.trim() ? { contractText: terms } : {}) };
  };
  const usdToInr = el("usd-to-inr").value ? Number(el("usd-to-inr").value) : undefined;
  const { result } = runAction("compare_offers", rulePack, {
    brief: el("project-brief").value,
    level: el("experience-level").value,
    usdToInr,
    answers: answersList(),
    freelancerOffer: offer("freelancer"),
    clientOffer: offer("client"),
  });
  renderReferee(result);
  return result;
}

/**
 * :param r: The compare_offers result.
 * :param settled: True when it sits under a deal the agents reached.
 */
function renderReferee(r, settled = false) {
  const box = el("referee-result");
  if (!r.ok) {
    box.replaceChildren(node("div", "callout tone-warn", r.reason));
    return;
  }
  const verdict = AGREEMENT[r.agreement];
  const head = node("div", settled ? "callout" : `callout tone-${verdict.tone}`);
  head.append(node("strong", "", settled ? "How the opening offers compared. " : `${verdict.title}. `), settled ? OPENING[r.agreement] : verdict.text,
    node("div", "muted", `Fair range for this brief: ${fmtUsd(r.fairFeeUsd.min)}–${fmtUsd(r.fairFeeUsd.max)}. Closer to fair: ${r.closerToFair === "tie" ? "neither, a tie" : SIDE_NAMES[r.closerToFair].toLowerCase()}.`));

  const stats = node("div", "stat-grid stat-grid--3");
  for (const [label, value] of [
    [settled ? "Referee's fair price" : "Settlement price", fmtUsd(r.settlement.priceUsd)],
    ["Freelancer moves", signedUsd(r.settlement.freelancerMovesUsd)],
    ["Client moves", signedUsd(r.settlement.clientMovesUsd)],
  ]) {
    const stat = node("div", "stat");
    stat.append(node("span", "label", label), node("strong", "stat__value", value));
    stats.append(stat);
  }

  const sides = node("div", "referee-sides");
  for (const side of ["freelancer", "client"]) {
    const s = r[side];
    const card = node("div", "report-block");
    const top = node("div", "report-block__head");
    top.append(node("h3", "", `${SIDE_NAMES[side]}'s offer: ${fmtUsd(s.budgetUsd)}`), node("span", `status-badge ${STATUS_TONES[s.fairness.status]}`, `${s.fairness.score}/100`));
    const issues = s.flags.filter((f) => f.harms && f.source !== "scope");
    const list = node("ul", "chip-row");
    for (const f of issues) {
      const chip = node("li", "chip");
      chip.append(node("code", "", f.code), ` hurts the ${f.harms}`);
      list.append(chip);
    }
    card.append(top, node("p", "muted", `${s.fairness.status.replace("_", " ")}; ${FAVORS[s.fairness.favors]}. Price ${s.fairness.priceScore}/100, terms ${s.fairness.termsScore}/100.`), list);
    sides.append(card);
  }
  const briefIssues = r.freelancer.flags.filter((f) => f.source === "scope");
  const brief = node("p", "muted");
  if (briefIssues.length) {
    brief.textContent = `Brief issues, the same for both offers and not scored: ${briefIssues.map((f) => f.code).join(", ")}. Fix them in the brief.`;
  }

  const terms = node("div", "report-block");
  terms.append(node("div", "report-block__head"));
  terms.firstChild.append(node("h3", "", "Settlement terms"));
  const changes = node("ul", "clean-list");
  for (const c of r.settlement.clauseChanges) {
    const li = node("li", "referee-change");
    li.append(node("strong", "", `Protects the ${c.harms}`), node("div", "muted", `Replace: “${c.find}”`), node("div", "", `With: ${c.replaceWith}`));
    changes.append(li);
  }
  for (const a of r.settlement.addClauses) {
    const li = node("li", "referee-change");
    li.append(node("strong", "", "Add"), node("div", "", a.clause));
    changes.append(li);
  }
  if (!changes.children.length) changes.append(node("li", "muted", "No clause changes needed."));
  const milestones = node("p", "muted", `Milestones: ${r.settlement.milestones.map((m) => `${m.sharePct}% ${fmtUsd(m.amountUsd)}`).join(" · ")}.`);
  terms.append(changes, milestones);

  box.replaceChildren(head, stats, sides, ...(briefIssues.length ? [brief] : []), terms);
}

const ROUND_LABELS = { open: "Opens", counter: "Offers", hold: "Holds", accept: "Agrees" };

/**
 * Let two agents settle the offers on the page. Each gets only its own walk-away price and
 * the other's last offer (rules/negotiation.js). The result shows the referee's view of the
 * opening offers below it, so a visitor can see where the settlement came from.
 *
 * :return: The negotiation, or null when an offer or limit is missing.
 */
export function negotiateFromPage() {
  const box = el("negotiation-result");
  const comparison = refereeFromPage();
  if (!comparison.ok) {
    box.replaceChildren();
    return null;
  }
  const limits = {};
  for (const side of ["freelancer", "client"]) {
    limits[side] = Number(el(`ref-${side}-limit`).value);
    if (!(limits[side] > 0)) {
      box.replaceChildren(node("div", "callout tone-warn", `Give the ${side}'s walk-away price. Only that side's agent uses it.`));
      el(`ref-${side}-limit`).focus();
      return null;
    }
    const price = Number(el(`ref-${side}-price`).value);
    if (side === "freelancer" ? price < limits[side] : price > limits[side]) {
      const problem = side === "freelancer" ? "below the lowest price they accept" : "above the highest price they pay";
      box.replaceChildren(node("div", "callout tone-warn", `The ${side}'s offer is ${problem}. Change one of the two.`));
      el(`ref-${side}-price`).focus();
      return null;
    }
  }
  const side = (name) => ({
    offer: { budgetUsd: Number(el(`ref-${name}-price`).value), contractText: el(`ref-${name}-terms`).value },
    limitUsd: limits[name],
  });
  const result = runNegotiation(rulePack, {
    brief: el("project-brief").value,
    level: el("experience-level").value,
    answers: answersList(),
    freelancer: side("freelancer"),
    client: side("client"),
  });

  const deal = result.outcome === "deal";
  if (deal) renderReferee(comparison, true);
  const head = node("div", `callout tone-${deal ? "ok" : "warn"}`);
  const range = `Fair range: ${fmtUsd(result.fairFeeUsd.min)}–${fmtUsd(result.fairFeeUsd.max)}.`;
  const changes = result.terms.clauseChanges.length + result.terms.addClauses.length;
  head.append(
    node("strong", "", deal ? `Deal at ${fmtUsd(result.priceUsd)}. ` : "No deal at this scope. "),
    deal
      ? `Settled in ${result.rounds.length - 1} round${result.rounds.length === 2 ? "" : "s"}${changes ? `, with ${changes} term${changes === 1 ? "" : "s"} changed or added` : ""}. ${range}`
      : result.noDealReason === "limits"
        ? `The two walk-away prices leave no fair price between them. ${range} Try a smaller first phase: draft the reply in Check a deal.`
        : `The agents stopped before their offers met, but a fair price inside both limits exists. ${range} See the referee's settlement below.`
  );
  const table = node("table", "negotiation-table");
  const headRow = node("tr");
  for (const label of ["Round", "Freelancer's agent", "Client's agent"]) {
    const th = node("th", "", label);
    th.scope = "col";
    headRow.append(th);
  }
  const thead = node("thead");
  thead.append(headRow);
  const body = node("tbody");
  result.rounds.forEach((round, i) => {
    const row = node("tr");
    row.append(node("td", "", i === 0 ? "Start" : String(i)));
    for (const name of ["freelancer", "client"]) {
      const cell = node("td");
      cell.append(node("strong", "", `${ROUND_LABELS[round[name].action]} ${fmtUsd(round[name].budgetUsd)}`), node("span", "muted", round[name].message));
      row.append(cell);
    }
    body.append(row);
  });
  table.append(thead, body);
  const wrap = node("div", "table-wrap");
  wrap.append(table);
  box.replaceChildren(head, wrap);
  return result;
}

const CHANGE_TONES = { change_order: "warn", likely_in_scope: "ok", removal: "ok", unclear: "warn" };
const CHANGE_TITLES = { change_order: "Change order needed", likely_in_scope: "Likely covered", removal: "Work removed", unclear: "Ask first" };
let lastChangeOrder = "";

/** What was agreed, as the page holds it: the SOW in the verify box or, without one, the brief. */
function agreedBaseline() {
  const sowText = el("verify-text").value.trim();
  return sowText
    ? { sowText, expectedCode: el("verify-code").value }
    : { originalBrief: el("project-brief").value, level: el("experience-level").value };
}

/** Check the client's new request against the SOW in the verify box, or the page's brief. */
export async function checkChangeFromPage() {
  const box = el("change-result");
  const result = await diffScope(rulePack, { newRequest: el("change-request").value, ...agreedBaseline() });
  lastChangeOrder = result.ok ? result.changeOrder : "";
  el("change-copy").disabled = !lastChangeOrder;
  el("change-copy").textContent = "Copy change order";
  if (!result.ok) {
    box.replaceChildren(node("div", "callout tone-warn", result.reason));
    return result;
  }
  const head = node("div", `callout tone-${CHANGE_TONES[result.status]}`);
  head.append(node("strong", "", `${CHANGE_TITLES[result.status]}. `), result.summary,
    node("div", "muted", `Compared with ${result.baseline.source === "sow" ? `the sealed SOW ${result.baseline.shortCode || ""}` : "the brief in Check a deal"}.`));
  const parts = [head];
  if (result.questions.length) {
    const ask = node("div");
    const list = node("ul", "clean-list");
    for (const question of result.questions) list.append(node("li", "", question));
    ask.append(node("strong", "", "Ask the client"), list);
    parts.push(ask);
  }
  if (lastChangeOrder) parts.push(node("pre", "", lastChangeOrder));
  box.replaceChildren(...parts);
  return result;
}

// Public API exposed to ./site-actions.js for the Open Agentic Web runtime
window.FairscopeApp = {
  getWorkspaceState() {
    const { sowText } = agreedBaseline();
    return {
      title: el("project-title").value,
      brief: el("project-brief").value,
      level: el("experience-level").value,
      budgetUsd: el("budget-usd").value ? Number(el("budget-usd").value) : null,
      usdToInr: el("usd-to-inr").value ? Number(el("usd-to-inr").value) : null,
      contractText: el("contract-text").value,
      answers: answersList(),
      sealedSow: sowText ? { shortCode: readSow(sowText)?.shortCode || null } : null,
      peerUrls: {
        rateBenchmarker: el("peer-rates-link").href,
        clauseGuard: el("peer-clauses-link").href,
        contractLens: el("partner-contractlens-link").href,
        counterpartyCheck: el("partner-counterparty-link").href
      },
      lastAudit
    };
  },
  setProjectBrief({ title, brief, level, budgetUsd, usdToInr, contractText, answers }) {
    if (Array.isArray(answers)) {
      pageAnswers = new Map(answers.filter((a) => a && a.code && a.choice).map((a) => [String(a.code), String(a.choice)]));
    }
    if (typeof title === "string") el("project-title").value = title;
    if (typeof brief === "string") el("project-brief").value = brief;
    if (typeof level === "string") el("experience-level").value = level;
    if (budgetUsd !== undefined && budgetUsd !== null) el("budget-usd").value = String(budgetUsd);
    if (usdToInr === 0 || usdToInr === null) el("usd-to-inr").value = "";
    else if (usdToInr !== undefined) el("usd-to-inr").value = String(usdToInr);
    if (typeof contractText === "string") el("contract-text").value = contractText;
    return this.getWorkspaceState();
  },
  analyzeScopeAndClauses() {
    return runAuditFromInputs();
  },
  draftCounterProposal() {
    return draftCounterProposal();
  },
  async lockAndExportSow() {
    // Always from the fields as they are now: an audit run before the last edit would
    // seal a project the visitor (or the assistant, after set_project_brief) has changed.
    const audit = runAuditFromInputs();
    const proposal = buildCounterProposal({ scope: audit.scope, clauses: audit.clauses, title: audit.title });
    if (proposal.ok === false) {
      return { exported: false, reason: `Nothing to lock: ${proposal.reason}` };
    }
    const body = buildSowMarkdown({
      audit,
      proposal,
      exchangeRateLabel: exchangeRateLabel(audit.scope.exchangeRate),
      date: new Date().toISOString().slice(0, 10)
    });
    const { document: sow, receipt } = await sealSow(body, {
      lockedAt: new Date().toISOString(),
      rulePackId: audit.scope.rulePackId
    });
    downloadMarkdown("fairscope-sow.md", sow);
    lastReceipt = receipt;
    renderReceipt(receipt);
    // Ready to verify, or to check the client's next request against.
    el("verify-text").value = sow;
    return {
      exported: true,
      filename: "fairscope-sow.md",
      combinedRisk: audit.combinedRisk,
      title: audit.title,
      agreedPriceUsd: proposal.phases[0].quoteUsd,
      covers: proposal.phases[0].name,
      sha256: receipt.sha256,
      shortCode: receipt.shortCode,
      lockedAt: receipt.lockedAt,
      note: "Give the visitor the short code and tell them to send it to the client separately from the file."
    };
  },
  getAgreedBaseline() {
    return agreedBaseline();
  },
  verifySow(sowText, expectedCode) {
    return verifySow(sowText, expectedCode);
  },
  /**
   * What each partner receives, from this page's data now, and this visit's consent log.
   * Nothing here is sent anywhere.
   */
  getPrivacyReceipt() {
    return {
      partners: privacySharing(),
      consentLog: consentLog.map((entry) => ({ ...entry }))
    };
  },
  /**
   * Log a partner consent decision. The request is cut to the 140 characters the card
   * shows, and contact details and the project title are removed before it is kept.
   *
   * :param info: {source, peerOrigin, peerLabel, decision, requestText}.
   * :return: The entry.
   */
  recordConsentDecision(info) {
    const entry = consentLogEntry(info, [el("project-title")?.value || ""]);
    consentLog.unshift(entry);
    consentLog.length = Math.min(consentLog.length, CONSENT_LOG_LIMIT);
    renderConsentLog();
    return { ...entry };
  }
};

async function init() {
  const res = await fetch(RULE_PACK_URL);
  rulePack = await res.json();
  const fxDefault = rulePack.currency?.usdToInr;
  const fxAsOf = rulePack.provenance?.currency?.asOf;
  el("usd-to-inr").placeholder = `Default ${fxDefault}${fxAsOf ? ` (set ${fxAsOf})` : ""}`;
  el("usd-to-inr").min = String(USD_TO_INR_LIMITS.min);
  el("usd-to-inr").max = String(USD_TO_INR_LIMITS.max);
  el("usd-to-inr").addEventListener("input", () => showRateWarning(liveRateWarning()));

  el("questions-list").addEventListener("change", (event) => {
    const code = event.target?.dataset?.code;
    if (!code) return;
    if (event.target.value) pageAnswers.set(code, event.target.value);
    else pageAnswers.delete(code);
    runAuditFromInputs();
    el(`answer-${code}`)?.focus();
  });
  el("preset-risky").addEventListener("click", () => {
    window.FairscopeApp.setProjectBrief({ ...PRESETS.risky, answers: [] });
    runAuditFromInputs();
  });
  el("preset-clean").addEventListener("click", () => {
    window.FairscopeApp.setProjectBrief({ ...PRESETS.clean, answers: [] });
    runAuditFromInputs();
  });
  el("run-audit").addEventListener("click", () => {
    runAuditFromInputs();
    showReport();
  });
  for (const id of ["project-brief", "contract-text"]) {
    el(id).addEventListener("input", renderExampleHint);
  }
  for (const id of ["project-brief", "project-title"]) {
    el(id).addEventListener("input", renderNegotiateBrief);
  }
  el("ref-compare").addEventListener("click", () => {
    el("negotiation-result").replaceChildren();
    refereeFromPage();
  });
  el("ref-negotiate").addEventListener("click", negotiateFromPage);
  el("change-check").addEventListener("click", checkChangeFromPage);
  el("change-copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(lastChangeOrder);
      el("change-copy").textContent = "Copied";
    } catch {
      el("change-copy").textContent = "Copy blocked: select the text";
    }
  });
  el("ref-example").addEventListener("click", () => {
    if (!el("project-brief").value.trim()) window.FairscopeApp.setProjectBrief({ ...PRESETS.clean, answers: [] });
    const example = exampleOffers(rulePack, {
      brief: el("project-brief").value,
      level: el("experience-level").value,
      answers: answersList(),
    });
    for (const side of example ? ["freelancer", "client"] : []) {
      el(`ref-${side}-price`).value = String(example[side].price);
      el(`ref-${side}-limit`).value = String(example[side].limit);
      el(`ref-${side}-terms`).value = example[side].terms;
    }
    negotiateFromPage();
  });
  el("draft-counter").addEventListener("click", draftCounterProposal);
  el("reply-from-report").addEventListener("click", () => {
    draftCounterProposal();
    openSection("counter-heading");
  });
  el("copy-counter").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(el("counter-message").value);
      el("counter-status").textContent = "Message copied.";
    } catch {
      el("counter-message").select();
      el("counter-status").textContent = "Copy was blocked: the message is selected, so press Ctrl+C or Cmd+C.";
    }
  });
  el("download-counter").addEventListener("click", () => {
    downloadMarkdown("fairscope-counter-proposal.md", counterMarkdown());
    el("counter-status").textContent = "Downloaded fairscope-counter-proposal.md.";
  });

  const dialog = el("confirm-lock-dialog");
  el("lock-scope-btn").addEventListener("click", () => {
    const audit = runAuditFromInputs();
    const proposal = buildCounterProposal({ scope: audit.scope, clauses: audit.clauses, title: audit.title });
    if (proposal.ok === false) {
      // Nothing was priced, so there is no scope to seal.
      openSection("results-heading");
      return;
    }
    const offer = proposal.phases[0];
    el("confirm-lock-summary").textContent =
      `Lock "${audit.title}" — ${offer.name}: ${offer.hours.min}–${offer.hours.max} hrs at ${fmtUsd(offer.quoteUsd)} — and download fairscope-sow.md?`;
    // A dialog keeps its last returnValue when it is dismissed with Esc, so clear it:
    // only a press of the confirm button may lock.
    dialog.returnValue = "";
    dialog.showModal();
  });
  dialog.addEventListener("close", () => {
    if (dialog.returnValue === "confirm") {
      window.FairscopeApp.lockAndExportSow().catch((error) => {
        el("receipt-box").classList.remove("hidden");
        el("receipt-code").textContent = "Not sealed";
        el("receipt-hash").textContent = error.message;
      }).finally(() => openSection("receipt-box"));
    }
  });

  el("copy-receipt").addEventListener("click", async () => {
    if (!lastReceipt) return;
    try {
      await navigator.clipboard.writeText(lastReceipt.shortCode);
      el("copy-receipt").textContent = "Copied";
    } catch {
      el("copy-receipt").textContent = "Copy blocked: select the code";
    }
  });
  el("verify-file").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (file) {
      el("verify-text").value = await file.text();
    }
  });
  el("verify-btn").addEventListener("click", runVerify);

  // Copy a suggested redline. One listener for every finding card, since the cards are
  // redrawn on each audit.
  document.addEventListener("click", async (event) => {
    const btn = event.target instanceof Element ? event.target.closest(".copy-redline-btn[data-copy-text]") : null;
    if (!btn) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(btn.dataset.copyText || "");
      copied = true;
    } catch {
      copied = false;
    }
    btn.textContent = copied ? "Copied" : "Copy failed";
    clearTimeout(Number(btn.dataset.resetTimer || 0));
    btn.dataset.resetTimer = String(
      setTimeout(() => {
        btn.textContent = "Copy";
      }, 1500)
    );
  });

  // The privacy panel previews this page's own data, so keep it current as it changes.
  for (const id of ["contract-text", "demo-client"]) {
    el(id)?.addEventListener("input", renderPrivacyPanel);
  }
  renderPrivacyPanel();
  renderConsentLog();


  // Load the risky preset on first visit so judges see live results immediately
  window.FairscopeApp.setProjectBrief(PRESETS.risky);
  runAuditFromInputs();
}

init();
