// The no-key demo's script: what the assistant does, step by step, for a visitor with no
// AI model key. No model runs. Every step and every sentence the demo's "assistant" says
// is fixed in this file. The tool results are real: the page's own read actions, and each
// partner's shared read action on the partner's own origin, called only after the visitor
// agrees on a consent card that shows exactly what will be sent.
//
// This file has no DOM and no network code, so Node tests can run the whole script with
// stand-ins. demo-replay.js draws it on the page and does the real calls.

/**
 * The sites the demo asks, with the bridge each shares its reads through. Each network URL
 * is the one the assistant itself calls (scopeguard_desk.hocon), and each origin is in
 * agent-manifest.json's allowed_peers; tests/no-key-demo.test.mjs checks both.
 */
export const DEMO_PARTNERS = Object.freeze({
  rates: Object.freeze({
    key: "rates",
    label: "ScopeGuard Rate Desk",
    owner: "ScopeGuard (this project)",
    network: "https://scopeguard-rate-benchmarker.vercel.app/scopeguard_rates",
    bridge: "https://scopeguard-rate-benchmarker.vercel.app/bridge/action-bridge.html",
    page: "https://scopeguard-rate-benchmarker.vercel.app/",
  }),
  contractlens: Object.freeze({
    key: "contractlens",
    label: "ContractLens",
    owner: "another team (Peng Zou)",
    network: "https://zoupeng-ai.github.io/contractlens/contractlens",
    bridge: "https://zoupeng-ai.github.io/contractlens/bridge/action-bridge.html",
    page: "https://zoupeng-ai.github.io/contractlens/",
  }),
  counterparty: Object.freeze({
    key: "counterparty",
    label: "Counterparty Check",
    owner: "another team (foxapis.com)",
    network: "https://foxapis.com/agentic/counterparty_check",
    bridge: "https://foxapis.com/agentic/bridge/action-bridge.html",
    page: "https://foxapis.com/agentic/",
  }),
});

/** The actions the demo may call, and where. All of them only read. */
export const DEMO_ACTIONS = Object.freeze({
  page: Object.freeze(["get_workspace_state", "run_scope_audit"]),
  rates: Object.freeze(["get_rate_tiers"]),
  contractlens: Object.freeze(["audit_clause_text"]),
  counterparty: Object.freeze(["check_company", "check_chosen_company"]),
});

/** Shown above the demo and on every step, so nobody mistakes it for a model's reply. */
export const DEMO_LABEL =
  "Scripted demo: no AI model runs. The steps and the assistant's words are fixed in this page's code. Every tool result is real, read just now from this page or from the partner's own site.";

