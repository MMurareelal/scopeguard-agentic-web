// Fill in the numbers a fixture's expect block leaves out, from what the block already
// lists, by the README's method (lib.mjs):
// - briefs.json: hours, fees, risk score, level and buffer from the modules and signals;
// - contracts.json: the clause risk score and level from the findings and missing protections.
// It never runs the engine's matching, so the numbers follow from what a person said the
// text holds. Existing numbers are kept unless --force is given.
//
//   node tests/fixtures/tools/fill-expected.mjs            # report what would change
//   node tests/fixtures/tools/fill-expected.mjs --write    # write the files
import fs from "node:fs";
import path from "node:path";
import { FIXTURES, expectedClauseScore, expectedNumbers } from "../lib.mjs";

const write = process.argv.includes("--write");
const force = process.argv.includes("--force");

function setAll(c, values) {
  let changed = 0;
  for (const [key, value] of Object.entries(values)) {
    if ((force || c.expect[key] === undefined) && JSON.stringify(c.expect[key]) !== JSON.stringify(value)) {
      c.expect[key] = value;
      changed += 1;
      console.log(`${c.id}: ${key} = ${JSON.stringify(value)}`);
    }
  }
  return changed;
}

const FILES = {
  "briefs.json": (data, c) => {
    const e = c.expect;
    if (e.priced === false || !Array.isArray(e.modules) || e.modules.length === 0) return 0;
    const level = c.options?.level ?? data.defaults?.level ?? "mid";
    const n = expectedNumbers({ modules: e.modules, signals: e.signals || [], level, answers: c.options?.answers });
    return setAll(c, { riskScore: n.riskScore, riskLevel: n.riskLevel, bufferMultiplier: n.bufferMultiplier, hours: n.hours, feeUsd: n.feeUsd });
  },
  "contracts.json": (data, c) => {
    if (c.expect.level === "NONE") return 0;
    const { score, level } = expectedClauseScore(c.expect.findings, c.expect.missing);
    return setAll(c, { score, level });
  },
};

for (const [name, fill] of Object.entries(FILES)) {
  const file = path.join(FIXTURES, name);
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const changed = data.cases.reduce((acc, c) => acc + fill(data, c), 0);
  if (write && changed) {
    // One case per line keeps the files easy to read and to diff.
    const { cases, ...head } = data;
    const top = JSON.stringify(head, null, 2).replace(/\n}$/, "");
    fs.writeFileSync(file, `${top},\n  "cases": [\n${cases.map((c) => `    ${JSON.stringify(c)}`).join(",\n")}\n  ]\n}\n`);
    console.log(`${name}: wrote ${changed} values.`);
  } else {
    console.log(`${name}: ${changed} values ${write ? "unchanged" : "would change"}.`);
  }
}
