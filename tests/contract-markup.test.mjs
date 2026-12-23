// Scope Desk's marked-up contract: the right sentence is struck, nothing else is touched,
// and a sentence that can't be found whole is set apart instead of guessed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { scanContractClauses } from "../packages/fairscope-rules/clause-rules.js";
import { markUpContract } from "../sites/scope-desk/contract-markup.js";
import { expand, fixture } from "./fixtures/lib.mjs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const pack = JSON.parse(read("packages/fairscope-rules/rule-packs/default-web-dev.json"));
const RISKY = read("sites/scope-desk/app.js").match(/risky:[\s\S]*?contractText:\s*"([^"]+)"/)[1];

function markUp(text) {
  const clauses = scanContractClauses(text, pack);
  return { clauses, ...markUpContract(text, clauses) };
}
const struck = (m) => m.parts.filter((p) => p.findings);
const whole = (m) => m.parts.map((p) => p.text).join("");
const flat = (s) => s.replace(/\s+/g, " ").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').trim();

test("the risky example has five struck sentences, in contract order, and three additions", () => {
  const m = markUp(RISKY);
  assert.deepEqual(struck(m).map((p) => p.text), [
    "Contractor will provide unlimited revisions until Client is completely satisfied.",
    "All IP vests immediately upon creation.",
    "Invoices are payable Net 90 days.",
    "Client may terminate at any time without liability upon cancellation.",
    "Contractor shall not work for any competitor for 12 months after termination.",
  ]);
  for (const part of struck(m)) assert.equal(part.replacement, part.findings[0].redline);
  assert.equal(m.unplaced.length, 0);
  assert.deepEqual(m.additions.map((a) => a.id), ["deposit_schedule", "change_orders", "late_fees"]);
  assert.equal(whole(m), RISKY);
});

test("every contract fixture comes back unchanged, with each finding placed or set apart once", () => {
  const data = fixture("contracts.json");
  const placedRules = new Set();
  for (const c of data.cases) {
    const text = expand(c.text, data);
    const m = markUp(text);
    assert.equal(whole(m), text, c.id);
    const shown = [...struck(m).flatMap((p) => p.findings), ...m.unplaced].map((f) => f.id).sort();
    assert.deepEqual(shown, m.clauses.findings.map((f) => f.id).sort(), c.id);
    for (const part of struck(m)) assert.equal(flat(part.text), flat(part.findings[0].sentence), c.id);
    for (const f of m.unplaced) assert.match(f.sentence, /^…|…$/, `${c.id}: only a cut sentence may go unplaced`);
    for (const f of struck(m).flatMap((p) => p.findings)) placedRules.add(f.id);
  }
  // Two rules have no contract fixture, so they get their sentences here.
  for (const text of ["Work starts Monday. Client may withhold payment for any reason it deems appropriate.", "Contractor pays its own and Client's legal fees. Local law applies."]) {
    const m = markUp(text);
    assert.equal(whole(m), text);
    for (const f of struck(m).flatMap((p) => p.findings)) placedRules.add(f.id);
  }
  assert.deepEqual([...placedRules].sort(), pack.clauseRules.map((r) => r.id).sort(), "every rule is struck in place somewhere");
});

test("wording from a PDF or a word processor is found in the text as pasted", () => {
  for (const text of [
    "Terms.\r\nInvoices\u00A0are payable\u00A0Net\u00A090 days.\r\nThanks.",
    "Contractor will provide unlimited\nrevisions until the Client\u2019s team is\ncompletely satisfied. Work starts Monday.",
  ]) {
    const m = markUp(text);
    assert.equal(struck(m).length, 1, text);
    assert.equal(m.unplaced.length, 0);
    assert.equal(whole(m), text);
  }
});

test("one sentence that trips two rules is struck once and gets both replacements", () => {
  const text = "Client gets unlimited revisions and invoices are payable Net 90 days.";
  const m = markUp(text);
  assert.equal(m.clauses.findings.length, 2);
  assert.equal(struck(m).length, 1);
  for (const f of m.clauses.findings) assert.ok(struck(m)[0].replacement.includes(f.redline));
});

test("a short sentence is not struck inside a longer one", () => {
  const f = { id: "x", sentence: "Net 90 days.", redline: "Net 14 days." };
  const text = "We never use Net 90 days. Net 90 days.";
  const m = markUpContract(text, { findings: [f] });
  assert.deepEqual(m.parts.map((p) => p.text), ["We never use Net 90 days. ", "Net 90 days."]);
});

test("a sentence too long to quote whole is set apart, not half struck", () => {
  const text = `${"The parties have discussed the work in detail and agree to it, ".repeat(12)}with unlimited revisions included, ${"and each side has read the terms and accepts them, ".repeat(12)}as signed`;
  const m = markUp(text);
  assert.equal(struck(m).length, 0);
  assert.deepEqual(m.unplaced.map((f) => f.id), ["unlimited_revisions_clause"]);
  assert.equal(whole(m), text);
});

test("an empty contract has nothing to mark", () => {
  assert.deepEqual(markUp(""), { clauses: scanContractClauses("", pack), parts: [], unplaced: [], additions: [] });
});
