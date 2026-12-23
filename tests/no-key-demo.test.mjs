/**
 * The no-key demo on Scope Desk (sites/scope-desk/demo-script.js and demo-replay.js).
 *
 * The demo runs no AI model: its steps and words are fixed, and its tool results are real.
 * These tests play the whole script with the real engine for the page's audit and Rate
 * Desk's real rate tiers, and stand-ins in ContractLens's and Counterparty Check's own
 * answer shapes, so they need no key and no network. They check that each partner call
 * waits for the visitor's Allow, sends exactly what the card shows and only what is needed,
 * that the demo only reads, and that it never claims a model ran.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { analyzeScope, combineRisk } from "../packages/fairscope-rules/scope-rules.js";
import { scanContractClauses } from "../packages/fairscope-rules/clause-rules.js";
import { rateTiers } from "../sites/rate-benchmarker/rate-facts.js";
import {
  DEMO_ACTIONS,
  DEMO_LABEL,
  DEMO_PARTNERS,
  DemoScript,
  MAX_CONTRACT_CHARS,
  cleanBusinessName,
  describeRecords,
  redactContactDetails,
} from "../sites/scope-desk/demo-script.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const pack = JSON.parse(read("packages/fairscope-rules/rule-packs/default-web-dev.json"));
const deskHocon = JSON.parse(read("sites/scope-desk/fairscope_desk.hocon"));
const deskManifest = JSON.parse(read("sites/scope-desk/agent-manifest.json"));
const html = read("sites/scope-desk/index.html");

// Scope Desk's "Load Risky Brief" preset.
const RISKY_BRIEF =
  "Need a simple app just like the big online stores with ecommerce cart, auth login, Stripe payments, admin dashboard, AI chatbot, and more. Must be done ASAP this week with unlimited revisions and pay at the end after launch.";
const RISKY_CONTRACT =
  "Contractor will provide unlimited revisions until Client is completely satisfied. All IP vests immediately upon creation. Invoices are payable Net 90 days. Client may terminate at any time without liability upon cancellation. Contractor shall not work for any competitor for 12 months after termination.";

/** The page's fields and audit, as app.js builds them, from the real engine. */
function pageFor({ brief = RISKY_BRIEF, contract = RISKY_CONTRACT, budgetUsd = 800, level = "mid" } = {}) {
  const state = { title: "Quick E-Commerce Store & AI Chat", brief, level, budgetUsd, usdToInr: null, contractText: contract };
  const scope = analyzeScope(brief, { level, budgetUsd }, pack);
  const clauses = scanContractClauses(contract, pack);
  const { score, level: combinedLevel } = combineRisk(scope.riskScore, clauses.clauseRiskScore, Boolean(contract.trim()));
  return { state, audit: { title: state.title, brief, contractText: contract, scope, clauses, combinedRisk: score, combinedLevel } };
}

// ContractLens's audit_clause_text answer shape (its js/analyzer.mjs analyzeContract).
const CONTRACTLENS_REPLY = {
  score: 52,
  grade: "high",
  counts: { high: 3, medium: 1, info: 0, total: 4 },
  findings: [
    { id: "net60_net90_payment_delay", severity: "high", titleEn: "Extended Payment Delay (Net-60 / Net-90 / Net-120)", matchedLine: 1 },
    { id: "termination_without_notice_or_kill_fee", severity: "high", titleEn: "Immediate Termination for Convenience Without Notice or Kill Fee", matchedLine: 1 },
    { id: "broad_non_compete", severity: "high", titleEn: "Broad Non-Compete Restriction on Independent Contractor", matchedLine: 1 },
    { id: "unlimited_revisions_scope_creep", severity: "medium", titleEn: "Unlimited Revisions", matchedLine: 1 },
  ],
};

