/**
 * Tamper-evident Statement of Work: seal a SOW with a SHA-256 receipt when it is locked,
 * and verify a SOW file against its receipt later.
 *
 * What it proves: that a SOW's text is exactly the text locked with a given code. What it
 * does not prove: who locked it. Anyone who edits the file could also recompute the hash, so
 * both parties keep the short code from the moment of locking, separately from the file
 * (for example in the email that sends it), and compare it when they verify. This is a
 * checksum, not a digital signature.
 *
 * Pure ES module using Web Crypto (browsers and Node.js 22+), zero dependencies.
 */

/** Separates the sealed text from its receipt. Everything above it is hashed. */
export const RECEIPT_MARKER = "<!-- scopeguard-receipt v1 -->";

export const ALGORITHM = "SHA-256";

/** The longest SOW text verify accepts. */
export const MAX_SOW_CHARS = 50000;

/**
 * Put text in one canonical form before hashing, so a file that only went through a
 * different editor or operating system still verifies: no byte-order mark, Unicode NFC, LF
 * line endings, no trailing spaces on a line, and no blank lines at either end.
 *
 * :param text: The text.
 * :return: The canonical text.
 */
export function canonicalize(text) {
  return String(text)
    .replace(/^\uFEFF/, "")
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}

/**
 * SHA-256 of a string, as lowercase hex.
 *
 * :param text: The text, hashed as UTF-8.
 * :return: A promise of 64 hex characters.
 * :raises Error: When Web Crypto is unavailable, as on a page not served over HTTPS.
 */
export async function sha256Hex(text) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto is unavailable here. Open the page over HTTPS.");
  }
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The short code people compare: the hash's first 12 hex characters in three groups.
 *
 * :param hex: The full hash.
 * :return: Such as "3f9a-1c2e-77b0".
 */
export function shortCode(hex) {
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

/**
 * Seal a SOW: hash its canonical text and append a receipt below RECEIPT_MARKER.
 *
 * :param body: The SOW Markdown, without a receipt.
 * :param meta: {lockedAt} as an ISO time, and {rulePackId}. Both are written into the
 *   sealed text before hashing, so they are covered by the hash.
 * :return: A promise of {document, receipt}.
 */
export async function sealSow(body, { lockedAt, rulePackId } = {}) {
  if (String(body).includes(RECEIPT_MARKER)) {
    throw new Error("This SOW is already sealed.");
  }
  const lines = [canonicalize(body), "", `- **Locked at:** ${lockedAt || new Date().toISOString()}`];
  if (rulePackId) {
    lines.push(`- **Sealed with:** ScopeGuard, rule pack \`${rulePackId}\``);
  }
  const sealed = canonicalize(lines.join("\n"));
  const hex = await sha256Hex(sealed);
  const receipt = {
    algorithm: ALGORITHM,
    sha256: hex,
    shortCode: shortCode(hex),
    lockedAt: lockedAt || null,
    covers: "Everything above the receipt marker, after canonicalization.",
  };
  const document = [sealed, "", receiptBlock(hex), ""].join("\n");
  return { document, receipt };
}

/**
 * The receipt sealSow writes below the sealed text, starting with RECEIPT_MARKER.
 * verifySow checks that the text below the marker is exactly this, so nothing can be
 * added under the receipt and passed off as part of the SOW.
 *
 * :param hex: The full hash.
 * :return: The receipt text, without a trailing newline.
 */
export function receiptBlock(hex) {
  return [
    RECEIPT_MARKER,
    "## Integrity Receipt",
    "",
    `- **${ALGORITHM}:** \`${hex}\``,
    `- **Short code:** \`${shortCode(hex)}\``,
    "",
    "The hash covers everything above the receipt marker. Any edit to that text changes it.",
    "Keep the short code apart from this file (for example in the email that sends it), and",
    "check it at https://scopeguard-scope-desk.vercel.app/ under \"Verify a Locked SOW\".",
    "This is a checksum, not a digital signature.",
  ].join("\n");
}

/** The fewest hex characters of a kept code that verify compares: a whole short code. */
export const MIN_KEPT_CODE_HEX = 12;

/**
 * Verify a sealed SOW: recompute the hash of the text above the marker and compare it with
 * the hash in the receipt and, when given, with the short code the verifier kept.
 *
 * :param documentText: The whole SOW file.
 * :param expectedCode: Optional short code or full hash kept apart from the file.
 * :return: A promise of {ok, status, ...}. status is "intact", "edited", "code_mismatch"
 *   or "no_receipt"; ok is false only when the input is refused.
 */
export async function verifySow(documentText, expectedCode) {
  const text = typeof documentText === "string" ? documentText : "";
  if (!text.trim()) {
    return { ok: false, reason: "Give the SOW text to verify." };
  }
  if (text.length > MAX_SOW_CHARS) {
    return { ok: false, reason: `The SOW is ${text.length} characters; at most ${MAX_SOW_CHARS} are accepted.` };
  }
  const at = text.indexOf(RECEIPT_MARKER);
  if (at === -1) {
    return {
      ok: true,
      status: "no_receipt",
      message: "This text has no ScopeGuard integrity receipt, so it cannot be checked. Ask for the sealed scopeguard-sow.md file.",
    };
  }
  const actual = await sha256Hex(canonicalize(text.slice(0, at)));
  const claimed = /`([0-9a-f]{64})`/i.exec(text.slice(at))?.[1]?.toLowerCase() || null;
  const result = {
    ok: true,
    algorithm: ALGORITHM,
    actualSha256: actual,
    actualShortCode: shortCode(actual),
    receiptSha256: claimed,
  };

  if (claimed !== actual) {
    return {
      ...result,
      status: "edited",
      message: claimed
        ? "The SOW text was changed after it was locked: its hash no longer matches its receipt."
        : "The receipt has no readable hash, so the SOW cannot be confirmed.",
    };
  }
  if (canonicalize(text.slice(at)) !== receiptBlock(actual)) {
    return {
      ...result,
      status: "edited",
      message: "Text was added or changed below the Integrity Receipt. The hash does not cover it, so it is not part of the locked SOW.",
    };
  }

  // People copy codes with or without the dashes, in either case, or the whole hash:
  // compare the hex digits only, as a prefix of the hash, at least a whole short code long.
  const kept = typeof expectedCode === "string" ? expectedCode.toLowerCase().replace(/[^0-9a-f]/g, "") : "";
  if (typeof expectedCode === "string" && expectedCode.trim() && kept.length < MIN_KEPT_CODE_HEX) {
    return {
      ok: false,
      reason: `The code you kept should have at least ${MIN_KEPT_CODE_HEX} hex digits, like 3f9a-1c2e-77b0. Copy the whole short code or the full SHA-256.`,
    };
  }
  if (kept) {
    const matchesKept = kept.length <= actual.length && actual.startsWith(kept);
    if (!matchesKept) {
      return {
        ...result,
        status: "code_mismatch",
        message: "The file matches its own receipt, but not the code you kept: it is not the SOW that was locked with that code.",
      };
    }
    return {
      ...result,
      status: "intact",
      checkedAgainstKeptCode: true,
      message: "Intact: the SOW matches its receipt and the code you kept.",
    };
  }
  return {
    ...result,
    status: "intact",
    checkedAgainstKeptCode: false,
    message: `The SOW matches its own receipt. Compare its short code, ${shortCode(actual)}, with the one you kept: a matching receipt alone does not rule out a file that was edited and resealed.`,
  };
}
