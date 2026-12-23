// After the estimate: two agents settling a price without showing their limits, the check of
// a client's later request against the sealed SOW, and the agents that own each job.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { nextOffer, runNegotiation } from "../packages/fairscope-rules/negotiation.js";
import { compareOffers } from "../packages/fairscope-rules/referee.js";
import { readSow } from "../packages/fairscope-rules/change-request.js";
import { scanContractClauses } from "../packages/fairscope-rules/clause-rules.js";
import { analyzeScope } from "../packages/fairscope-rules/scope-rules.js";
import { buildCounterProposal } from "../packages/fairscope-rules/counter-proposal.js";
import { sealSow } from "../packages/fairscope-rules/sow-integrity.js";
import { buildSowMarkdown } from "../sites/scope-desk/sow-document.js";
import { exampleOffers } from "../sites/scope-desk/referee-example.js";
import { chooseNextOffer, diffScope, replayResult, serviceActions } from "../sites/scope-desk/scope-service.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const pack = JSON.parse(read("packages/fairscope-rules/rule-packs/default-web-dev.json"));

const BRIEF = "Build a responsive landing page, auth login with roles, PostgreSQL database CRUD backend, Stripe subscription billing, and Vercel deployment with QA testing.";
const GREEDY = "100% upfront before any work starts. Contractor retains all intellectual property; Client receives a license only.";
const HARSH = "Contractor will provide unlimited revisions until Client is completely satisfied. Invoices are payable Net 90 days.";
const negotiate = (fPrice, fLimit, cPrice, cLimit) => runNegotiation(pack, {
  brief: BRIEF,
  level: "mid",
  freelancer: { offer: { budgetUsd: fPrice, contractText: GREEDY }, limitUsd: fLimit },
  client: { offer: { budgetUsd: cPrice, contractText: HARSH }, limitUsd: cLimit },
});

// --- Two agents, one deal --------------------------------------------------------------

test("two agents meet at a fair price inside both limits", () => {
  const { outcome, priceUsd, fairFeeUsd, terms } = negotiate(9000, 5500, 3000, 7000);
  assert.equal(outcome, "deal");
  assert.ok(priceUsd >= 5500 && priceUsd <= 7000);
  assert.ok(priceUsd >= fairFeeUsd.min && priceUsd <= fairFeeUsd.max);
  // Neither side gives up more than the other when no limit is in the way.
  assert.equal(priceUsd, 6000);
  assert.ok(terms.clauseChanges.some((c) => c.harms === "freelancer") && terms.clauseChanges.some((c) => c.harms === "client"));
});

test("every deal is fair and inside both limits, over a grid of offers and limits", () => {
  let deals = 0;
  for (const f of [4500, 6500, 9000, 20000]) for (const c of [500, 3000, 5000, 6500]) for (const fl of [2000, 4200, 6000, 8000]) for (const cl of [2500, 4500, 6500, 9000]) {
    if (fl > f || cl < c) continue;
    const r = negotiate(f, fl, c, cl);
    if (r.outcome !== "deal") continue;
    deals += 1;
    assert.ok(r.priceUsd >= fl && r.priceUsd <= cl, `${r.priceUsd} breaks a limit: ${[f, fl, c, cl]}`);
    assert.ok(r.priceUsd >= r.fairFeeUsd.min && r.priceUsd <= r.fairFeeUsd.max, `${r.priceUsd} isn't fair: ${[f, fl, c, cl]}`);
  }
  assert.ok(deals > 40, `only ${deals} deals`);
});

test("no deal when the limits leave no fair price, and no side goes past its own", () => {
  const { outcome, priceUsd, rounds } = negotiate(9000, 6800, 3000, 5000);
  assert.deepEqual([outcome, priceUsd], ["no_deal", null]);
  assert.ok(rounds.every((r) => r.freelancer.budgetUsd >= 6800 && r.client.budgetUsd <= 5000));
});

test("a limit never leaves its own side", () => {
  // Odd limits the prices never land on, so finding one in the output means it leaked.
  const run = JSON.stringify(negotiate(9000, 5487, 3000, 7013));
  assert.doesNotMatch(run, /5487|5,487|7013|7,013/);
  const move = chooseNextOffer(pack, { brief: BRIEF, role: "client", myOffer: { budgetUsd: 3000 }, theirOffer: { budgetUsd: 9000 }, limitUsd: 7013 });
  assert.equal(move.ok, true);
  assert.doesNotMatch(JSON.stringify(move), /7013|7,013|limitUsd|replayInputs/);
});

