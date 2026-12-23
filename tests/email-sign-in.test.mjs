// "Log in with their email" is Auth, not a third-party integration. The rule pack counts
// "email" as an integration unless the words around it make it a way to sign in, and those
// words then have to count as Auth, so the work is never left out of the price.
import test from "node:test";
import assert from "node:assert/strict";

import { checkChangeRequest } from "../packages/fairscope-rules/change-request.js";
import { analyzeScope } from "../packages/fairscope-rules/scope-rules.js";
import { pack } from "./fixtures/lib.mjs";

const ids = (brief) => analyzeScope(brief, { level: "mid" }, pack).detectedModules.map((m) => m.id);

/** Email as a way to sign in: Auth, and no integration. */
const SIGN_IN = [
  "Users log in with their email.",
  "Users should be able to log in with their email address.",
  "Users log in with email and password.",
  "Login with email to see past orders.",
  "Login via email or phone number.",
  "Sign in with Google, Apple or email.",
  "Customers sign up using their work email and a password.",
  "Sign up by email, then pick a plan.",
  "Members sign in to the portal with their email.",
  "Log in with a username or email.",
  "Email login for members.",
  "Email/password login.",
  "Email + password sign-in.",
  "Social and email login.",
  "Email-based login.",
  "Email authentication for staff.",
  "User accounts with email and password.",
  "A members area with email and password.",
  "Magic link by email.",
  "Log in with a magic link sent to their email.",
  "Password reset by email.",
  "Password reset emails.",
];

/** Email the site sends or connects to: still an integration. */
const INTEGRATION = [
  "Send a confirmation email after payment.",
  "Contact form that sends email.",
  "Email notifications for new orders.",
  "Set up Klaviyo email flows.",
  "Email marketing integration with Mailchimp.",
  "Email the team when a listing changes.",
  "Users log in and get order updates by email.",
  "Users log in with Google and receive a weekly email.",
  "Users log in with Google and we email them a receipt.",
  "Login, email notifications and chat.",
  "Log in with Google, email notifications and chat.",
  "Users log in with their email. Send a welcome email to new users.",
  "Users log in with email and password, and get receipts by email.",
  "Email login details to new staff.",
  "Send a welcome email and password reset link.",
  "Landing page with an email signup form for our newsletter.",
  "Sign up with your email to get our newsletter.",
  "Sign up with email for the waitlist.",
];

for (const brief of SIGN_IN) {
  test(`sign-in, not an integration: ${brief}`, () => {
    const found = ids(brief);
    assert.ok(found.includes("auth"), `Auth is priced; found ${found}`);
    assert.ok(!found.includes("api_integrations"), `no integration; found ${found}`);
  });
}

for (const brief of INTEGRATION) {
  test(`still an integration: ${brief}`, () => {
    const found = ids(brief);
    assert.ok(found.includes("api_integrations"), `found ${found}`);
  });
}

test("asking for email sign-in on a deal that has login is not extra work", () => {
  const originalBrief = "Landing page with login and Stripe payments.";
  for (const newRequest of ["Users should be able to log in with their email.", "Users should log in with email and password.", "Please add email login."]) {
    const change = checkChangeRequest(pack, { originalBrief, newRequest });
    assert.equal(change.status, "likely_in_scope", newRequest);
    assert.equal(change.quoteUsd, 0, newRequest);
  }
  const receipts = checkChangeRequest(pack, { originalBrief, newRequest: "Send a confirmation email after payment." });
  assert.equal(receipts.status, "change_order");
  assert.deepEqual(receipts.added.map((m) => m.id), ["api_integrations"]);
});

test("a misspelt \"email\" is still suggested as a typo", () => {
  const { briefFit } = analyzeScope("Landing page with emial receipts.", { level: "mid" }, pack);
  assert.deepEqual(briefFit.likelyTypos.map((t) => [t.word, t.likely]), [["emial", "email"]]);
});

test("the email pattern stays fast on long, awkward text", () => {
  for (const text of ["log in with google and or ".repeat(800), "email ".repeat(3500), `log in with ${"google, ".repeat(2500)}email`, `log in with${" ".repeat(18000)}email`]) {
    const start = performance.now();
    analyzeScope(text, { level: "mid" }, pack);
    const ms = performance.now() - start;
    assert.ok(ms < 1000, `${Math.round(ms)} ms on ${text.slice(0, 30)}`);
  }
});
