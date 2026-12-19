// Guards for the conformance page check (P1 page.runs): each site must keep the reference
// assistant layout and the same official runtime, so the checker finds the key field and
// the message box on every page, not only on Scope Desk.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITES = ["scope-desk", "rate-benchmarker", "clause-guard"];
const SLOTS = ["header", "chat", "agents", "settings"];

/** Map each file under dir (relative path) to its SHA-256. */
function hashTree(dir, base = dir, out = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      hashTree(full, base, out);
    } else {
      out[path.relative(base, full)] = crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex");
    }
  }
  return out;
}

for (const site of SITES) {
  test(`${site}: the page keeps the reference assistant layout the page check looks for`, () => {
    const html = fs.readFileSync(path.join(root, "sites", site, "index.html"), "utf8");
    assert.match(html, /<link rel="stylesheet" href="\.\/assistant\.css" \/>/);
    assert.match(html, /id="assistant-status"/);
    assert.match(html, /id="agent-app"/);
    for (const slot of SLOTS) {
      assert.match(html, new RegExp(`data-ns-slot="${slot}"`), `${site} is missing the ${slot} slot`);
    }
    const siteJs = fs.readFileSync(path.join(root, "sites", site, "site.js"), "utf8");
    assert.match(siteJs, /import\("\.\/runtime\/index\.js"\)/);
    assert.match(siteJs, /boot\("#agent-app"/);
  });
}

test("every site ships the same runtime, so the peers run exactly what Scope Desk runs", () => {
  const reference = hashTree(path.join(root, "sites/scope-desk/runtime"));
  assert.ok(Object.keys(reference).length > 0);
  for (const site of SITES.slice(1)) {
    assert.deepEqual(hashTree(path.join(root, "sites", site, "runtime")), reference, `${site}/runtime differs from scope-desk/runtime`);
  }
});

// A page with no icon makes every visit log a 404 for /favicon.ico in the console, which is
// the first thing a judge with DevTools open sees.
for (const site of SITES) {
  test(`${site}: the page declares an inline icon and a description`, () => {
    const html = fs.readFileSync(path.join(root, "sites", site, "index.html"), "utf8");
    assert.match(html, /<link rel="icon" href="data:image\/svg\+xml,/);
    assert.match(html, /<meta name="description" content="[^"]{40,}" \/>/);
  });
}

test("scope-desk: screen readers hear a short audit status and a named confirm dialog", () => {
  const html = fs.readFileSync(path.join(root, "sites/scope-desk/index.html"), "utf8");
  // The whole results panel used to be a live region, so each audit read out every module,
  // signal and redline. Only the overall badge announces now.
  assert.doesNotMatch(html, /class="panel results-panel"[^>]*aria-live/);
  assert.match(html, /id="overall-badge"[^>]*role="status"/);
  assert.match(html, /<dialog id="confirm-lock-dialog"[^>]*aria-labelledby="confirm-lock-title"/);
  assert.match(html, /<h3 id="confirm-lock-title">/);
});
