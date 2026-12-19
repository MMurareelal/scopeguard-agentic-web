/**
 * Privacy guard for Scope Desk's partner calls.
 *
 * Scope Desk asks four partner sites on other origins, each only after the visitor allows
 * a consent card. This module says, accurately, what each of them receives, previews it
 * from the page's own fields, removes contact details from text before it leaves the page,
 * and turns each consent decision into a log entry that holds no contact details.
 *
 * In the live assistant, a partner gets a short request that the visitor's model writes,
 * and the consent card shows its first 140 characters before anything is sent. The
 * previews here are built from the page and describe what a partner's shared read takes;
 * they are not a copy of a model's request.
 *
 * Pure ES module: works in browsers and Node.js 22+ with zero dependencies.
 */

/** The longest contract text the scripted demo sends ContractLens. */
export const MAX_SHARED_CONTRACT_CHARS = 12000;

/** The longest contract text Clause Guard's scan_contract takes (sites/clause-guard/clause-facts.js). */
export const CLAUSE_GUARD_MAX_CHARS = 20000;

/** How much of a request the consent card shows, and the log keeps. */
export const CONSENT_REQUEST_CHARS = 140;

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

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Remove contact details from text before it leaves the page.
 *
 * :param text: Any text, such as the contract from the page.
 * :return: {text, removed}: the text with each email address and phone number replaced by
 *   [email] or [phone], and how many were replaced.
 */