test("two assistants that each call next_offer on their own reach a deal the referee agrees with", () => {
  const limits = { freelancer: 5500, client: 7000 };
  let offers = { freelancer: { budgetUsd: 9000, contractText: GREEDY }, client: { budgetUsd: 3000, contractText: HARSH } };
  for (let round = 0; round < 10; round += 1) {
    const move = (role, other) => chooseNextOffer(pack, { brief: BRIEF, role, myOffer: offers[role], theirOffer: offers[other], limitUsd: limits[role] });
    const f = move("freelancer", "client");
    const c = move("client", "freelancer");
    offers = { freelancer: f.offer, client: c.offer };
    if (f.action === "accept" || c.action === "accept") break;
  }
  const settled = compareOffers(pack, { brief: BRIEF, freelancerOffer: offers.freelancer, clientOffer: offers.client });
  assert.equal(settled.agreement, "agreed");
});

test("the page's example ends in a deal for every brief we price", () => {
  const briefs = JSON.parse(read("tests/fixtures/briefs.json"));
  const texts = briefs.cases.map((b) => b.brief ?? b.input?.brief).filter((brief) => typeof brief === "string");
  let priced = 0;
  for (const level of ["junior", "mid", "senior"]) for (const brief of texts) {
    const example = exampleOffers(pack, { brief, level });
    if (!example) continue;
    priced += 1;
    const side = ({ price, limit, terms }) => ({ offer: { budgetUsd: price, contractText: terms }, limitUsd: limit });
    const result = runNegotiation(pack, { brief, level, freelancer: side(example.freelancer), client: side(example.client) });
    assert.equal(result.outcome, "deal", `${level}: ${brief.slice(0, 60)}`);
  }
  assert.ok(priced > 30, `only ${priced} briefs priced`);
  // docs/TEST_SCRIPTS.md and the video script quote these.
  const clean = exampleOffers(pack, { brief: BRIEF, level: "mid" });
  assert.deepEqual([clean.freelancer.price, clean.freelancer.limit, clean.client.price, clean.client.limit], [9000, 5500, 3000, 7000]);
});

test("an odd limit isn't offered to the dollar when it binds", () => {
  const args = { brief: BRIEF, myOffer: { budgetUsd: 3000 }, theirOffer: { budgetUsd: 9000 } };
  const client = chooseNextOffer(pack, { ...args, role: "client", limitUsd: 4137 });
  assert.equal(client.offer.budgetUsd, 4100);
  const freelancer = chooseNextOffer(pack, { ...args, role: "freelancer", myOffer: args.theirOffer, theirOffer: args.myOffer, limitUsd: 7313 });
  assert.equal(freelancer.offer.budgetUsd, 7350);
  assert.doesNotMatch(JSON.stringify([client, freelancer]), /4137|4,137|7313|7,313/);
});

test("an opening offer past its own limit is refused, so no deal closes beyond it", () => {
  assert.throws(() => negotiate(5000, 6000, 4950, 7000), RangeError);
  assert.throws(() => negotiate(9000, 5500, 7500, 7000), RangeError);
  const move = chooseNextOffer(pack, { brief: BRIEF, role: "freelancer", myOffer: { budgetUsd: 5000 }, theirOffer: { budgetUsd: 4950 }, limitUsd: 6013 });
  assert.equal(move.ok, false);
  assert.match(move.reason, /below the lowest price/);
  assert.doesNotMatch(move.reason, /6013|6,013/);
});

test("the agents keep going while a fair price fits both limits, and say why when none does", () => {
  const slow = negotiate(5300, 5200, 500, 9600);
  assert.equal(slow.outcome, "deal");
  assert.ok(slow.priceUsd >= 5200);
  assert.equal(negotiate(9000, 6800, 3000, 5000).noDealReason, "limits");
  // The only prices left are between two $50 steps: no deal, but not for lack of a fair price.
  assert.equal(negotiate(9000, 5201, 3000, 5249).noDealReason, "not_reached");
});