/** The longest contract text the demo sends to ContractLens. */
export const MAX_CONTRACT_CHARS = 12000;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// A run of digits with spaces, dots, dashes or brackets between them, and an optional
// leading +. It counts as a phone number only with 10 to 15 digits and when it isn't a
// date, so amounts ($12,000), terms (Net 90) and dates (2026-12-19) stay.
const DIGIT_RUN = /\+?\(?\d(?:[\s.()-]{0,2}\d){6,}/g;
const DATE = /^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$|^\d{1,2}[-/.]\d{1,2}[-/.]\d{4}$/;

function isPhone(run) {
  const digits = run.replace(/\D/g, "").length;
  return digits >= 10 && digits <= 15 && !DATE.test(run.trim());
}

/**
 * Remove contact details from contract text before it leaves the page.
 *
 * :param text: The contract text from the page.
 * :return: {text, removed}: the text with each email address and phone number replaced by
 *   [email] or [phone], and how many were replaced.
 */
export function redactContactDetails(text) {
  let removed = 0;
  const out = String(text || "")
    .replace(EMAIL, () => {
      removed += 1;
      return "[email]";
    })
    .replace(DIGIT_RUN, (run) => {
      if (!isPhone(run)) return run;
      removed += 1;
      return "[phone]";
    });
  return { text: out, removed };
}

/**
 * Tidy the client business name the visitor typed: one line, no extra spaces, at most
 * 120 characters (Counterparty Check's own limit).
 *
 * :param value: What the visitor typed.
 * :return: The name, or "" when nothing usable is left.
 */
export function cleanBusinessName(value) {
  const name = String(value || "").replace(/\s+/g, " ").trim().slice(0, 120);
  return name.replace(/[^\p{L}\p{N}]/gu, "").length >= 2 ? name : "";
}

/** "$12,155" for a number, "?" for anything else. */
export function usd(value) {
  return Number.isFinite(Number(value)) && value !== null && value !== ""
    ? `$${Math.round(Number(value)).toLocaleString("en-US")}`
    : "?";
}

/**
 * Plain words for the page's audit.
 *
 * :param audit: run_scope_audit's result.
 * :return: One sentence.
 */
export function describeAudit(audit) {
  const scope = audit?.scope || {};
  const clauses = audit?.clauses || {};
  const risky = (clauses.findings || []).length;
  const missing = (clauses.missingProtections || []).length;
  const clauseText = audit?.contractText?.trim()
    ? `${risky} risky clause${risky === 1 ? "" : "s"} and ${missing} missing protection${missing === 1 ? "" : "s"} in the contract`
    : "no contract on the page";
  if (scope.briefFit && scope.briefFit.priced === false) {
    return `ScopeGuard can't price this brief (${scope.briefFit.reason}), and found ${clauseText}.`;
  }
  const hours = scope.estimatedHours || {};
  const fee = scope.fairFeeUsd || {};
  return `${hours.min}–${hours.max} hours, a fair fee of ${usd(fee.min)}–${usd(fee.max)} (likely ${usd(fee.likely)}) at the ${scope.experienceLevel || "chosen"} tier, and ${clauseText}.`;
}

/**
 * Compare the client's budget with the fair fee, in plain words.
 *
 * :param scope: The audit's scope result.
 * :return: One sentence, or "" when there is no budget or no price.
 */
export function describeBudget(scope) {
  if (!scope || (scope.briefFit && scope.briefFit.priced === false)) return "";
  const budget = scope.budgetUsd;
  const fee = scope.fairFeeUsd || {};
  if (budget === null || budget === undefined || !Number.isFinite(Number(budget))) return "The client gave no budget.";
  if (budget < fee.min) {
    const short = Math.round((1 - budget / fee.min) * 100);
    return `The client's ${usd(budget)} is ${short}% below the lowest fair fee (${usd(fee.min)}).`;
  }
  if (budget > fee.max) return `The client's ${usd(budget)} is above the fair range.`;
  return `The client's ${usd(budget)} is inside the fair range.`;
}

/**
 * Plain words for Rate Desk's tiers, for the tier the page uses.
 *
 * :param result: get_rate_tiers's result.
 * :param level: The page's rate tier.
 * :param pageRate: The hourly band the page's audit used, {min, max}, or null.
 * :return: One sentence.
 */
export function describeRates(result, level, pageRate) {
  const tier = result?.hourlyRateTiers?.[level];
  if (!tier) return `Rate Desk answered but lists no ${level} tier.`;
  const same = pageRate && pageRate.min === tier.usdMin && pageRate.max === tier.usdMax;
  return `Rate Desk publishes ${usd(tier.usdMin)}–${usd(tier.usdMax)}/hr for the ${level} tier${
    tier.inrMin ? ` (₹${tier.inrMin.toLocaleString("en-IN")}–₹${tier.inrMax.toLocaleString("en-IN")})` : ""
  }${pageRate ? (same ? ", the same band this page priced with" : `, but this page priced with ${usd(pageRate.min)}–${usd(pageRate.max)}/hr`) : ""}.`;
}

/**
 * Plain words for ContractLens's audit, next to this page's own clause count.
 *
 * :param result: audit_clause_text's result.
 * :param ourCount: How many risky clauses this page found.
 * :return: One sentence.
 */
export function describeContractLens(result, ourCount) {
  const counts = result?.counts || {};
  const findings = Array.isArray(result?.findings) ? result.findings : [];
  const titles = findings
    .filter((f) => f && f.severity !== "info")
    .slice(0, 3)
    .map((f) => `${String(f.titleEn || f.title || f.id).slice(0, 90)}${f.matchedLine ? ` (line ${f.matchedLine})` : ""}`);
  const total = Number.isFinite(counts.total) ? counts.total : findings.length;
  return `ContractLens scores the contract ${Number.isFinite(result?.score) ? `${result.score}/100` : "?"}${
    result?.grade ? ` (${result.grade})` : ""
  } with ${total} finding${total === 1 ? "" : "s"}: ${counts.high ?? "?"} high, ${counts.medium ?? "?"} medium. ScopeGuard's own rules found ${ourCount}.${
    titles.length ? ` Its top flags: ${titles.join("; ")}.` : ""
  }`;
}

/**
 * Plain words for Counterparty Check's records of the company picked. No verdict: it gives
 * none, and the demo adds none.
 *
 * :param result: check_chosen_company's result.
 * :return: {text, links}, where links are [{label, url}] to the records.
 */
export function describeRecords(result) {
  if (!result || result.ok === false) {
    return { text: `Counterparty Check did not read the records: ${String(result?.reason || "no reason given").slice(0, 300)}`, links: [] };
  }
  const findings = Array.isArray(result.findings) ? result.findings : [];
  const parts = [];
  const links = [];
  for (const f of findings) {
    if (!f || f.source === "identity") continue;
    const n = Array.isArray(f.records) ? f.records.length : 0;
    const state = f.status === "found" ? `${n} record${n === 1 ? "" : "s"}` : f.status === "not_checked" ? "not checked" : "none under this company";
    parts.push(`${String(f.label || f.source).slice(0, 60)}: ${state}`);
    for (const r of (f.records || []).slice(0, 3)) {
      if (/^https:\/\/[^\s"'<>]+$/.test(String(r?.link || ""))) {
        links.push({ label: `${String(r.name || f.label).slice(0, 60)}${r.date ? `, ${String(r.date).slice(0, 10)}` : ""}`, url: r.link });
      }
    }
  }
  const saved = result.saved || result.label ? ` (${String(result.label || "saved example").slice(0, 120)})` : "";
  const name = String(result.chosen?.name || result.asked || "the company").slice(0, 120);
  return {
    text: `Counterparty Check lists the public records tied to ${name}${saved}: ${parts.join("; ") || "no sources returned"}. It gives no score and no verdict, and neither does this demo.`,
    links,
  };
}

/**
 * Runs the demo's steps against an io object, which does the real work.
 *
 * io must provide:
 * - emit(event): show one step. Events are {kind: "visitor"|"say"|"tool"|"summary", ...}.
 * - callLocal(name, args): run one of this page's read actions; resolves to its result.
 * - callPartner(partner, name, args): run one of a partner's shared reads; resolves to its
 *   result or rejects with an Error.
 * - consent(card): ask the visitor; resolves to true (allow) or false (decline). Nothing is
 *   sent to the partner unless it resolves to true.
 * - pick({question, choices}): let the visitor pick one choice; resolves to it, or null.
 */
export class DemoScript {
  constructor(io) {
    this.io = io;
    this.links = [];
  }

  /**
   * Play the whole demo once.
   *
   * :param options: {clientName}: the client business name to look up, or "" to skip it.
   * :return: The summary event.
   */
  async run({ clientName = "" } = {}) {
    const name = cleanBusinessName(clientName);
    this.io.emit({
      kind: "visitor",
      text: `Check this brief and contract before I sign: is the budget fair and are the clauses safe? Ask the other desks too${name ? `, and tell me what is on record about my client, ${name}` : ""}.`,
    });

    const state = await this.local("get_workspace_state", {}, (s) =>
      `Read the page: "${String(s.title || "Untitled").slice(0, 80)}", ${s.level || "?"} tier, budget ${s.budgetUsd === null ? "none" : usd(s.budgetUsd)}, ${String(s.contractText || "").trim().length} characters of contract.`,
    );
    if (!state) return this.finish(["The page's fields could not be read, so the demo stopped."]);

    const audit = await this.local("run_scope_audit", {}, describeAudit);
    if (!audit) return this.finish(["The page's audit did not run, so the demo stopped."]);
    const lines = [describeAudit(audit)];
    const budgetLine = describeBudget(audit.scope);
    if (budgetLine) lines.push(budgetLine);

    // Rate Desk: our own peer, on its own origin.
    const ratesLine = (r) => describeRates(r, audit.scope?.experienceLevel || state.level, audit.scope?.hourlyRateUsd || null);
    const tiers = await this.partner(DEMO_PARTNERS.rates, "get_rate_tiers", {}, "Asks for its published rate tiers. Sends nothing from this page.", { describe: ratesLine });
    if (tiers) lines.push(ratesLine(tiers));

    // ContractLens: another team's auditor, for a second opinion on the clauses.
    const contract = String(state.contractText || "").trim();
    if (contract) {
      const { text, removed } = redactContactDetails(contract.slice(0, MAX_CONTRACT_CHARS));
      const note = `Sends the contract text from this page${contract.length > MAX_CONTRACT_CHARS ? `, cut to its first ${MAX_CONTRACT_CHARS.toLocaleString("en-US")} characters` : ""}${
        removed ? `, with ${removed} email address${removed === 1 ? "" : "es"} or phone number${removed === 1 ? "" : "s"} replaced` : ""
      }. No title, budget or brief.`;
      const lensLine = (r) => describeContractLens(r, (audit.clauses?.findings || []).length);
      const second = await this.partner(DEMO_PARTNERS.contractlens, "audit_clause_text", { text, lang: "en" }, note, { describe: lensLine });
      if (second) lines.push(lensLine(second));
    } else {
      this.io.emit({ kind: "say", text: "There is no contract on the page, so I won't ask ContractLens." });
    }

    // Counterparty Check: another team's public-records desk, about the client.
    if (name) {
      const records = await this.lookUpClient(name);
      if (records) lines.push(records);
    }

    lines.push("Fees are ScopeGuard's own 2026 benchmarks, not live quotes; clause findings are educational, not legal advice.");
    return this.finish(lines);
  }

  /**
   * Ask Counterparty Check about a business: list the companies that hold the name, let the
   * visitor pick one (the demo never picks), then read that company's records.
   *
   * :param name: The business name.
   * :return: One sentence for the summary, or "".
   */
  async lookUpClient(name) {
    const partner = DEMO_PARTNERS.counterparty;
    const listLine = (r) => {
      const n = Array.isArray(r?.choices) ? r.choices.filter((c) => c && !c.nameOnly).length : 0;
      return r?.status === "needs_disambiguation"
        ? `${n} compan${n === 1 ? "y that files" : "ies that file"} with the SEC hold the name ${name}, plus a "None of these" choice.`
        : `No company list: ${String(r?.message || r?.reason || "no answer").slice(0, 200)}`;
    };
    const list = await this.partner(partner, "check_company", { name }, "Sends only the business name you typed.", { describe: listLine });
    if (!list) return "";
    const choices = Array.isArray(list.choices) ? list.choices.filter((c) => c && typeof c.id === "string" && typeof c.name === "string") : [];
    if (list.status !== "needs_disambiguation" || !choices.length) {
      return `Counterparty Check could not list companies for ${name}: ${String(list.message || list.reason || "no answer").slice(0, 300)}`;
    }
    this.io.emit({ kind: "say", text: `${String(list.question || `Which ${name} do you mean?`).slice(0, 160)} Counterparty Check never picks for you, so I won't either.` });
    const picked = await this.io.pick({ question: String(list.question || `Which ${name} do you mean?`).slice(0, 160), choices: choices.slice(0, 7) });
    if (!picked) {
      this.io.emit({ kind: "say", text: "You didn't pick a company, so I didn't read any records." });
      return `You didn't pick which ${name} you mean, so no records were read.`;
    }
    const args = { id: picked.id, name: picked.name };
    const records = await this.partner(partner, "check_chosen_company", args, `Sends the company you picked: its id (${picked.id.slice(0, 40)}) and name.`, {
      alreadyAgreed: true,
      describe: (r) => describeRecords(r).text,
    });
    if (!records) return "";
    const { text, links } = describeRecords(records);
    this.links.push(...links);
    return text;
  }

  /**
   * Run one of this page's read actions and show it.
   *
   * :return: The result, or null when it failed.
   */
  async local(action, args, describe) {
    try {
      const result = await this.io.callLocal(action, args);
      this.io.emit({ kind: "tool", where: "page", label: "This page", action: `website_${action}`, args, status: "ok", summary: describe(result) });
      return result;
    } catch (error) {
      this.io.emit({ kind: "tool", where: "page", label: "This page", action: `website_${action}`, args, status: "error", summary: String(error?.message || error).slice(0, 300) });
      return null;
    }
  }

  /**
   * Ask a partner, after its consent card. A declined card sends nothing.
   *
   * :param partner: An entry of DEMO_PARTNERS.
   * :param action: The partner's shared read action.
   * :param args: Exactly what will be sent.
   * :param note: One line for the card on what is sent.
   * :param options: {alreadyAgreed, describe}. alreadyAgreed is true when the visitor's own
   *   pick is the consent for this call, as for the company they picked from the partner's
   *   list. describe turns the result into the step's line.
   * :return: The result, or null when declined, refused or failed.
   */
  async partner(partner, action, args, note, { alreadyAgreed = false, describe = null } = {}) {
    const card = { partner, action, args, note, requestText: JSON.stringify(args, null, 2) };
    const allowed = alreadyAgreed ? true : await this.io.consent(card);
    const base = { kind: "tool", where: "partner", label: partner.label, origin: new URL(partner.bridge).origin, action, args };
    if (!allowed) {
      this.io.emit({ ...base, status: "declined", summary: `You declined, so nothing was sent to ${partner.label}.` });
      return null;
    }
    try {
      const result = await this.io.callPartner(partner, action, args);
      if (result && result.ok === false && !result.limit) {
        this.io.emit({ ...base, status: "refused", summary: `${partner.label} refused: ${String(result.reason || "no reason given").slice(0, 300)}` });
        return null;
      }
      let summary = `${partner.label} answered.`;
      try {
        if (describe) summary = describe(result);
      } catch {
        // The answer had an unexpected shape: say only that it answered.
      }
      this.io.emit({ ...base, status: "ok", summary });
      if (!this.links.some((l) => l.url === partner.page)) this.links.push({ label: partner.label, url: partner.page });
      return result;
    } catch (error) {
      this.io.emit({ ...base, status: "error", summary: `${partner.label} did not answer: ${String(error?.message || error).slice(0, 300)}` });
      return null;
    }
  }

  finish(lines) {
    const event = { kind: "summary", lines, links: this.links.slice() };
    this.io.emit(event);
    return event;
  }
}
