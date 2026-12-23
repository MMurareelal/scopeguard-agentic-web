/**
 * The Rate Desk's published benchmarks, read from the rule pack and the estimate engine.
 * Used by the page (index.html), its own assistant (site-actions.js) and other sites'
 * assistants (bridge/bridge-actions.js), so all three give the same numbers.
 * Changes nothing and holds no visitor data.
 */
import { BUFFER_RULES, MILESTONE_SPLIT } from "./rules/scope-rules.js";

export const RULE_PACK_URL = new URL("./rules/default-web-dev.json", import.meta.url).href;
export const PAGE_URL = new URL("./", import.meta.url).href;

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
 * Say, for each kind of number, when it was set, how, and from which sources. A section
 * with no sources is an estimate, and says so.
 *
 * :param pack: The rule pack object.
 * :return: {updated, rates, moduleHours, exchangeRate}, each {asOf, basis, sources, estimate}.
 */
export function provenanceSummary(pack) {
  const section = (key) => {
    const p = pack.provenance?.[key] || {};
    const sources = Array.isArray(p.sources) ? p.sources : [];
    return {
      asOf: p.asOf || null,
      basis: p.basis || "Not recorded.",
      sources,
      estimate: sources.length === 0,
    };
  };
  return {
    updated: pack.provenance?.updated || null,
    rates: section("hourlyRatesUsd"),
    moduleHours: section("featureModules"),
    exchangeRate: section("currency"),
  };
}

/**
 * Build the rate-tier answer from a rule pack. Pure, so tests can call it.
 *
 * :param pack: The rule pack object.
 * :return: Hourly tiers in USD and INR, module baseline hours, effort buffers, the
 *   milestone split and where the numbers come from.
 */
export function rateTiers(pack) {
  const usdToInr = pack.currency?.usdToInr ?? null;
  const tiers = {};
  for (const [level, band] of Object.entries(pack.hourlyRatesUsd || {})) {
    tiers[level] = {
      usdMin: band.min,
      usdMax: band.max,
      usdMid: (band.min + band.max) / 2,
      inrMin: usdToInr ? Math.round(band.min * usdToInr) : null,
      inrMax: usdToInr ? Math.round(band.max * usdToInr) : null,
    };
  }
  return {
    rulePackId: pack.id,
    rulePackVersion: pack.schemaVersion,
    rulePackName: pack.name,
    hourlyRateTiers: tiers,
    usdToInr,
    feeMethod: "Fees price both ends of the hours range at the tier's mid rate; the likely fee uses the midpoint of the hours range.",
    moduleBaselineHours: (pack.featureModules || []).map((m) => ({
      id: m.id,
      label: m.label,
      hoursMin: m.hoursMin,
      hoursMax: m.hoursMax,
    })),
    effortBuffers: BUFFER_RULES.map((rule) => ({ ...rule })),
    milestoneSplit: MILESTONE_SPLIT.map((m) => ({ ...m })),
    usdToInrAsOf: pack.provenance?.currency?.asOf || null,
    provenance: provenanceSummary(pack),
    source: {
      page: PAGE_URL,
      rulePack: RULE_PACK_URL,
      note: "Fairscope's own 2026 benchmark pack for solo web and full-stack freelancers. Not a live market quote.",
    },
  };
}

/**
 * The read action both the page and the bridge register. The bridge adds its own
 * availability and callerOrigins.
 *
 * :param loadPack: How to read the rule pack. Default: fetch the one this site serves.
 * :return: The action definition.
 */
export function rateTiersAction({ loadPack = loadRulePack } = {}) {
  return {
    name: "get_rate_tiers",
    description:
      "Reads Fairscope's 2026 freelance web/full-stack benchmarks: junior, mid and senior hourly rate tiers in USD and INR, baseline hours per feature module, effort buffers by scope risk, the 40/30/30 milestone split, and for each kind of number when it was set, how, and its sources (none means an estimate). Changes nothing. Call it before answering about rates, hours, buffers or milestones.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: async () => rateTiers(await loadPack()),
  };
}
