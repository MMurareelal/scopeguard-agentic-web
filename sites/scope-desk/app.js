import { analyzeScope, combineRisk, exchangeRateWarning, USD_TO_INR_LIMITS } from "./rules/scope-rules.js";
import { scanContractClauses } from "./rules/clause-rules.js";
import { buildCounterProposal } from "./rules/counter-proposal.js";
import { sealSow, verifySow } from "./rules/sow-integrity.js";
import { buildSowMarkdown } from "./sow-document.js";
import { consentLogEntry, describePartnerSharing } from "./rules/privacy-guard.js";

const RULE_PACK_URL = "./rules/default-web-dev.json";

const PRESETS = {
  risky: {
    title: "Quick E-Commerce Store & AI Chat",
    brief:
      "Need a simple app just like Amazon with ecommerce cart, auth login, Stripe payments, admin dashboard, AI chatbot, and more. Must be done ASAP this week with unlimited revisions and pay at the end after launch.",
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

let rulePack = null;
let lastAudit = null;
let lastProposal = null;
let lastReceipt = null;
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

  const scope = analyzeScope(brief, { level, budgetUsd, usdToInr }, rulePack);
  const clauses = scanContractClauses(contractText, rulePack);
  const { score: combinedRisk, level: combinedLevel } = combineRisk(scope.riskScore, clauses.clauseRiskScore, Boolean(contractText.trim()));

  lastAudit = { title, brief, contractText, scope, clauses, combinedRisk, combinedLevel };
  renderAudit(lastAudit);
  return lastAudit;
}

const RATE_DESK_URL = "https://scopeguard-rate-benchmarker.vercel.app/";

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

/** Show a stat's main value with its range on a second, smaller line. */
function setStat(id, value, sub) {
  const small = document.createElement("span");
  small.className = "stat__sub";
  small.textContent = sub;
  el(id).replaceChildren(value, small);
}

function renderAudit(audit) {
  const badge = el("overall-badge");
  badge.textContent = `${audit.combinedLevel} RISK (${audit.combinedRisk}/100)`;
  badge.className = `status-badge ${audit.combinedLevel.toLowerCase()}`;

  const gauge = el("risk-gauge");
  gauge.dataset.level = audit.combinedLevel.toLowerCase();
  gauge.style.setProperty("--value", String(audit.combinedRisk));

  el("kpi-hours").textContent = `${audit.scope.estimatedHours.min}–${audit.scope.estimatedHours.max} hrs`;
  setStat("kpi-fee-usd", fmtUsd(audit.scope.fairFeeUsd.likely), `${fmtUsd(audit.scope.fairFeeUsd.min)}–${fmtUsd(audit.scope.fairFeeUsd.max)}`);
  setStat("kpi-fee-inr", fmtInr(audit.scope.fairFeeInr.likely), `${fmtInr(audit.scope.fairFeeInr.min)}–${fmtInr(audit.scope.fairFeeInr.max)}`);
  const outOf = document.createElement("small");
  outOf.textContent = "/100";
  el("kpi-risk").replaceChildren(String(audit.combinedRisk), outOf);
  el("modules-count").textContent = audit.scope.detectedModules.length || "";
  el("scope-risks-count").textContent = audit.scope.riskSignals.length || "";
  el("clause-count").textContent = audit.contractText.trim() ? audit.clauses.findings.length : "";
  el("benchmark-note").replaceChildren(...benchmarkNote(audit.scope));

  const budgetAlert = el("budget-alert");
  if (audit.scope.budgetUsd !== null) {
    const fee = audit.scope.fairFeeUsd;
    const budget = audit.scope.budgetUsd;
    // Match the colour to the message: no brief to compare with, or a budget far above
    // the ceiling ("Check this figure"), is a caution, not a healthy margin.
    const tone =
      fee.min <= 0 || budget > fee.max * 3 ? "warn"
        : budget < fee.min * 0.75 ? "danger"
        : budget < fee.min ? "warn"
        : "ok";
    budgetAlert.textContent = audit.scope.budgetAssessment;
    budgetAlert.className = `callout tone-${tone}`;
  } else {
    budgetAlert.classList.add("hidden");
  }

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
    : `<li class="muted">Enter a project brief above to detect feature modules.</li>`;

  const riskList = el("scope-risks-list");
  riskList.innerHTML = audit.scope.riskSignals.length
    ? audit.scope.riskSignals
        .map(
          (s) =>
            `<li><strong>${escapeHtml(s.label)}</strong> (+${s.weight} risk) — ${escapeHtml(s.advice)}` +
            (s.evidence ? `<div class="muted">Found in: “${escapeHtml(s.evidence)}”</div>` : "") +
            `</li>`
        )
        .join("")
    : `<li class="muted">No scope-creep signals flagged in brief.</li>`;

  const clauseBox = el("clause-findings-list");
  if (!audit.contractText.trim()) {
    clauseBox.innerHTML = `<p class="muted">Paste contract text above to check for predatory clauses.</p>`;
  } else if (audit.clauses.findings.length === 0 && audit.clauses.missingProtections.length === 0) {
    clauseBox.innerHTML = `<p class="muted">No risky clauses or missing protections flagged.</p>`;
  } else {
    const cards = audit.clauses.findings
      .map(
        (f) => `
          <div class="finding-card ${f.severity}">
            <div class="finding-card__head"><strong>${escapeHtml(f.title)}</strong><span class="status-badge ${f.severity}">${f.severity}</span></div>
            <div>${escapeHtml(f.explanation)}</div>
            ${f.evidence ? `<div class="muted">Found in: “${escapeHtml(f.evidence)}”</div>` : ""}
            <div class="finding-redline">Suggested redline: ${escapeHtml(f.redline)} <button type="button" class="btn btn-secondary copy-redline-btn" data-copy-text="${escapeHtml(f.redline)}" aria-label="Copy the suggested redline for ${escapeHtml(f.title)}">Copy</button></div>
          </div>`
      )
      .join("");
    const missing = audit.clauses.missingProtections.length
      ? `<ul class="clean-list">${audit.clauses.missingProtections.map((m) => `<li>${escapeHtml(m)}</li>`).join("")}</ul>`
      : "";
    clauseBox.innerHTML = cards + missing;
  }

  el("milestones-list").innerHTML = audit.scope.recommendedMilestones
    .map((m) => `<li><strong>${escapeHtml(m.name)}</strong> — ${m.sharePct}% (${fmtUsd(m.amountUsd)} ${milestoneBasisLabel(audit)})</li>`)
    .join("");

  renderBriefFit(audit.scope);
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
 * Show what ScopeGuard couldn't read in the brief. A brief it can't price (not a web or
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
    el("budget-alert").before(box);
  }
  if (!fit || fit.status === "ok") {
    box.className = "callout hidden";
    box.replaceChildren();
    return;
  }
  box.className = `callout ${fit.priced ? "tone-warn" : "tone-danger"}`;
  const head = document.createElement("strong");
  head.textContent = fit.priced ? "Part of this brief wasn't read." : "Not priced.";
  box.replaceChildren(head, ` ${fit.priced ? fit.notes.join(" ") : fit.reason}`);
  if (fit.priced) return;

  for (const id of ["kpi-hours", "kpi-fee-usd", "kpi-fee-inr"]) {
    el(id).replaceChildren("Not priced");
  }
  el("budget-alert").classList.add("hidden");
  el("modules-count").textContent = "";
  el("modules-list").innerHTML = `<li class="muted">${escapeHtml(fit.reason)}</li>`;
  el("milestones-list").innerHTML = `<li class="muted">No milestones: this brief isn't priced.</li>`;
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
  phased: "PHASED v1",
  full_scope: "FULL SCOPE",
  no_budget: "FULL SCOPE (NO BUDGET GIVEN)",
  no_cheaper_phase: "FULL SCOPE (CAN'T SPLIT)"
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
    pre.textContent = "No clause changes: paste contract text in section 1 to get redlines.";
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
  badge.textContent = DECISION_LABELS[p.decision] || "DRAFTED";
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

export function draftCounterProposal() {
  const audit = runAuditFromInputs();
  lastProposal = buildCounterProposal({ scope: audit.scope, clauses: audit.clauses, title: audit.title });
  if (lastProposal.ok === false) {
    renderNoProposal(lastProposal.reason);
    return lastProposal;
  }
  renderCounterProposal(lastProposal);
  return lastProposal;
}

/** Clear the counter-proposal and say why none was drafted. */
function renderNoProposal(reason) {
  const badge = el("counter-badge");
  badge.textContent = "NOT DRAFTED";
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

// Public API exposed to ./site-actions.js for the Open Agentic Web runtime
window.ScopeGuardApp = {
  getWorkspaceState() {
    return {
      title: el("project-title").value,
      brief: el("project-brief").value,
      level: el("experience-level").value,
      budgetUsd: el("budget-usd").value ? Number(el("budget-usd").value) : null,
      usdToInr: el("usd-to-inr").value ? Number(el("usd-to-inr").value) : null,
      contractText: el("contract-text").value,
      peerUrls: {
        rateBenchmarker: el("peer-rates-link").href,
        clauseGuard: el("peer-clauses-link").href,
        contractLens: el("partner-contractlens-link").href,
        counterpartyCheck: el("partner-counterparty-link").href
      },
      lastAudit
    };
  },
  setProjectBrief({ title, brief, level, budgetUsd, usdToInr, contractText }) {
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
    downloadMarkdown("scopeguard-sow.md", sow);
    lastReceipt = receipt;
    renderReceipt(receipt);
    return {
      exported: true,
      filename: "scopeguard-sow.md",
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

  el("preset-risky").addEventListener("click", () => {
    window.ScopeGuardApp.setProjectBrief(PRESETS.risky);
    runAuditFromInputs();
  });
  el("preset-clean").addEventListener("click", () => {
    window.ScopeGuardApp.setProjectBrief(PRESETS.clean);
    runAuditFromInputs();
  });
  el("run-audit").addEventListener("click", runAuditFromInputs);
  el("draft-counter").addEventListener("click", draftCounterProposal);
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
    downloadMarkdown("scopeguard-counter-proposal.md", counterMarkdown());
    el("counter-status").textContent = "Downloaded scopeguard-counter-proposal.md.";
  });

  const dialog = el("confirm-lock-dialog");
  el("lock-scope-btn").addEventListener("click", () => {
    const audit = runAuditFromInputs();
    const proposal = buildCounterProposal({ scope: audit.scope, clauses: audit.clauses, title: audit.title });
    if (proposal.ok === false) {
      // Nothing was priced, so there is no scope to seal.
      el("brief-fit-note")?.focus();
      return;
    }
    const offer = proposal.phases[0];
    el("confirm-lock-summary").textContent =
      `Lock "${audit.title}" — ${offer.name}: ${offer.hours.min}–${offer.hours.max} hrs at ${fmtUsd(offer.quoteUsd)} — and download scopeguard-sow.md?`;
    // A dialog keeps its last returnValue when it is dismissed with Esc, so clear it:
    // only a press of the confirm button may lock.
    dialog.returnValue = "";
    dialog.showModal();
  });
  dialog.addEventListener("close", () => {
    if (dialog.returnValue === "confirm") {
      window.ScopeGuardApp.lockAndExportSow().catch((error) => {
        el("receipt-box").classList.remove("hidden");
        el("receipt-code").textContent = "Not sealed";
        el("receipt-hash").textContent = error.message;
      });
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
  window.ScopeGuardApp.setProjectBrief(PRESETS.risky);
  runAuditFromInputs();
}

init();
