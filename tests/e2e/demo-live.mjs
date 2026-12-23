// Plays Scope Desk's no-key demo in a real Chrome against the live partner sites: Rate Desk,
// ContractLens and Counterparty Check. It serves sites/scope-desk on 127.0.0.1, presses
// Play, presses Allow on each consent card, picks the first company Counterparty Check
// lists, and checks that each partner's real answer reached the summary.
//
// It reaches the internet and needs Chrome and playwright-core, so npm test doesn't run it.
// CI runs it in the "partners" job:
//   npm install --no-save playwright-core && node tests/e2e/demo-live.mjs
// Intel is a Counterparty Check saved example, so the run uses none of its free checks.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../sites/scope-desk");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".hocon": "text/plain" };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  let file = path.normalize(path.join(root, decodeURIComponent(url.pathname)));
  if (!file.startsWith(root)) return res.writeHead(403).end();
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({ channel: "chrome" });
let failed = false;
try {
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.log(`page error: ${error.message}`));
  await page.goto(base);
  await page.click("#demo-open");
  await page.waitForSelector("#demo-play");
  // The page loads the risky preset on its own; wait until its audit ran.
  await page.waitForFunction(() => window.FairscopeApp && document.querySelector("#contract-text").value.length > 0);
  await page.fill("#demo-client", "Intel");
  await page.click("#demo-play");
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (await page.locator(".demo-step--summary").count()) break;
    const allow = page.locator("#demo-log button:not([disabled])", { hasText: /^Allow$/ });
    if (await allow.count()) await allow.first().click();
    const choice = page.locator("#demo-log button.demo-choice:not([disabled])");
    if (await choice.count()) await choice.first().click();
    await page.waitForTimeout(500);
  }
  const steps = await page.locator("#demo-log > li").allInnerTexts();
  for (const step of steps) console.log(`- ${step.replace(/\s+/g, " ").slice(0, 400)}`);
  const summary = steps.find((s) => s.startsWith("Summary")) || "";
  for (const [what, pattern] of [
    ["the page's audit", /fair fee of \$[\d,]+–\$[\d,]+/],
    ["Rate Desk's real tiers", /Rate Desk publishes \$\d+–\$\d+\/hr/],
    ["ContractLens's real audit", /ContractLens scores the contract \d+\/100/],
    ["Counterparty Check's real records", /Counterparty Check lists the public records tied to/],
  ]) {
    if (pattern.test(summary)) console.log(`OK: ${what}`);
    else {
      failed = true;
      console.log(`FAILED: the summary lacks ${what}`);
    }
  }
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
