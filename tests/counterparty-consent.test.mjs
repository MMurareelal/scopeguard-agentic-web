/**
 * Scope Desk asks Counterparty Check, another team's site, what public records are filed
 * under a client's business name, only after the visitor agrees on a consent card. These
 * tests drive the official runtime's partner-call path with a stand-in for the consent card
 * and for the partner fetch, so they need no AI model key and no network.
 *
 * The official check_partner.mjs confirmed on Dec 19, 2026 that Counterparty Check's
 * bridge shares its reads with Scope Desk's origin; CI's "partners" job checks it again on
 * every push.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dispatchToolCall } from "../sites/scope-desk/runtime/runner.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const network = JSON.parse(fs.readFileSync(path.join(root, "sites/scope-desk/scopeguard_desk.hocon"), "utf8"));
const COUNTERPARTY = "https://foxapis.com/agentic/counterparty_check";
const REQUEST = "What public records are filed under the business name Intel?";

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
          return { result: "Which Intel do you mean? 1. INTEL CORP (SEC ID 50863) 2. None of these", slyData: {} };
        },
      };
    },
  };
  return { ctx, events };
}

const entry = { kind: "remote", url: COUNTERPARTY, label: network.link_labels[COUNTERPARTY], callerSpec: {} };

test("declining the Counterparty Check card fetches and sends nothing", async () => {
  const { ctx, events } = makeCtx("decline");
  const result = await dispatchToolCall(ctx, entry, { request: REQUEST }, null, []);
  assert.deepEqual(events.map((e) => e.step), ["consent"]);
  assert.match(result, /declined/);
  assert.equal(ctx.composition.remoteCalls, 0, "a declined call gives its place back");
});

test("the card names Counterparty Check and its origin, and shows exactly what is sent", async () => {
  const { ctx, events } = makeCtx("allow");
  const result = await dispatchToolCall(ctx, entry, { request: REQUEST }, null, []);
  assert.deepEqual(events.map((e) => e.step), ["consent", "fetch", "send"]);
  const card = events[0].info;
  assert.equal(card.peerOrigin, "foxapis.com");
  assert.match(card.peerLabel, /Counterparty Check/);
  assert.match(card.peerLabel, /another team/);
  assert.equal(card.requestText, events[2].text, "the card shows exactly the text that is sent");
  assert.equal(events[1].url, COUNTERPARTY);
  assert.match(result, /Which Intel do you mean\?/);
});

test("Counterparty Check is asked at most once per message, so the pick waits for the visitor's next message", async () => {
  const { ctx, events } = makeCtx("allow");
  await dispatchToolCall(ctx, entry, { request: REQUEST }, null, []);
  const second = await dispatchToolCall(ctx, entry, { request: "Read INTEL CORP, SEC ID 50863." }, null, []);
  assert.match(second, /^Skipped/);
  assert.equal(events.filter((e) => e.step === "consent").length, 1, "no second card for a call that won't run");
});
