# Devpost Submission — ScopeGuard

## Project Title
**ScopeGuard — Open Agentic Web Freelance Scope & Contract Mesh**

## Tagline
A 3-site Open Agentic Web mesh and zero-dependency rules engine that stops freelance scope creep, lowball budgets, and predatory contracts before you sign.

## Live Demo URLs & Repository
- **Scope Desk (`scopeguard_desk`):** https://scopeguard-scope-desk.vercel.app
- **Peer 1 — Rate Benchmarker (`scopeguard_rates`):** https://scopeguard-rate-benchmarker.vercel.app
- **Peer 2 — Clause Guard (`scopeguard_clauses`):** https://scopeguard-clause-guard.vercel.app
- **Partner — ContractLens** (another team's site, by Peng Zou): https://zoupeng-ai.github.io/contractlens/ — Scope Desk asks it for an independent second opinion on contract clauses, after a consent card.
- **GitHub Repository (MIT):** https://github.com/MMurareelal/scopeguard-agentic-web
- **Hackathon Submission Page:** https://cognizant-agenticweb.devpost.com/

---

## Inspiration
Freelancers and solo developers lose thousands of dollars every year to vague project briefs, unlimited revision traps, premature IP transfer, and Net 90 payment terms. General AI chatbots can comment on a brief, but they hallucinate hours/rates and trap logic inside a proprietary backend.

On the **Open Agentic Web**, pricing benchmarks, contract redlines, and project scoping can live as **three independent, auditable, zero-backend websites** running directly in the visitor's browser—with deterministic math first and explicit user consent before any cross-origin agent call or irreversible action.

## What It Does
- **ScopeGuard Scope Desk (`scopeguard_desk`):** Paste any client brief and optional contract text. Immediately computes detected feature modules, risk-buffered hours, fair USD/INR fee bands, a 40/30/30 milestone schedule, and plain-English clause redlines—with **zero API key required**.
  - Exposes 4 typed `website_*` actions via `site-actions.js` (`registerActions` + `execute`):
    - `get_workspace_state` (`read`)
    - `set_project_brief` (`write`)
    - `run_scope_audit` (`read`)
    - `lock_approved_scope` (`irreversible` — confirmation-gated Markdown SOW export to `scopeguard-sow.md`)
  - Mounts the live official **Open Agentic Web BYOK / Mozilla Otari chat widget** (`site.js` + `assistant.css` + `runtime/index.js`) with an in-browser **AI model settings** panel and high-contrast cross-origin consent cards.
- **Peer 1 — Rate Benchmarker (`scopeguard_rates`):** Closed leaf agentic site publishing 2026 web/full-stack hourly tiers (Junior/Mid/Senior, USD/INR) and baseline module hour ranges.
- **Peer 2 — Clause Guard (`scopeguard_clauses`):** Closed leaf agentic site cataloging predatory contract clauses and plain-English redlines.
- **Cross-team partner — ContractLens:** Scope Desk calls another team's independent, deterministic contract auditor (18 rules, shared read-only through its bridge) for a second opinion, so the mesh is not only our own sites.
- **Reusable Open-Source Package:** `packages/scopeguard-rules/` is a zero-dependency ES module engine (`scope-rules.js`, `clause-rules.js`) plus forkable JSON rule pack (`rule-packs/default-web-dev.json`) anyone can adapt for mobile, design, video, or agency scoping.

## How We Built It
- **3-Site Independent Cross-Origin Mesh:** Deployed each site (`sites/scope-desk`, `sites/rate-benchmarker`, `sites/clause-guard`) as its own self-contained static root on Vercel with CORS headers (`vercel.json` and `_headers`) for `*.json`, `*.hocon`, `.well-known/*`, and `bridge/*`.
- **Official `cognizant-ai-labs/agentic-web` Runtime:** Bundled the unmodified browser runtime into all 3 sites, generated `*.network.json`, `agent-mcp.json`, `.well-known/*`, and `bridge/*` using `build_network.mjs`, and verified live cross-origin discoverability with `check_partner.mjs` (all 3 origins return **`OK`** / HTTP `200`).
- **Deterministic Rules Engine:** Pure ES modules + JSON rule pack tested with Node's built-in test runner (`npm test` on Node 22+, run in CI on every push).
- **Safety & Privacy by Design:** Zero backend database; visitor messages and brief data go only to the LLM provider configured in **AI model settings**. Closed `peer_policy` gates partner calls behind consent cards, and `lock_approved_scope` requires explicit confirmation before exporting.

## Challenges We Faced & Fixes
- **Independent Root Deploys:** Peer sites originally fetched `../../packages/scopeguard-rules/` and `../scope-desk/styles.css`, which would 404 on separate HTTPS origins. Bundled local `./rules/` and `./styles.css` in every site while keeping `packages/scopeguard-rules/` intact as the reusable package.
- **Runtime Action Contract:** Aligned `sites/scope-desk/site-actions.js` to the official `registerActions` + `execute` export contract expected by `runtime/index.js`, ensuring `website_*` tools and confirmation dialogs work reliably.
- **Dark-Theme Consent Contrast:** Adapted `assistant.css` for ScopeGuard's dark palette while preserving readable high-contrast partner consent cards and keyboard focus management.

## What's Next
- Add community-contributed rule packs (mobile apps, UI/UX design sprints, AI/data consulting, and regional tax/currency presets).
- Publish `packages/scopeguard-rules` to npm for plug-and-play deterministic estimation in other Open Agentic Web apps.
- Optional PDF export alongside Markdown SOW downloads.

## Built With
`JavaScript (ES Modules)` · `HTML5` · `CSS3` · `Node.js 22` · `Open Agentic Web Runtime (cognizant-ai-labs/agentic-web)` · `Mozilla Otari / BYOK OpenAI-Compatible APIs` · `Vercel`

---

## 2-Minute Demo Video Script (Self-Narrated, Public YouTube)
*(Target length: ~1:50 — record in your own voice, no AI voiceover)*

- **0:00–0:15 (Hook & Problem):**
  > "Freelancers lose money every year to vague briefs, lowball budgets, and predatory contract clauses. I built **ScopeGuard** for the Open Agentic Web Challenge—a 3-site, browser-native mesh that catches scope creep and bad clauses before you sign."
- **0:15–0:45 (Zero-Key Deterministic Audit — Risky Brief):**
  > *Show `https://scopeguard-scope-desk.vercel.app`.*
  > "Everything works instantly with zero API key. Here's **Load Risky Brief**: ScopeGuard detects the feature modules, applies a scope-creep risk buffer, flags the $800 budget against the fair USD/INR band, shows a 40/30/30 milestone schedule, and highlights plain-English contract redlines."
- **0:45–1:10 (Clean Brief & Confirmation-Gated SOW):**
  > *Click **Load Clean Brief** → click **Lock & Export SOW** → show the confirmation dialog → click **Lock & Download Markdown SOW**.*
  > "Loading a clean brief drops the risk score to LOW. Locking the Statement of Work is modeled as an irreversible action—so ScopeGuard opens an explicit confirmation dialog before downloading `scopeguard-sow.md`."
- **1:10–1:38 (Live Open Agentic Web Chat + Cross-Origin Peers):**
  > *Scroll to **3. Open Agentic Assistant**, expand **AI model settings** (BYOK / Mozilla Otari), then click open **Peer 1: Rate Desk** and **Peer 2: Clause Guard**.*
  > "Below, the official Open Agentic Web runtime mounts right into the page with BYOK and Mozilla Otari settings. Under a closed `peer_policy`, `scopeguard_desk` coordinates with two independent HTTPS peer sites—**Rate Benchmarker** and **Clause Guard**—and asks the visitor on a consent card before calling either partner."
- **1:38–1:50 (Verification & Open Source Wrap):**
  > *Flash `check_partner.mjs` `OK` output or the GitHub repo `packages/scopeguard-rules/` folder.*
  > "All three sites pass the official `check_site.mjs` conformance check, and each shares read-only actions any agent site can call. The MIT-licensed rules engine is forkable for any freelance discipline—links are in the description."

---

## Pre-Submit Checklist
- [ ] Run visual smoke test on all 3 live URLs (in progress)
- [ ] Redeploy all 3 Vercel sites from the latest `main`, then run `check_site.mjs` on each live URL (needs Google Chrome and `CONFORMANCE_OTARI_API_KEY`). The video line "All three sites pass the official `check_site.mjs` conformance check" holds only once those three runs pass.
- [ ] Capture 2–3 screenshots:
  1. Risky Brief KPI cards + redline cards
  2. Clean Brief + Lock & Export SOW confirmation modal
  3. Section 3 live BYOK / Mozilla Otari chat widget with **AI model settings** expanded (or a live cross-origin consent card)
- [ ] Upload under-2:00 **Public** self-narrated YouTube demo
- [ ] Submit at https://cognizant-agenticweb.devpost.com/ (deadline: **Jan 11, 2027, 9:30 PM IST**)
- [ ] *(If using Mozilla Otari)* Add your Otari account email + 1–2 sentences of feedback on the Devpost form
