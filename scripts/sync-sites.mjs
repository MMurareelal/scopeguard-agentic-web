#!/usr/bin/env node
/**
 * Copy the shared rules and design files into every site that serves them.
 *
 * Each site deploys on its own, so it carries its own copy. Edit the files under packages/,
 * then run this. tests/regressions.test.mjs fails when a copy is out of date.
 *
 * node scripts/sync-sites.mjs          copy
 * node scripts/sync-sites.mjs --check  list the stale copies and exit 1
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RULES = "packages/fairscope-rules";
const DESIGN = "packages/fairscope-design";
const PACK = "rule-packs/default-web-dev.json";

/** The files from packages/fairscope-rules each site serves under rules/. */
export const SITE_RULES = {
  "scope-desk": ["scope-rules.js", "clause-rules.js", "text-match.js", "counter-proposal.js", "change-request.js", "negotiation.js", "sow-integrity.js", "result-codes.js", "fingerprint.js", "referee.js", "privacy-guard.js", "result-v1.schema.json", PACK],
  "rate-benchmarker": ["scope-rules.js", "text-match.js", PACK],
  "clause-guard": ["clause-rules.js", "text-match.js", "result-codes.js", PACK],
};

/** Every [source, copy] pair, relative to the repository root. */
export function copies() {
  return Object.entries(SITE_RULES).flatMap(([site, files]) => [
    ...files.map((file) => [`${RULES}/${file}`, `sites/${site}/rules/${path.basename(file)}`]),
    ...["fairscope.css", "assistant.css"].map((file) => [`${DESIGN}/${file}`, `sites/${site}/${file}`]),
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  let stale = 0;
  for (const [source, copy] of copies()) {
    const from = path.join(root, source);
    const to = path.join(root, copy);
    if (fs.existsSync(to) && fs.readFileSync(from).equals(fs.readFileSync(to))) continue;
    stale += 1;
    console.log(`${check ? "stale" : "copied"}: ${copy}`);
    if (!check) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
  }
  if (check && stale) process.exit(1);
}
