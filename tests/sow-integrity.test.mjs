import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  canonicalize,
  MAX_SOW_CHARS,
  RECEIPT_MARKER,
  sealSow,
  sha256Hex,
  shortCode,
  verifySow
} from "../packages/scopeguard-rules/sow-integrity.js";
import { serviceActions } from "../sites/scope-desk/scope-service.js";

const BODY = "# Statement of Work — Quick Store\n\n- **Likely Fee:** $2,350 (₹217,140)\n- **Fair Fee Range:** $1,690–$4,030\n";
const META = { lockedAt: "2026-12-19T10:00:00.000Z", rulePackId: "web-dev-freelance-2026" };

test("sha256Hex matches Node's own SHA-256, including non-ASCII text", async () => {
  const text = "Fee ₹217,140 — naïve café";
  assert.equal(await sha256Hex(text), createHash("sha256").update(text, "utf8").digest("hex"));
});

test("sealing hashes the text above the marker, and covers the lock time and rule pack", async () => {
  const { document, receipt } = await sealSow(BODY, META);
  const above = document.slice(0, document.indexOf(RECEIPT_MARKER));
  assert.equal(receipt.sha256, await sha256Hex(canonicalize(above)));
  assert.equal(receipt.shortCode, shortCode(receipt.sha256));
  assert.match(receipt.shortCode, /^[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}$/);
  assert.ok(above.includes(META.lockedAt));
  assert.ok(above.includes(META.rulePackId));
  assert.ok(document.includes(`\`${receipt.sha256}\``));
  await assert.rejects(sealSow(document, META), /already sealed/);
});

test("an untouched SOW verifies, even after line endings or trailing spaces change", async () => {
  const { document, receipt } = await sealSow(BODY, META);
  for (const copy of [document, document.replace(/\n/g, "\r\n"), document.replace(/\n/g, "  \n"), `\n\n${document}\n\n`]) {
    const result = await verifySow(copy);
    assert.equal(result.status, "intact");
    assert.equal(result.actualShortCode, receipt.shortCode);
  }
});

test("any edit above the receipt is caught", async () => {
  const { document } = await sealSow(BODY, META);
  for (const edited of [
    document.replace("$2,350", "$1,350"),
    document.replace("2026-12-19T10:00", "2026-12-20T10:00"),
    document.replace("# Statement", "# Draft Statement"),
    document.replace("- **Fair Fee Range:** $1,690–$4,030\n", "")
  ]) {
    assert.equal((await verifySow(edited)).status, "edited");
  }
});

test("a resealed file passes its own receipt but fails the code the other party kept", async () => {
  const { document, receipt } = await sealSow(BODY, META);
  const forged = (await sealSow(BODY.replace("$2,350", "$1,350"), META)).document;
  assert.equal((await verifySow(forged)).status, "intact");
  assert.equal((await verifySow(forged)).checkedAgainstKeptCode, false);
  assert.equal((await verifySow(forged, receipt.shortCode)).status, "code_mismatch");
  assert.equal((await verifySow(document, receipt.shortCode)).status, "intact");
  assert.equal((await verifySow(document, receipt.shortCode.toUpperCase())).checkedAgainstKeptCode, true);
  assert.equal((await verifySow(document, receipt.sha256)).status, "intact");
});

test("text with no receipt, or a receipt with no hash, is reported, and bad input is refused", async () => {
  assert.equal((await verifySow("# Statement of Work")).status, "no_receipt");
  assert.equal((await verifySow(`# SOW\n${RECEIPT_MARKER}\n## Integrity Receipt\n`)).status, "edited");
  assert.equal((await verifySow("")).ok, false);
  assert.equal((await verifySow(undefined)).ok, false);
  assert.equal((await verifySow("x".repeat(MAX_SOW_CHARS + 1))).ok, false);
});

test("verify_sow is shared as a read and gives the same answer as the engine", async () => {
  const action = serviceActions().find((a) => a.name === "verify_sow");
  assert.equal(action.effect, "read");
  const { document, receipt } = await sealSow(BODY, META);
  const result = await action.execute({ sowText: document, expectedCode: receipt.shortCode });
  assert.equal(result.status, "intact");
  assert.equal(result.checkedAgainstKeptCode, true);
});