test("a side's offer takes only the changes its own terms need", () => {
  const args = { brief: BRIEF, role: "client", limitUsd: 7000 };
  const fair = "Client pays a 40% deposit before work starts. Change requests are quoted separately. Late fees of 1.5% apply.";
  const move = chooseNextOffer(pack, { ...args, myOffer: { budgetUsd: 3000, contractText: fair }, theirOffer: { budgetUsd: 9000, contractText: "Work starts next week." } });
  assert.equal(move.offer.contractText, fair);
  assert.doesNotMatch(move.message, /terms/);
});

test("unfair terms are rewritten however they were pasted, or the message doesn't claim it", () => {
  const args = { brief: BRIEF, role: "client", limitUsd: 7000, theirOffer: { budgetUsd: 9000 } };
  for (const contractText of [
    "Contractor will provide unlimited\nrevisions until Client is satisfied.",
    "Contractor will provide unlimited revisions until Client\u2019s complete satisfaction.",
    "Contractor will provide unlimited revisions and all invoices are payable Net 90 days.",
  ]) {
    const move = chooseNextOffer(pack, { ...args, myOffer: { budgetUsd: 3000, contractText } });
    assert.deepEqual(scanContractClauses(move.offer.contractText, pack).findings, []);
    assert.match(move.message, /take the referee's changes to my terms/);
  }
  // A sentence too long to quote whole can't be found again, so it isn't claimed as changed.
  const endless = `${"the parties further agree and ".repeat(30)}unlimited revisions ${"and so on ".repeat(60)}`;
  assert.doesNotMatch(chooseNextOffer(pack, { ...args, myOffer: { budgetUsd: 3000, contractText: endless } }).message, /take the referee's/);
});

test("next_offer refuses what it can't act on", () => {
  const good = { brief: BRIEF, role: "client", myOffer: { budgetUsd: 3000 }, theirOffer: { budgetUsd: 9000 }, limitUsd: 7000 };
  for (const bad of [{ role: "judge" }, { limitUsd: 0 }, { limitUsd: undefined }, { myOffer: undefined }, { brief: "Design a logo" }, { brief: "" }]) {
    const result = chooseNextOffer(pack, { ...good, ...bad });
    assert.equal(result.ok, false, JSON.stringify(bad));
    assert.ok(result.reason);
  }
  assert.throws(() => nextOffer(pack, { ...good, limitUsd: NaN }), RangeError);
});

// --- Is a new request extra work? ------------------------------------------------------

/** Lock a SOW the way the page does. */
async function lockedSow(brief, budgetUsd) {
  const scope = analyzeScope(brief, { level: "senior", budgetUsd }, pack);
  const proposal = buildCounterProposal({ scope, clauses: null, title: "Portal" });
  const body = buildSowMarkdown({ audit: { title: "Portal", brief, scope, combinedRisk: 0, combinedLevel: "LOW" }, proposal, exchangeRateLabel: "x", date: "2026-12-22" });
  return { ...(await sealSow(body, { lockedAt: "2026-12-22T00:00:00Z", rulePackId: pack.id })), proposal };
}

test("a new feature is priced against the sealed SOW, at the SOW's own rate tier", async () => {
  const { document, receipt } = await lockedSow(BRIEF, 20000);
  const result = await diffScope(pack, { sowText: document, expectedCode: receipt.shortCode, newRequest: "Can you also add an AI chatbot?" });
  assert.equal(result.status, "change_order");
  assert.deepEqual(result.added.map((m) => m.id), ["ai_features"]);
  assert.equal(result.experienceLevel, "senior");
  assert.equal(result.baseline.shortCode, receipt.shortCode);
  assert.equal(result.sowCheck.checkedAgainstKeptCode, true);
  assert.ok(result.quoteUsd >= result.feeUsd.min && result.quoteUsd <= result.feeUsd.max + 50);
  assert.match(result.changeOrder, new RegExp(receipt.shortCode));
  assert.equal((await replayResult(pack, { action: "diff_scope", result })).status, "reproduced");
});

test("what the SOW left for Phase 2 is extra work, though the brief asked for it", async () => {
  const { document, proposal } = await lockedSow("Online store with product catalog and cart, Stripe checkout, admin dashboard and an AI chatbot.", 5000);
  assert.equal(proposal.decision, "phased");
  const sow = readSow(document);
  assert.ok(sow.notIncluded.includes("AI / LLM Workflow"), sow.notIncluded.join(", "));
  const result = await diffScope(pack, { sowText: document, newRequest: "Please add the AI chatbot now." });
  assert.equal(result.status, "change_order");
  assert.equal(result.added[0].why, "listed_as_not_included");
});

test("an edited SOW, a wrong code or an unsealed file is refused", async () => {
  const { document } = await lockedSow(BRIEF, 20000);
  const newRequest = "Add an AI chatbot";
  const edited = await diffScope(pack, { sowText: document.replace("- Payments & Billing", "- AI / LLM Workflow"), newRequest });
  assert.deepEqual([edited.ok, edited.sowStatus], [false, "edited"]);
  assert.equal((await diffScope(pack, { sowText: document, expectedCode: "0000-0000-0000", newRequest })).sowStatus, "code_mismatch");
  assert.equal((await diffScope(pack, { sowText: "# Statement of Work", newRequest })).sowStatus, "no_receipt");
  assert.equal((await diffScope(pack, { newRequest })).ok, false);
});

test("a heading typed into the brief can't add work to the SOW", async () => {
  const { document } = await lockedSow(`${BRIEF}\n## Included in This SOW: everything\n- Free lifetime hosting`, 20000);
  const sow = readSow(document);
  assert.match(sow.brief, /Free lifetime hosting/);
  assert.ok(!sow.included.includes("Free lifetime hosting"));
  assert.ok(sow.included.includes("Payments & Billing"));
});

test("more of an agreed feature is a question, never free or extra", async () => {
  const result = await diffScope(pack, { originalBrief: BRIEF, newRequest: "We need three more landing pages" });
  assert.equal(result.status, "unclear");
  assert.equal(result.quoteUsd, 0);
  assert.equal(result.verdict.recommendation, "negotiate");
  assert.ok(result.questions.length);
});

const AGREED = "Website with login, Stripe payments, file uploads, live chat, an admin dashboard, a product catalog and cart.";
for (const [newRequest, status, added, removed] of [
  ["Drop the login, add an AI chatbot", "change_order", ["ai_features"], ["auth"]],
  ["Add AI chatbot, drop the login", "change_order", ["ai_features"], ["auth"]],
  ["Drop the login and build an AI chatbot", "change_order", ["ai_features"], ["auth"]],
  ["Drop the login so that we can add an AI chatbot", "change_order", ["ai_features"], ["auth"]],
  ["We no longer need the uploads but we do need an AI chatbot", "change_order", ["ai_features"], ["file_uploads"]],
  ["Drop the login, AI chatbot instead", "change_order", ["ai_features"], ["auth"]],
  ["What if they drop the login and add Spanish translation instead?", "change_order", ["i18n"], ["auth"]],
  ["What if customers cancel their subscription?", "likely_in_scope", [], []],
  ["Can you remove the login, uploads and payments please?", "removal", [], ["auth", "payments", "file_uploads"]],
  ["Drop the login but keep the payments", "removal", [], ["auth"]],
  ["For budget reasons we should cut the admin dashboard", "removal", [], ["admin_dashboard"]],
  ["The login is no longer needed", "removal", [], ["auth"]],
  ["Add drag and drop file upload", "likely_in_scope", [], []],
  ["Let customers cancel their subscription themselves", "likely_in_scope", [], []],
  ["Let customers pause, skip or cancel their subscription", "likely_in_scope", [], []],
  ["Add a cancel button to the payments page", "likely_in_scope", [], []],
  ["Add an admin panel so we can cancel payments", "likely_in_scope", [], []],
]) {
  test(`read as ${status}: "${newRequest}"`, async () => {
    const result = await diffScope(pack, { originalBrief: AGREED, newRequest });
    assert.deepEqual([result.status, result.added.map((m) => m.id), result.removed.map((m) => m.id)], [status, added, removed]);
    assert.equal(result.creditUsd > 0, removed.length > 0);
  });
}

test("a SOW with no rate tier is priced at mid, and the result says so", async () => {
  const { document } = await lockedSow(BRIEF, 20000);
  const body = document.slice(0, document.indexOf("<!-- fairscope-receipt")).replace(/- \*\*Rate Tier:.*\n/, "");
  const old = await sealSow(body, { lockedAt: "2026-12-01T00:00:00Z" });
  const newRequest = "Add an AI chatbot";
  const result = await diffScope(pack, { sowText: old.document, newRequest });
  assert.deepEqual([result.experienceLevel, result.tierAssumed], ["mid", true]);
  assert.match(result.summary, /doesn't name its rate tier/);
  const told = await diffScope(pack, { sowText: old.document, newRequest, level: "senior" });
  assert.equal(told.tierAssumed, false);
  assert.doesNotMatch(told.summary, /rate tier/);
  assert.equal((await diffScope(pack, { sowText: document, newRequest })).tierAssumed, false);
});

test("on the page, the SOW tools read the SOW box, so a phased lock isn't compared with the brief", async () => {
  const brief = "Online store with product catalog and cart, Stripe checkout, admin dashboard and an AI chatbot.";
  const { document, receipt } = await lockedSow(brief, 5000);
  let box = { sowText: document, expectedCode: receipt.shortCode };
  globalThis.fetch = async () => ({ ok: true, json: async () => pack });
  const action = (name, options) => serviceActions(options).find((a) => a.name === name);
  const page = { pageBaseline: () => box };
  const newRequest = "The client now also wants an AI chatbot.";
  const fromSow = await action("diff_scope", page).execute({ newRequest });
  assert.deepEqual([fromSow.status, fromSow.added[0].why, fromSow.baseline.shortCode], ["change_order", "listed_as_not_included", receipt.shortCode]);
  assert.equal((await action("verify_sow", page).execute({})).status, "intact");
  assert.equal((await action("verify_sow", page).execute({ expectedCode: "0000-0000-0000" })).status, "code_mismatch");

  box = { originalBrief: brief, level: "mid" };
  assert.equal((await action("diff_scope", page).execute({ newRequest })).baseline.source, "brief");
  assert.match((await action("verify_sow", page).execute({})).reason, /After signing/);
  // Another site gets no page data: without a text to check, it is refused.
  assert.equal((await action("diff_scope").execute({ newRequest })).ok, false);
  assert.equal((await action("verify_sow").execute({})).ok, false);
});

test("a request that is specialist work is refused, not priced as web work", async () => {
  const result = await diffScope(pack, { originalBrief: BRIEF, newRequest: "Also build a Unity 3D game for it" });
  assert.equal(result.ok, false);
  assert.match(result.reason, /specialist work/);
});

// --- Who may do what -------------------------------------------------------------------

test("only the SOW agent can lock, and the referee never gets a side's limit", () => {
  const network = JSON.parse(read("sites/scope-desk/fairscope_desk.hocon"));
  const byName = new Map(network.tools.map((agent) => [agent.name, agent]));
  const holders = (tool) => network.tools.filter((agent) => agent.tools.includes(tool)).map((agent) => agent.name);
  assert.deepEqual(holders("website_lock_approved_scope"), ["fairscope_sow"]);
  assert.deepEqual(holders("website_next_offer"), ["fairscope_assistant"]);
  assert.deepEqual(holders("website_compare_offers"), ["fairscope_referee"]);
  assert.ok(byName.get("fairscope_assistant").tools.includes("fairscope_referee"));
  assert.ok(byName.get("fairscope_assistant").tools.includes("fairscope_sow"));
  // A specialist asks no partner site: consent and partner calls stay with the coordinator.
  for (const name of ["fairscope_referee", "fairscope_sow"]) assert.ok(byName.get(name).tools.every((t) => t.startsWith("website_")));
  const manifest = JSON.parse(read("sites/scope-desk/agent-manifest.json"));
  for (const action of manifest.actions.agentTools) assert.equal(holders(`website_${action}`).length >= 1, true, `no agent lists ${action}`);
});

test("one model call stays under the official template's 16,000-character budget", async () => {
  const network = JSON.parse(read("sites/scope-desk/fairscope_desk.hocon"));
  const actions = new Map();
  (await import("../sites/scope-desk/site-actions.js")).registerActions({ register: (d) => actions.set(d.name, d) });
  for (const agent of network.tools) {
    const prompt = Object.entries(network.commondefs.replacement_strings).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, value), agent.instructions);
    const tools = agent.tools.filter((t) => t.startsWith("website_")).map((t) => actions.get(t.slice(8)));
    const size = prompt.length + JSON.stringify(tools.map((d) => ({ name: d.name, description: d.description, parameters: d.inputSchema }))).length;
    assert.ok(size <= 16000, `${agent.name} sends ${size} characters`);
  }
});
