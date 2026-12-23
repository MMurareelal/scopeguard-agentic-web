/**
 * fairscope-rules: everything the package offers, in one import. Each file also works on its
 * own, which is how the Fairscope sites serve them.
 *
 * Every function takes the rule pack as an argument, so a fork can price another trade:
 *   import rulePack from "fairscope-rules/rule-pack.json" with { type: "json" };
 */
export { analyzeScope, combineRisk, MILESTONE_SPLIT, BUFFER_RULES } from "./scope-rules.js";
export { scanContractClauses } from "./clause-rules.js";
export { buildCounterProposal } from "./counter-proposal.js";
export { compareOffers, evaluateOffer } from "./referee.js";
export { nextOffer, runNegotiation } from "./negotiation.js";
export { checkChangeRequest, readSow } from "./change-request.js";
export { sealSow, verifySow } from "./sow-integrity.js";
export { clauseFindings, scopeFindings, verdictFor } from "./result-codes.js";
export { compareFingerprints, ENGINE_VERSION, fingerprintResult } from "./fingerprint.js";
export { redactContactDetails } from "./privacy-guard.js";