// Counterparty Check's answer shapes (its js/records.js choicesAnswer and checkChosen).
const CHOICES_REPLY = {
  ok: true,
  status: "needs_disambiguation",
  needs_disambiguation: true,
  question: "Which Intel do you mean?",
  choices: [
    { id: "cik:50863", cik: "50863", name: "INTEL CORP", link: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=50863", descriptor: "Company that files with the SEC, CA, SEC ID 50863" },
    { id: "name:Intel", name: "Intel", title: "None of these: a business with no SEC filing", nameOnly: true },
  ],
  verdict: null,
};
const RECORDS_REPLY = {
  ok: true,
  asked: "INTEL CORP",
  chosen: { id: "cik:50863", cik: "50863", name: "INTEL CORP" },
  saved: true,
  label: "saved example, captured 2026-12-01, used none of your searches",
  findings: [
    { source: "identity", label: "SEC company ID", status: "found", records: [{ name: "INTEL CORP", link: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=50863" }] },
    { source: "raises", label: "Private fundraising notices (Form D)", status: "none_under_name", records: [] },
    { source: "layoffs", label: "State layoff notices (WARN)", status: "found", records: [{ name: "Intel Corporation", date: "2026-04-22", link: "https://example-state.gov/warn/123" }] },
  ],
  verdict: null,
};

/**
 * A stand-in for demo-replay.js: records every step and call, answers consent cards and
 * the company pick as told, and runs the page's reads and Rate Desk's tiers for real.
 */
function makeIo({ consent = () => true, pick = (q) => q.choices[0], page = pageFor(), partners = {} } = {}) {
  const log = [];
  const io = {
    log,
    emit: (event) => log.push({ step: "emit", event }),
    callLocal: async (name, args) => {
      log.push({ step: "local", name, args });
      if (name === "get_workspace_state") return { ...page.state, lastAudit: null };
      if (name === "run_scope_audit") return page.audit;
      throw new Error(`unexpected local action ${name}`);
    },
    callPartner: async (partner, name, args) => {
      log.push({ step: "partner", partner: partner.key, name, args });
      const custom = partners[`${partner.key}.${name}`];
      if (custom) return custom(args);
      if (name === "get_rate_tiers") return rateTiers(pack);
      if (name === "audit_clause_text") return CONTRACTLENS_REPLY;
      if (name === "check_company") return CHOICES_REPLY;
      if (name === "check_chosen_company") return RECORDS_REPLY;
      throw new Error(`unexpected partner action ${name}`);
    },
    consent: async (card) => {
      const answer = consent(card);
      log.push({ step: "consent", card, answer });
      return answer;
    },
    pick: async (question) => {
      const choice = pick(question);
      log.push({ step: "pick", question, choice });
      return choice;
    },
  };
  return io;
}

const steps = (io, kind) => io.log.filter((e) => e.step === kind);
const emitted = (io, kind) => io.log.filter((e) => e.step === "emit" && e.event.kind === kind).map((e) => e.event);

test("the demo plays end to end with no model: page reads, then three partners after their cards", async () => {
  const io = makeIo();
  const summary = await new DemoScript(io).run({ clientName: "Intel" });
  assert.deepEqual(steps(io, "local").map((s) => s.name), ["get_workspace_state", "run_scope_audit"]);
  assert.deepEqual(
    steps(io, "partner").map((s) => `${s.partner}.${s.name}`),
    ["rates.get_rate_tiers", "contractlens.audit_clause_text", "counterparty.check_company", "counterparty.check_chosen_company"],
  );
  assert.equal(steps(io, "consent").length, 3, "one card each for Rate Desk, ContractLens and Counterparty Check");
  assert.equal(summary.kind, "summary");
  const text = summary.lines.join("\n");
  // The page's real numbers, pinned in tests/brief-fit.test.mjs.
  assert.match(text, /\$7,475–\$16,770 \(likely \$12,155\)/);
  assert.match(text, /The client's \$800 is 89% below the lowest fair fee \(\$7,475\)/);
  assert.match(text, /Rate Desk publishes \$\d+–\$\d+\/hr for the mid tier .*the same band this page priced with/);
  assert.match(text, /ContractLens scores the contract 52\/100 \(high\) with 4 findings/);
  assert.match(text, /Counterparty Check lists the public records tied to INTEL CORP \(saved example, captured 2026-12-01/);
  assert.match(text, /no score and no verdict/);
  assert.ok(summary.links.some((l) => l.url === "https://example-state.gov/warn/123"), "record links are kept");
  for (const p of Object.values(DEMO_PARTNERS)) {
    assert.ok(summary.links.some((l) => l.url === p.page), `the summary links ${p.label}`);
  }
});

test("every consent card comes before its partner call and shows exactly what is sent", async () => {
  const io = makeIo();
  await new DemoScript(io).run({ clientName: "Intel" });
  const order = io.log.filter((e) => e.step === "consent" || e.step === "partner");
  for (let i = 0; i < order.length; i += 1) {
    if (order[i].step !== "partner" || order[i].name === "check_chosen_company") continue;
    const card = order[i - 1];
    assert.equal(card?.step, "consent", `${order[i].name} ran without a card just before it`);
    assert.equal(card.card.partner.key, order[i].partner);
    assert.equal(card.card.action, order[i].name);
    assert.equal(card.card.requestText, JSON.stringify(order[i].args, null, 2), "the card shows the exact arguments");
    assert.deepEqual(card.card.args, order[i].args);
  }
});

test("declining a card sends nothing to that partner, and the demo carries on", async () => {
  const io = makeIo({ consent: (card) => card.partner.key !== "contractlens" });
  const summary = await new DemoScript(io).run({ clientName: "Intel" });
  assert.ok(!steps(io, "partner").some((s) => s.partner === "contractlens"), "nothing sent to ContractLens");
  const declined = emitted(io, "tool").find((t) => t.label === "ContractLens");
  assert.equal(declined.status, "declined");
  assert.match(declined.summary, /nothing was sent/);
  assert.ok(!summary.links.some((l) => l.url === DEMO_PARTNERS.contractlens.page), "a declined partner is not cited");
  assert.ok(steps(io, "partner").some((s) => s.partner === "counterparty"), "the other partners still run");
});

test("declining every card sends nothing off the page", async () => {
  const io = makeIo({ consent: () => false });
  const summary = await new DemoScript(io).run({ clientName: "Intel" });
  assert.equal(steps(io, "partner").length, 0);
  assert.equal(steps(io, "pick").length, 0, "no company list without Counterparty Check's card");
  assert.match(summary.lines.join("\n"), /\$7,475–\$16,770/, "the page's own audit still answers");
});

test("Counterparty Check: the demo never picks the company, and sends only the business name, then the visitor's pick", async () => {
  const io = makeIo();
  await new DemoScript(io).run({ clientName: "  Intel  " });
  const calls = steps(io, "partner").filter((s) => s.partner === "counterparty");
  assert.deepEqual(calls[0].args, { name: "Intel" }, "only the business name");
  const pick = steps(io, "pick")[0];
  assert.equal(pick.question.question, "Which Intel do you mean?");
  assert.equal(pick.question.choices.length, 2, "every choice, including None of these, is offered");
  assert.deepEqual(calls[1].args, { id: "cik:50863", name: "INTEL CORP" }, "exactly the visitor's pick");
});

test("Counterparty Check: when the visitor picks none, no records are read", async () => {
  const io = makeIo({ pick: () => null });
  const summary = await new DemoScript(io).run({ clientName: "Intel" });
  assert.ok(!steps(io, "partner").some((s) => s.name === "check_chosen_company"));
  assert.match(summary.lines.join("\n"), /no records were read/);
});

test("Counterparty Check's daily limit is passed on, not counted as a refusal", async () => {
  const limit = { ok: false, limit: true, reason: "You have used today's free checks on this page." };
  const io = makeIo({ partners: { "counterparty.check_chosen_company": () => limit } });
  const summary = await new DemoScript(io).run({ clientName: "Intel" });
  assert.match(summary.lines.join("\n"), /did not read the records: You have used today's free checks/);
});

test("with no client name, Counterparty Check is not asked", async () => {
  for (const name of ["", "  ", "!", "a"]) {
    const io = makeIo();
    await new DemoScript(io).run({ clientName: name });
    assert.ok(!steps(io, "partner").some((s) => s.partner === "counterparty"), `asked for ${JSON.stringify(name)}`);
    assert.ok(!steps(io, "consent").some((s) => s.card.partner.key === "counterparty"));
  }
});

test("with no contract, ContractLens is not asked", async () => {
  const io = makeIo({ page: pageFor({ contract: "" }) });
  const summary = await new DemoScript(io).run({ clientName: "" });
  assert.ok(!steps(io, "consent").some((s) => s.card.partner.key === "contractlens"));
  assert.match(summary.lines.join("\n"), /no contract on the page/);
});

test("contract text sent to ContractLens loses emails and phone numbers, keeps amounts, terms and dates, and is capped", async () => {
  const contract = `${RISKY_CONTRACT} Contact jane.doe@client.example or +91 98765 43210 or (415) 555-0199. Fee $12,000, Net 90, signed 2026-12-19.`;
  const io = makeIo({ page: pageFor({ contract }) });
  await new DemoScript(io).run({ clientName: "" });
  const sent = steps(io, "partner").find((s) => s.partner === "contractlens").args;
  assert.deepEqual(Object.keys(sent).sort(), ["lang", "text"], "only the clause text and a language");
  assert.doesNotMatch(sent.text, /jane\.doe|98765|555-0199/);
  assert.match(sent.text, /\[email\].*\[phone\].*\[phone\]/);
  assert.match(sent.text, /\$12,000, Net 90, signed 2026-12-19/);
  const card = steps(io, "consent").find((s) => s.card.partner.key === "contractlens").card;
  assert.match(card.note, /3 contact or payment details replaced/);
  assert.match(card.note, /No title, budget or brief/);

  const long = makeIo({ page: pageFor({ contract: RISKY_CONTRACT.repeat(80) }) });
  await new DemoScript(long).run({ clientName: "" });
  const capped = steps(long, "partner").find((s) => s.partner === "contractlens").args.text;
  assert.ok(capped.length <= MAX_CONTRACT_CHARS);
});

test("nothing the page holds beyond the card's text goes to a partner", async () => {
  const page = pageFor();
  page.state.title = "Secret Project Falcon for Jane Doe";
  const io = makeIo({ page });
  await new DemoScript(io).run({ clientName: "Intel" });
  for (const call of steps(io, "partner")) {
    const sent = JSON.stringify(call.args);
    assert.doesNotMatch(sent, /Falcon|Jane|online stores|800/, `${call.partner}.${call.name} sent page data: ${sent}`);
  }
});

test("a partner that fails or refuses is reported, and the demo goes on", async () => {
  const io = makeIo({
    partners: {
      "rates.get_rate_tiers": () => {
        throw new Error("Action bridge unavailable.");
      },
      "contractlens.audit_clause_text": () => ({ ok: false, reason: "Contract text exceeds maximum length." }),
    },
  });
  const summary = await new DemoScript(io).run({ clientName: "Intel" });
  const tools = emitted(io, "tool");
  assert.equal(tools.find((t) => t.label === "Fairscope Rate Desk").status, "error");
  assert.equal(tools.find((t) => t.label === "ContractLens").status, "refused");
  assert.ok(steps(io, "partner").some((s) => s.name === "check_chosen_company"));
  assert.ok(!summary.lines.some((l) => /Rate Desk publishes|ContractLens scores/.test(l)), "no numbers from a failed call");
});

test("an unpriced brief is said plainly, with no fee", async () => {
  const io = makeIo({ page: pageFor({ brief: "Nous avons besoin d'un site pour notre boulangerie avec une boutique en ligne.", budgetUsd: 500 }) });
  const summary = await new DemoScript(io).run({ clientName: "" });
  const text = summary.lines.join("\n");
  assert.match(text, /can't price this brief/);
  assert.doesNotMatch(text, /fair fee of/);
});

test("the demo only reads: every action it may call is a read on its own site", async () => {
  // The page's own actions, from this site's action module.
  const actions = new Map();
  const { registerActions } = await import(pathToFileURL(path.join(root, "sites/scope-desk/site-actions.js")).href);
  registerActions({ register: (d) => actions.set(d.name, d) });
  for (const name of DEMO_ACTIONS.page) {
    assert.equal(actions.get(name)?.effect, "read", `${name} is not a read on this page`);
    assert.ok(deskManifest.actions.agentTools.includes(name), `${name} is not one of the assistant's own tools`);
  }
  // Our own peer's shared read.
  const ratesBridge = await import(pathToFileURL(path.join(root, "sites/rate-benchmarker/bridge/bridge-actions.js")).href);
  const shared = new Map();
  ratesBridge.registerActions({ register: (d) => shared.set(d.name, d) });
  assert.equal(shared.get("get_rate_tiers").effect, "read");
  assert.ok(shared.get("get_rate_tiers").callerOrigins.includes("*"));
  // The script never reaches for a write.
  const source = read("sites/scope-desk/demo-script.js") + read("sites/scope-desk/demo-replay.js");
  assert.doesNotMatch(source, /lock_approved_scope|set_project_brief|lockAndExportSow|setProjectBrief/);
  // demo-replay.js checks the action is a read before it runs, on the page and on the partner.
  assert.match(read("sites/scope-desk/demo-replay.js"), /entry\.effect !== "read"/);
  assert.match(read("sites/scope-desk/demo-replay.js"), /action\.effect !== "read"/);
});

test("the demo calls only partners the assistant itself may call, through their own bridges", () => {
  const assistantTools = deskHocon.tools[0].tools;
  for (const p of Object.values(DEMO_PARTNERS)) {
    assert.ok(assistantTools.includes(p.network), `${p.network} is not one of the assistant's partners`);
    assert.ok(deskHocon.link_labels[p.network], `${p.network} has no consent-card label`);
    const origin = new URL(p.network).origin;
    assert.ok(deskManifest.allowed_peers.includes(origin), `${origin} is not in allowed_peers`);
    assert.equal(new URL(p.bridge).origin, origin, "the bridge is on the partner's own origin");
    assert.match(new URL(p.bridge).pathname, /\/bridge\/action-bridge\.html$/);
    assert.equal(new URL(p.page).origin, origin);
  }
});

test("the demo is labelled as scripted wherever it speaks, and never claims a model ran", async () => {
  assert.match(DEMO_LABEL, /no AI model runs/);
  assert.match(html, /id="no-key-demo"/);
  assert.match(html, /<span class="status-badge neutral">Scripted demo<\/span>/);
  assert.match(html, /no AI model runs/);
  assert.match(html, /<script type="module" src="\.\/demo-replay\.js"><\/script>/);
  const replay = read("sites/scope-desk/demo-replay.js");
  assert.match(replay, /Visitor \(scripted\)/);
  assert.match(replay, /Assistant \(scripted, no model\)/);
  assert.match(replay, /written by this page's code from the results above, not by a model/);
  const io = makeIo();
  await new DemoScript(io).run({ clientName: "Intel" });
  const words = io.log.filter((e) => e.step === "emit").map((e) => JSON.stringify(e.event)).join("\n");
  assert.doesNotMatch(words, /\b(?:the model|LLM|GPT|Claude|Qwen)\b/i);
});

test("the demo's button comes first on the page, and its panel stays outside the live assistant's section", () => {
  const demo = html.slice(html.indexOf('id="no-key-demo"'), html.indexOf("</section>", html.indexOf('id="no-key-demo"')));
  assert.match(html, /<button type="button" id="demo-open"[^>]*aria-expanded="false" aria-controls="no-key-demo">Play the demo<\/button>/);
  assert.ok(html.indexOf('id="demo-open"') < html.indexOf('id="no-key-demo"'));
  assert.ok(html.indexOf('id="no-key-demo"') < html.indexOf('id="brief-heading"'), "a judge with no key sees it before anything else");
  assert.ok(html.indexOf('id="no-key-demo"') < html.indexOf('id="assistant-section"'));
  for (const id of ["demo-play", "demo-client", "demo-client-example", "demo-log"]) assert.ok(demo.includes(`id="${id}"`), id);
  assert.doesNotMatch(demo, /<textarea|data-agent-check|id="ns-/, "the page check must not take the demo for the chat");
  // No company is named until the visitor asks for the partner's saved example.
  assert.doesNotMatch(demo, /value="|Intel/);
});

test("helpers: business names, redaction and records", () => {
  assert.equal(cleanBusinessName("  Acme   Robotics\nInc "), "Acme Robotics Inc");
  assert.equal(cleanBusinessName("x".repeat(200)).length, 120);
  assert.equal(redactContactDetails("Call 98765 43210").text, "Call [phone]");
  assert.equal(redactContactDetails("Net 90 days, $1,500,000 cap, 10 revisions").removed, 0);
  assert.equal(redactContactDetails("Due 12/19/2026 and 2026-12-19").removed, 0);
  const none = describeRecords({ ok: false, limit: true, reason: "limit" });
  assert.deepEqual(none.links, []);
  const bad = describeRecords({ ok: true, findings: [{ source: "layoffs", label: "x", status: "found", records: [{ name: "n", link: "javascript:alert(1)" }] }] });
  assert.deepEqual(bad.links, [], "only https record links are kept");
});
