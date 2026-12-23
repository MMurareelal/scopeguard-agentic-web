/**
 * Fairscope's shared reads as MCP tools. They are the same action definitions the three
 * sites share with other agent sites, so an MCP client and a partner site get the same
 * answer and the same fingerprint for the same inputs.
 *
 * Only reads are offered. Editing the page and locking a SOW stay on Scope Desk, where the
 * visitor confirms them.
 */
import { serviceActions } from "../../sites/scope-desk/scope-service.js";
import { rateTiersAction } from "../../sites/rate-benchmarker/rate-facts.js";
import { clauseActions } from "../../sites/clause-guard/clause-facts.js";
import { argumentProblem } from "./check-arguments.js";

const SITES = new URL("../../sites/", import.meta.url).href;

/** Where each site is published, to name in results in place of a path on this machine. */
const PUBLIC_URLS = {
  "scope-desk/": "https://fairscope-scope-desk.vercel.app/",
  "rate-benchmarker/": "https://fairscope-rate-benchmarker.vercel.app/",
  "clause-guard/": "https://fairscope-clause-guard.vercel.app/",
};

const TITLES = {
  estimate_scope: "Estimate a project brief",
  scan_contract: "Scan a contract for risky clauses",
  draft_counter_proposal: "Draft a counter-proposal",
  evaluate_offer: "Referee one offer",
  compare_offers: "Compare two offers",
  next_offer: "Choose one side's next offer",
  diff_scope: "Check a new request against what was agreed",
  verify_sow: "Verify a sealed Statement of Work",
  replay_result: "Replay a result",
  get_rate_tiers: "Read rate tiers and hours",
  get_clause_catalog: "Read the risky-clause catalog",
};

/** Words in the shared definitions that are about a web page, which an MCP client doesn't have. */
const PAGE_WORDS = [
  " (not this page's fields)",
  " (not this page's field)",
  " On Fairscope Scope Desk's own page, leave out brief to draft from the page's fields and show it there. From another site, give the brief.",
  " Leave out on Scope Desk's page to use its fields.",
];

/** Arguments the shared definition leaves optional only because the page can fill them in. */
const REQUIRED_WITHOUT_PAGE = { draft_counter_proposal: ["brief"], verify_sow: ["sowText"] };

function withoutPageWords(text) {
  return PAGE_WORDS.reduce((out, words) => out.replace(words, ""), text);
}

/** The action's input schema for a caller with no page. Leaves the shared one unchanged. */
function inputSchemaFor(action) {
  const { required = REQUIRED_WITHOUT_PAGE[action.name], ...schema } = action.inputSchema;
  const properties = Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [
    key,
    value.description ? { ...value, description: withoutPageWords(value.description) } : value,
  ]));
  return { ...schema, properties, ...(required ? { required } : {}) };
}

function publicUrl(value) {
  if (typeof value !== "string") return value;
  for (const [folder, url] of Object.entries(PUBLIC_URLS)) {
    if (value.startsWith(SITES + folder)) return url + value.slice((SITES + folder).length);
  }
  return value;
}

/**
 * Name the published site in a result's "source" and "resultSchema", which otherwise hold
 * this machine's file path. Neither field is part of the fingerprint.
 */
function withPublicUrls(result) {
  const out = { ...result };
  for (const field of ["source", "resultSchema"]) {
    const value = out[field];
    if (value && typeof value === "object") {
      out[field] = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, publicUrl(v)]));
    } else if (value !== undefined) {
      out[field] = publicUrl(value);
    }
  }
  // replay_result carries the fresh result inside its own.
  if (out.result && typeof out.result === "object") out.result = withPublicUrls(out.result);
  return out;
}

/**
 * Build the tools.
 *
 * :param loadPack: A function that gives a promise of the rule pack object.
 * :return: Each tool as {name, title, description, inputSchema, call}. call(args) gives a
 *   promise of the result, or of {ok: false, reason} when the arguments don't fit.
 * :raises Error: When a shared action is not a read.
 */
export function fairscopeTools({ loadPack }) {
  const actions = [
    ...serviceActions({ loadPack }),
    rateTiersAction({ loadPack }),
    // Scope Desk's scan_contract gives the same findings, plus a fingerprint.
    ...clauseActions({ loadPack }).filter((action) => action.name !== "scan_contract"),
  ];
  return actions.map((action) => {
    if (action.effect !== "read") throw new Error(`${action.name} is not a read, so it can't be an MCP tool.`);
    const inputSchema = inputSchemaFor(action);
    return {
      name: action.name,
      title: TITLES[action.name] || action.name,
      description: withoutPageWords(action.description),
      inputSchema,
      async call(args = {}) {
        const reason = argumentProblem(inputSchema, args);
        return reason ? { ok: false, reason } : withPublicUrls(await action.execute(args));
      },
    };
  });
}
