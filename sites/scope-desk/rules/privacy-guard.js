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

// A payment address such as name@okbank: an "email" with no dot, on a known UPI handle.
const UPI_ID = /[A-Z0-9._-]{2,}@(?:ok[a-z]+|upi|ybl|ibl|axl|paytm|apl)\b/gi;
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g;
// India's GSTIN holds a PAN, so it is looked for first. US social security numbers keep
// their dashes: nine bare digits could be anything.
const TAX_IDS = [/\b\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]\b/g, /\b[A-Z]{5}\d{4}[A-Z]\b/g, /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g];
// Digits that may hold a card number. What follows the card, such as its expiry or CVV, can
// belong to the same run, so findCard looks inside it.
const CARD_RUN = /\b\d(?:[ -]?\d){12,}\b/g;

/** The Luhn check every payment card number passes. */
function isCard(run) {
  const digits = run.replace(/\D/g, "");
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return digits.length >= 13 && digits.length <= 19 && !/^0+$/.test(digits) && sum % 10 === 0;
}

/**
 * Find a card number in a run of digit groups: the longest stretch of whole groups that
 * passes the Luhn check. Only whole groups are tried, and only from a digit that card
 * numbers start with, so an ordinary long number is rarely taken for one.
 *
 * :param run: The run, such as "4111 1111 1111 1111 12".
 * :return: {start, end} within the run, or null.
 */
function findCard(run) {
  if (isCard(run)) return { start: run.search(/\d/), end: run.length };
  const groups = [...run.matchAll(/\d+/g)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  for (let from = 0; from < groups.length; from += 1) {
    const { start } = groups[from];
    if (!/[2-6]/.test(run[start])) continue;
    let best = null;
    let digits = 0;
    for (let to = from; to < groups.length && digits <= 19; to += 1) {
      digits += groups[to].end - groups[to].start;
      if (digits >= 13 && isCard(run.slice(start, groups[to].end))) best = { start, end: groups[to].end };
    }
    if (best) return best;
  }
  return null;
}

/** The ISO 13616 check every IBAN passes: the rearranged number is 1 modulo 97. */
function isIban(run) {
  const iban = run.replace(/ /g, "");
  if (iban.length < 15 || iban.length > 34) return false;
  let rest = 0;
  for (const ch of iban.slice(4) + iban.slice(0, 4)) {
    for (const digit of String(parseInt(ch, 36))) rest = (rest * 10 + Number(digit)) % 97;
  }
  return rest === 1;
}

/**
 * Remove contact, payment and tax details from text before it leaves the page. It can't
 * recognise a person's name or a street address, so those stay: the visitor sees the exact
 * text on the consent card.
 *
 * :param text: Any text, such as the contract from the page.
 * :return: {text, removed}: the text with each email address, phone number, payment ID,
 *   card number, IBAN and tax ID replaced by a label such as [email], and how many were
 *   replaced.
 */
export function redactContactDetails(text) {
  let removed = 0;
  const swap = (label, accept = () => true) => (run) => {
    if (!accept(run)) return run;
    removed += 1;
    return label;
  };
  const swapCards = (run) => {
    const card = findCard(run);
    if (!card) return run;
    removed += 1;
    return `${run.slice(0, card.start)}[card]${swapCards(run.slice(card.end))}`;
  };
  const out = [
    [EMAIL, swap("[email]")],
    [UPI_ID, swap("[payment id]")],
    [IBAN, swap("[bank account]", isIban)],
    ...TAX_IDS.map((pattern) => [pattern, swap("[tax id]")]),
    [CARD_RUN, swapCards],
  ]
    .reduce((value, [pattern, replace]) => value.replace(pattern, replace), String(text ?? ""))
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
 * What each partner receives. Each origin is a partner in fairscope_desk.hocon's
 * link_labels; tests/privacy-guard.test.mjs checks that they stay in step.
 */
export const PARTNER_SHARING = Object.freeze([
  Object.freeze({
    key: "rates",
    label: "Fairscope Rate Desk",
    origin: "https://fairscope-rate-benchmarker.vercel.app",
    runBy: "Fairscope (this project)",
    reads: Object.freeze(["get_rate_tiers"]),
    receives: "Only the assistant's short question. Its read, get_rate_tiers, takes no input, so nothing from the page is needed.",
  }),
  Object.freeze({
    key: "clauses",
    label: "Fairscope Clause Guard",
    origin: "https://fairscope-clause-guard.vercel.app",
    runBy: "Fairscope (this project)",
    reads: Object.freeze(["get_clause_catalog", "scan_contract"]),
    receives: "The assistant's short question. get_clause_catalog takes no input; scan_contract takes contract clauses, up to 20,000 characters, when the assistant asks it to scan them.",
  }),
  Object.freeze({
    key: "contractlens",
    label: "ContractLens",
    origin: "https://zoupeng-ai.github.io",
    runBy: "another team",
    reads: Object.freeze(["audit_clause_text"]),
    receives: "Contract text, up to 12,000 characters, for a second opinion. The scripted demo removes emails, phone numbers, card and bank numbers and tax IDs first, and the assistant is told to leave them out. Never the title, budget or brief.",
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
    ? `${size}. It holds ${removed} contact or payment detail${removed === 1 ? "" : "s"}, which ${handling}.`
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
