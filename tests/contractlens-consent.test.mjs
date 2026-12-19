/**
 * Scope Desk asks ContractLens, another team's site, for a second opinion only after the
 * visitor agrees on a consent card. These tests drive the runtime's partner-call path with
 * a stand-in for the consent card and for the partner fetch, so they need no AI model key
 * and no network.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dispatchToolCall } from "../sites/scope-desk/runtime/runner.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const network = JSON.parse(fs.readFileSync(path.join(root, "sites/scope-desk/scopeguard_desk.hocon"), "utf8"));
const CONTRACTLENS = "https://zoupeng-ai.github.io/contractlens/contractlens";
const CLAUSES = "Invoices are payable Net 90 days. Client may terminate at any time without liability.";

function makeCtx(decision) {
  const events = [];
  const ctx = {
    trace: { note: () => {} },
    baseOrigin: "https://scopeguard-scope-desk.vercel.app",
    displayOrigin: "scopeguard-scope-desk.vercel.app",
    composition: {
      deadline: Date.now() + 60_000,
      remoteCalls: 0,
      maxRemoteCalls: 4,
      peerCalls: new Map(),
      maxCallsPerPeer: 1,
    },
    slyData: {},
    allowedActionRefs: new Set(),
    requestConsent: async (info) => {
      events.push({ step: "consent", info });
      return decision;
    },
    resolveRemote: async (url) => {
      events.push({ step: "fetch", url });
      return {
        invoke: async (request) => {
          events.push({ step: "send", text: request.user_message.text });
          return { result: "ContractLens: 2 risky clauses.", slyData: {} };
        },
      };
    },
  };
  return { ctx, events };
}

const entry = { kind: "remote", url: CONTRACTLENS, label: network.link_labels[CONTRACTLENS], callerSpec: {} };

test("declining the ContractLens consent card fetches and sends nothing", async () => {
  const { ctx, events } = makeCtx("decline");
  const result = await dispatchToolCall(ctx, entry, { request: CLAUSES }, null, []);
  assert.deepEqual(events.map((e) => e.step), ["consent"]);
  assert.match(result, /declined/);
  assert.equal(ctx.composition.remoteCalls, 0, "a declined call gives its place back");
});

test("the consent card comes before ContractLens is fetched, and shows what will be sent", async () => {
  const { ctx, events } = makeCtx("allow");
  const result = await dispatchToolCall(ctx, entry, { request: CLAUSES }, null, []);
  assert.deepEqual(events.map((e) => e.step), ["consent", "fetch", "send"]);
  const card = events[0].info;
  assert.equal(card.peerOrigin, "zoupeng-ai.github.io");
  assert.match(card.peerLabel, /ContractLens/);
  assert.equal(card.requestText, events[2].text, "the card shows exactly the text that is sent");
  assert.equal(result, "ContractLens: 2 risky clauses.");
});

test("ContractLens is asked at most once per message", async () => {
  const { ctx, events } = makeCtx("allow");
  await dispatchToolCall(ctx, entry, { request: CLAUSES }, null, []);
  const second = await dispatchToolCall(ctx, entry, { request: CLAUSES }, null, []);
  assert.match(second, /^Skipped/);
  assert.equal(events.filter((e) => e.step === "consent").length, 1, "no second card for a call that won't run");
});