export function redactContactDetails(text) {
  let removed = 0;
  const out = String(text ?? "")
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
 * Remove contact details, and any of the given private values, from text.
 *
 * :param text: The text.
 * :param secrets: Private values to remove wherever they appear, in any case, such as the
 *   project title. Values shorter than 4 characters are skipped, so a short title doesn't
 *   blank out common words.
 * :return: The text, with each private value replaced by [redacted].
 */
export function redactSensitiveText(text, secrets = []) {
  let output = String(text ?? "");
  const values = secrets
    .map((s) => String(s ?? "").trim())
    .filter((s) => s.length >= 4)
    .sort((a, b) => b.length - a.length);
  for (const value of values) {
    output = output.replace(new RegExp(escapeRegExp(value), "gi"), "[redacted]");
  }
  return redactContactDetails(output).text;
}

/**
 * Tidy the client business name the visitor typed: one line, no extra spaces, at most
 * 120 characters (Counterparty Check's own limit).
 *
 * :param value: What the visitor typed.
 * :return: The name, or "" when nothing usable is left.
 */
export function cleanBusinessName(value) {
  const name = String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  return name.replace(/[^\p{L}\p{N}]/gu, "").length >= 2 ? name : "";
}

/**
 * What each partner receives. Each origin is a partner in scopeguard_desk.hocon's
 * link_labels; tests/privacy-guard.test.mjs checks that they stay in step.
 */
export const PARTNER_SHARING = Object.freeze([
  Object.freeze({
    key: "rates",
    label: "ScopeGuard Rate Desk",
    origin: "https://scopeguard-rate-benchmarker.vercel.app",
    runBy: "ScopeGuard (this project)",
    reads: Object.freeze(["get_rate_tiers"]),
    receives: "Only the assistant's short question. Its read, get_rate_tiers, takes no input, so nothing from the page is needed.",
  }),
  Object.freeze({
    key: "clauses",
    label: "ScopeGuard Clause Guard",
    origin: "https://scopeguard-clause-guard.vercel.app",
    runBy: "ScopeGuard (this project)",
    reads: Object.freeze(["get_clause_catalog", "scan_contract"]),
    receives: "The assistant's short question. get_clause_catalog takes no input; scan_contract takes contract clauses, up to 20,000 characters, when the assistant asks it to scan them.",
  }),
  Object.freeze({
    key: "contractlens",
    label: "ContractLens",
    origin: "https://zoupeng-ai.github.io",
    runBy: "another team",
    reads: Object.freeze(["audit_clause_text"]),
    receives: "Contract text, up to 12,000 characters, for a second opinion. The scripted demo removes email addresses and phone numbers first, and the assistant is told to leave them out. Never the title, budget or brief.",
  }),
  Object.freeze({
    key: "counterparty",
    label: "Counterparty Check",
    origin: "https://foxapis.com",
    runBy: "another team",
    reads: Object.freeze(["check_company", "check_chosen_company"]),
    receives: "The client business name you give, then the id and name of the company you pick from its list. The assistant is told never to send a person's name.",
  }),
]);

/**
 * The partner at an origin.
 *
 * :param origin: An origin or a URL on it.
 * :return: The PARTNER_SHARING entry, or null.
 */
export function partnerForOrigin(origin) {
  let host = String(origin ?? "");
  try {
    host = new URL(host).origin;
  } catch {
    return null;
  }
  return PARTNER_SHARING.find((p) => p.origin === host) || null;
}

function contractPreview(contract, limit, handling) {
  const cut = contract.slice(0, limit);
  const { removed } = redactContactDetails(cut);
  const size = `${cut.length.toLocaleString("en-US")} characters of this contract${
    contract.length > limit ? `, cut from ${contract.length.toLocaleString("en-US")}` : ""
  }`;
  return removed
    ? `${size}. It holds ${removed} email address${removed === 1 ? "" : "es"} or phone number${removed === 1 ? "" : "s"}, which ${handling}.`
    : `${size}.`;
}

/**
 * Preview, from the page's fields, what each partner's shared read would take.
 *
 * :param state: {contractText, clientName} from the page.
 * :return: One entry per partner: {key, label, runBy, receives, preview}, where preview is
 *   one plain sentence about this page's data.
 */
export function describePartnerSharing({ contractText = "", clientName = "" } = {}) {
  const contract = String(contractText ?? "").trim();
  const name = cleanBusinessName(clientName);
  const previews = {
    rates: "Nothing from this page.",
    clauses: contract
      ? `Only if asked to scan: ${contractPreview(contract, CLAUSE_GUARD_MAX_CHARS, "the assistant is told to leave out")}`
      : "Nothing from this page.",
    contractlens: contract
      ? contractPreview(contract, MAX_SHARED_CONTRACT_CHARS, "the scripted demo removes and the assistant is told to leave out")
      : "There is no contract on the page, so nothing.",
    counterparty: name ? `The business name "${name}".` : "No business name is filled in, so nothing.",
  };
  return PARTNER_SHARING.map((p) => ({
    key: p.key,
    label: p.label,
    runBy: p.runBy,
    receives: p.receives,
    preview: previews[p.key],
  }));
}

/**
 * Turn a consent decision into a log entry.
 *
 * :param info: {peerOrigin, peerLabel, decision, requestText, source}. decision is the
 *   runtime's answer ("allow", "always" or "decline"), or "picked" when the visitor's own
 *   pick from a partner's list was the consent. source is "assistant" or "demo".
 * :param secrets: Private values to remove from the request, such as the project title.
 * :param now: The time, for tests.
 * :return: {partner, origin, decision, request, source, timestamp}, where decision is
 *   "allowed", "always allowed", "picked" or "declined", and request is the first 140
 *   characters of what the card showed, without contact details or the private values.
 */
export function consentLogEntry(info = {}, secrets = [], now = new Date()) {
  const answers = { allow: "allowed", always: "always allowed", picked: "picked", decline: "declined" };
  const decision = answers[String(info.decision ?? "")] || "declined";
  let origin = "";
  try {
    origin = new URL(String(info.peerOrigin ?? "")).origin;
  } catch {
    origin = String(info.peerOrigin ?? "").slice(0, 200);
  }
  const known = partnerForOrigin(origin);
  return {
    partner: String(info.peerLabel || known?.label || origin || "partner").slice(0, 120),
    origin,
    decision,
    request: redactSensitiveText(String(info.requestText ?? "").slice(0, CONSENT_REQUEST_CHARS), secrets),
    source: info.source === "demo" ? "demo" : "assistant",
    timestamp: now.toISOString(),
  };
}

/**
 * Check that none of the given private values appears in something about to be sent.
 *
 * :param payload: What will be sent, as text or any JSON value.
 * :param forbiddenValues: Private values, such as the project title. Values shorter than 4
 *   characters are skipped.
 * :return: true.
 * :raises Error: When one of the values appears, in any case.
 */
export function assertNoCanaryLeak(payload, forbiddenValues = []) {
  const serialized = (typeof payload === "string" ? payload : JSON.stringify(payload ?? {})).toLowerCase();
  for (const raw of forbiddenValues) {
    const val = String(raw ?? "").trim().toLowerCase();
    if (val.length >= 4 && serialized.includes(val)) {
      throw new Error(`Privacy guard blocked an outbound leak matching "${raw}".`);
    }
  }
  return true;
}
