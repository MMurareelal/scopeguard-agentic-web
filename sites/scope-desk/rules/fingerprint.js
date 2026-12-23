/**
 * Reproducible answers: fingerprint a result with the engine version, the rule pack and the
 * inputs it came from, so anyone can run the same inputs again and check they get the same
 * result.
 *
 * What it proves: that these inputs, under this engine version and this exact rule pack,
 * give exactly this result. Anyone can recompute it. What it does not prove: who produced
 * it. A site with no backend can't keep a signing key secret, so this is a content hash
 * anyone can check, not a signature.
 *
 * Pure ES module using Web Crypto (browsers and Node.js 22+), zero dependencies.
 */
import { sha256Hex } from "./sow-integrity.js";
import { RESULT_SCHEMA_VERSION } from "./result-codes.js";

/**
 * The engine's version. Raise it whenever a change to the engine code can change a result
 * for the same inputs and rule pack, so old fingerprints report engine_differs, not
 * result_differs.
 */
export const ENGINE_VERSION = "1.4.0";

/**
 * Result fields left out of the hash: the fingerprint itself, the inputs (which the input
 * hash covers), and the fields that name where the result was served from, which differ
 * between a local copy and the live site. sowCheck is diff_scope's receipt check, which
 * verify_sow answers on its own: replaying the inputs runs the comparison only.
 */
export const UNHASHED_FIELDS = Object.freeze(["fingerprint", "replayInputs", "source", "resultSchema", "sowCheck"]);

/**
 * JSON with object keys sorted at every level, so equal values always give the same text.
 * Fields whose value is undefined are left out, as JSON.stringify does.
 *
 * :param value: Any JSON value.
 * :return: The canonical JSON text.
 */
export function canonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * The result without the fields that UNHASHED_FIELDS names.
 *
 * :param result: A result object.
 * :return: A shallow copy without those fields.
 */
function hashedPart(result) {
  const copy = { ...result };
  for (const field of UNHASHED_FIELDS) {
    delete copy[field];
  }
  return copy;
}

/**
 * SHA-256 of a result's content, leaving out UNHASHED_FIELDS.
 *
 * :param result: A result object, as an action returned it.
 * :return: A promise of 64 hex characters.
 */
export function hashResult(result) {
  return sha256Hex(canonicalJson(hashedPart(result)));
}

/**
 * Fingerprint a result.
 *
 * :param action: The action name, such as "estimate_scope".
 * :param inputs: The inputs the engine actually used, after defaults and trimming.
 * :param rulePack: The rule pack object.
 * :param result: The action's result.
 * :return: A promise of {engineVersion, schemaVersion, rulePackId, rulePackSha256,
 *   inputSha256, resultSha256}.
 */
export async function fingerprintResult({ action, inputs, rulePack, result }) {
  const [rulePackSha256, inputSha256, resultSha256] = await Promise.all([
    sha256Hex(canonicalJson(rulePack)),
    sha256Hex(canonicalJson({ action, inputs })),
    hashResult(result)
  ]);
  return {
    engineVersion: ENGINE_VERSION,
    schemaVersion: RESULT_SCHEMA_VERSION,
    rulePackId: rulePack.id,
    rulePackSha256,
    inputSha256,
    resultSha256
  };
}

/**
 * Compare a fingerprint someone kept with one just computed from the same inputs.
 *
 * :param expected: The kept fingerprint. Only the fields it gives are compared.
 * :param actual: The fresh fingerprint.
 * :return: "reproduced", "engine_differs", "rule_pack_differs", "inputs_differ" or
 *   "result_differs". The first difference found, in that order, wins: a result can only
 *   be expected to match under the same engine, rule pack and inputs.
 */
export function compareFingerprints(expected, actual) {
  if (expected.engineVersion && expected.engineVersion !== actual.engineVersion) {
    return "engine_differs";
  }
  if (expected.rulePackSha256 && expected.rulePackSha256.toLowerCase() !== actual.rulePackSha256) {
    return "rule_pack_differs";
  }
  if (expected.inputSha256 && expected.inputSha256.toLowerCase() !== actual.inputSha256) {
    return "inputs_differ";
  }
  return String(expected.resultSha256 || "").toLowerCase() === actual.resultSha256 ? "reproduced" : "result_differs";
}
