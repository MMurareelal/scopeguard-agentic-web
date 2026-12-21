// Shared helpers for the data-driven fixture tests (tests/fixtures.test.mjs) and the
// fixture tools. Not a test file itself: npm test runs tests/*.test.mjs only.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURES = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(FIXTURES, "..", "..");

export const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
export const pack = readJson("packages/fairscope-rules/rule-packs/default-web-dev.json");
export const schema = readJson("packages/fairscope-rules/result-v1.schema.json");

/** Read one fixture file from this folder. */
export function fixture(name) {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES, name), "utf8"));
}

/**
 * Expand the shorthand fixtures use for long or shared text, so a 20,000-character contract
 * doesn't sit in the JSON: {"$repeat": [text, times]}, {"$join": [part, part, ...]},
 * {"$repeatList": [item, times]} (a list of copies) and {"$ref": name}, the fixture file's top-level value of that name. Each part is a string or
 * another shorthand. Anything else is returned as it is.
 *
 * :param value: A fixture value.
 * :param file: The whole fixture file, for $ref.
 */
export function expand(value, file = {}) {
  const again = (v) => expand(v, file);
  if (Array.isArray(value)) return value.map(again);
  if (value && typeof value === "object") {
    if ("$repeat" in value) {
      const [text, times] = value.$repeat;
      return String(again(text)).repeat(times);
    }
    if ("$join" in value) return value.$join.map(again).join("");
    if ("$repeatList" in value) {
      const [item, times] = value.$repeatList;
      return Array.from({ length: times }, () => again(item));
    }
    if ("$ref" in value) {
      if (!(value.$ref in file)) throw new Error(`No top-level "${value.$ref}" to refer to`);
      return again(file[value.$ref]);
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, again(v)]));
  }
  return value;
}

/**
 * The hours, fee and risk the README's method gives for a list of modules and signals,
 * worked out from the rule pack alone, without the engine's keyword matching:
 * - base hours: the sum of each module's hours (an answered question's option hours);
 * - risk score: the sum of the signal weights, at most 100;
 * - buffer: 1.25 from a score of 40, 1.15 from 20, else 1.0;
 * - hours: base × buffer, rounded; likely hours: the midpoint, rounded;
 * - fee: hours × the tier's mid rate, rounded.
 *
 * :param spec: {modules, signals, level, answers}.
 * :return: {riskScore, riskLevel, bufferMultiplier, hours, feeUsd}.
 */
export function expectedNumbers({ modules = [], signals = [], level = "mid", answers = [] }) {
  const byId = new Map(pack.featureModules.map((m) => [m.id, m]));
  const answerFor = new Map();
  for (const a of answers || []) if (!answerFor.has(a.code)) answerFor.set(a.code, a.choice);
  let min = 0;
  let max = 0;
  for (const id of modules) {
    if (id === "general_mvp") {
      min += 20;
      max += 45;
      continue;
    }
    const mod = byId.get(id);
    if (!mod) throw new Error(`Unknown module ${id}`);
    const code = `ASK_${id.toUpperCase()}`;
    const option = mod.clarify?.options?.find((o) => o.id === answerFor.get(code));
    min += option ? option.hoursMin : mod.hoursMin;
    max += option ? option.hoursMax : mod.hoursMax;
  }
  const weights = new Map(pack.scopeRiskSignals.map((s) => [s.id, s.weight]));
  weights.set("unscoped_brief", pack.briefCompleteness.unscopedWeight);
  const riskScore = Math.min(100, signals.reduce((acc, id) => {
    if (!weights.has(id)) throw new Error(`Unknown signal ${id}`);
    return acc + weights.get(id);
  }, 0));
  const bufferMultiplier = riskScore >= 40 ? 1.25 : riskScore >= 20 ? 1.15 : 1.0;
  const hMin = Math.round(min * bufferMultiplier);
  const hMax = Math.round(max * bufferMultiplier);
  const likely = Math.round((hMin + hMax) / 2);
  const band = pack.hourlyRatesUsd[["junior", "mid", "senior"].includes(level) ? level : "mid"];
  const mid = (band.min + band.max) / 2;
  return {
    riskScore,
    riskLevel: riskScore >= 50 ? "HIGH" : riskScore >= 25 ? "MEDIUM" : "LOW",
    bufferMultiplier,
    hours: { min: hMin, max: hMax, likely },
    feeUsd: { min: Math.round(hMin * mid), max: Math.round(hMax * mid), likely: Math.round(likely * mid) }
  };
}

/** The clause risk score the README's method gives: rule points plus 9 per missing protection, at most 100. */
export function expectedClauseScore(findingIds, missingIds) {
  const points = new Map(pack.clauseRules.map((r) => [r.id, r.points]));
  const per = Number.isFinite(pack.missingProtectionPoints) ? pack.missingProtectionPoints : 4;
  const score = Math.min(100, findingIds.reduce((acc, id) => {
    if (!points.has(id)) throw new Error(`Unknown clause rule ${id}`);
    return acc + points.get(id);
  }, 0) + missingIds.length * per);
  return { score, level: score >= 50 ? "HIGH" : score >= 25 ? "MEDIUM" : "LOW" };
}

// --- A small JSON Schema checker for result-v1.schema.json ------------------------------
// The same subset tests/typed-results.test.mjs checks: $ref, allOf, anyOf, const, enum,
// type, pattern, minimum, maximum, required, properties and items.

function resolve(ref) {
  return ref.replace(/^#\//, "").split("/").reduce((node, key) => node[key], schema);
}

function typeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  return typeof value;
}

/** Errors for value against a schema node, as "path: problem" strings. Empty when it matches. */
export function schemaErrors(value, node = schema, at = "$") {
  if (node.$ref) return schemaErrors(value, resolve(node.$ref), at);
  const errors = [];
  if (node.allOf) for (const sub of node.allOf) errors.push(...schemaErrors(value, sub, at));
  if (node.anyOf && !node.anyOf.some((sub) => schemaErrors(value, sub, at).length === 0)) {
    errors.push(`${at}: matches none of anyOf`);
  }
  if ("const" in node && value !== node.const) errors.push(`${at}: is not ${JSON.stringify(node.const)}`);
  if (node.enum && !node.enum.includes(value)) errors.push(`${at}: ${JSON.stringify(value)} is not in ${node.enum.join(", ")}`);
  if (node.type) {
    const types = [].concat(node.type);
    const actual = typeOf(value);
    if (!types.includes(actual) && !(actual === "integer" && types.includes("number"))) {
      errors.push(`${at}: is ${actual}, not ${types.join(" or ")}`);
      return errors;
    }
  }
  if (typeof value === "string" && node.pattern && !new RegExp(node.pattern).test(value)) {
    errors.push(`${at}: ${JSON.stringify(value)} does not match ${node.pattern}`);
  }
  if (typeof value === "number") {
    if (node.minimum !== undefined && value < node.minimum) errors.push(`${at}: is below ${node.minimum}`);
    if (node.maximum !== undefined && value > node.maximum) errors.push(`${at}: is above ${node.maximum}`);
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const key of node.required || []) if (!(key in value)) errors.push(`${at}: lacks ${key}`);
    for (const [key, sub] of Object.entries(node.properties || {})) {
      if (key in value) errors.push(...schemaErrors(value[key], sub, `${at}.${key}`));
    }
  }
  if (Array.isArray(value) && node.items) value.forEach((item, i) => errors.push(...schemaErrors(item, node.items, `${at}[${i}]`)));
  return errors;
}

/** Sorted copy, for comparing lists as sets. */
export const sorted = (list) => [...(list || [])].sort();
