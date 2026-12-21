# Devpost Submission — Fairscope

## Project Title
**Fairscope — Open Agentic Web Freelance Scope & Contract Mesh**

## Tagline
A 3-site Open Agentic Web mesh and zero-dependency rules engine that stops freelance scope creep, lowball budgets, and predatory contracts before you sign.

## Live Demo URLs & Repository
- **Scope Desk (`fairscope_desk`):** https://fairscope-scope-desk.vercel.app
- **Peer 1 — Rate Benchmarker (`fairscope_rates`):** https://fairscope-rate-benchmarker.vercel.app
- **Peer 2 — Clause Guard (`fairscope_clauses`):** https://fairscope-clause-guard.vercel.app
- **Partner — ContractLens** (another team's site, by Peng Zou): https://zoupeng-ai.github.io/contractlens/ — Scope Desk asks it for an independent second opinion on contract clauses, after a consent card.
- **Partner — Counterparty Check** (another team's site): https://foxapis.com/agentic/ — Scope Desk asks it what public records are filed under the client's business name, after a consent card.
- **GitHub Repository (MIT):** https://github.com/MMurareelal/fairscope-agentic-web
- **Hackathon Submission Page:** https://cognizant-agenticweb.devpost.com/

---

## Inspiration
Freelancers and solo developers lose thousands of dollars every year to vague project briefs, unlimited revision traps, premature IP transfer, and Net 90 payment terms. General AI chatbots can comment on a brief, but they hallucinate hours/rates and trap logic inside a proprietary backend.

On the **Open Agentic Web**, pricing benchmarks, contract redlines, and project scoping can live as **three independent, auditable, zero-backend websites** running directly in the visitor's browser—with deterministic math first and explicit user consent before any cross-origin agent call or irreversible action.

## What It Does
Fairscope's edge is **scope and pricing**: it turns a messy client brief into hours, a fair fee band and a phased offer the freelancer can send. Contract review backs that up. Two sites run by other teams fill the gaps: ContractLens gives a second opinion on the clauses, and Counterparty Check lists the public records filed under the client's business name before the freelancer signs.

- **Fairscope Scope Desk (`fairscope_desk`):** Paste any client brief and optional contract text. With **zero API key**, it detects feature modules from 17 (including mobile apps, uploads, search, maps, multi-language, SEO and migrations), flags vague or unscoped briefs, declines to price work that isn't a web or app build (a logo, a video) or a brief it can't read (not in English), names likely misspellings, adds a risk buffer, and gives fair USD/INR fee bands, a 40/30/30 milestone schedule and plain-English redlines from 15 clause rules.
  - **1. Project Brief & Terms** and **2. Audit Results:** the deterministic audit, with the evidence behind every module and risk, plus the verdict and reason codes an agent gets and the questions that would narrow the price.
  - **3. Open Agentic Assistant:** the official BYOK / Mozilla Otari chat widget, with 11 typed `website_*` actions: `get_workspace_state`, `set_project_brief`, `run_scope_audit`, `lock_approved_scope` (irreversible), `estimate_scope`, `scan_contract`, `draft_counter_proposal`, `evaluate_offer`, `compare_offers`, `verify_sow` and `replay_result`.
  - **No-key demo:** a visitor with no model key presses **Play the scripted demo** and watches the assistant's steps: it reads the page, runs the audit, then asks Rate Desk, ContractLens and Counterparty Check, each after a consent card that shows exactly what is sent. It is labelled as scripted: no AI model runs and the wording is fixed, but every tool result is real, from this page's own actions and from each partner's own action bridge on its own origin. Contact details are stripped from the contract text first, and the visitor picks which company Counterparty Check reads.
  - **4. Counter-Proposal:** a ready-to-send reply with a phased v1 that fits the client's budget, a revised quote and the contract redlines as a diff.
  - **Lock & Export SOW:** an irreversible, confirmation-gated export that seals `fairscope-sow.md` with a SHA-256 integrity receipt and a short code.
  - **5. Verify a Locked SOW:** paste or upload a sealed SOW and its code to prove it hasn't been edited.
  - **6. Referee a Deal:** puts the freelancer's and the client's offers side by side and proposes one settlement, judged by the same public rules for both sides.
  - **Scope check as a service:** Scope Desk's bridge shares `estimate_scope`, `scan_contract`, `draft_counter_proposal`, `evaluate_offer`, `compare_offers`, `verify_sow` and `replay_result` with any agentic site, read-only. Results carry stable reason codes, a verdict, questions that would narrow the price, and a fingerprint another agent can replay.
- **Peer 1 — Rate Benchmarker (`fairscope_rates`):** its own chat agent and a shared `get_rate_tiers` action with 2026 Junior/Mid/Senior tiers in USD and INR, hours per feature, buffers and the milestone split. Hourly tiers cite Upwork and Arc rate pages, and the INR default cites the RBI reference rate.
- **Peer 2 — Clause Guard (`fairscope_clauses`):** its own chat agent and shared `get_clause_catalog` and `scan_contract` actions for risky clauses and redlines.
- **Cross-team partner — ContractLens:** another team's independent contract auditor. Scope Desk asks it for a second opinion on clauses, after a consent card, and compares its findings with Fairscope's own.
- **Cross-team partner — Counterparty Check:** another team's public-records desk. Scope Desk sends it only the client's business name, after a consent card; it lists the companies that hold the name, the visitor picks one, and it returns that company's filings with links. It gives no score or verdict, and Fairscope adds none.
- **Reusable Open-Source Package:** `packages/fairscope-rules/` is a zero-dependency ES module engine (scope, clauses, counter-proposal, SOW integrity) plus a forkable JSON rule pack (`rule-packs/default-web-dev.json`).

## Prior Art & How We Differ
We are not the first to tackle scope creep. This project started as "ScopeGuard", but several freelance tools with that name already exist (listed on Product Hunt, Peerlist, Contra and elsewhere), and other Devpost projects use it for unrelated ideas, such as an authorization gateway for AI agents. So we renamed it **Fairscope**, and we steered clear of names that contract-review tools already use, such as BeforeYouSign, SafeToSign, ClauseShield and ScopeProof. This is where Fairscope on the Open Agentic Web is different:

| | Typical scope-creep tools | Fairscope (this project) |
|---|---|---|
| **When it helps** | After signing: is this new client request out of scope? | Before signing: is the brief priced fairly, and is the contract safe to sign? |
| **How it decides** | An LLM reads your contract and the client's message | A deterministic, tested rule pack; the LLM is optional and only coordinates |
| **Who can use it** | A person in that one app | People, and any Open Agentic Web agent through shared read-only actions (`estimate_scope`, `scan_contract`, `draft_counter_proposal`, `evaluate_offer`, `compare_offers`, `verify_sow`, `replay_result`) |
| **Architecture** | One closed app with its own backend | Three independent sites (desk, rates, clauses), plus a call to another team's site (ContractLens) |
| **Numbers** | Not shown, or not sourced | Rate tiers and hour ranges with an as-of date and cited sources; the visitor can set the USD→INR rate |
| **Data** | Contracts uploaded to a vendor's server | Zero backend: nothing is stored, and no API key is needed for audits |
| **After agreement** | Tracks change requests | Locked SOWs carry a SHA-256 receipt that anyone can verify later for tampering |
| **Reuse** | Closed or paid | MIT-licensed rule engine and a JSON rule pack you can fork for other trades |

In short, the other tools help a freelancer argue about scope after the deal. Fairscope makes a fair, verifiable deal before signing, and it does this as open infrastructure that other agents can call, not as another closed app.

## How We Built It
- **3-Site Independent Cross-Origin Mesh:** Deployed each site (`sites/scope-desk`, `sites/rate-benchmarker`, `sites/clause-guard`) as its own self-contained static root on Vercel with CORS headers (`vercel.json` and `_headers`) for `*.json`, `*.hocon`, `.well-known/*`, and `bridge/*`.
- **Official `cognizant-ai-labs/agentic-web` Runtime:** Bundled the unmodified browser runtime into all 3 sites, generated `*.network.json`, `agent-mcp.json`, `.well-known/*`, and `bridge/*` using `build_network.mjs`, and verified live cross-origin discoverability with `check_partner.mjs`. CI re-runs `check_partner.mjs` from Scope Desk's origin against both outside partners on every push, plays the no-key demo in Chrome against the live partners, and runs the official `check_site.mjs` page check on a local copy of Scope Desk.
- **Deterministic Rules Engine:** Pure ES modules + JSON rule pack tested with Node's built-in test runner (`npm test` on Node 22+, run in CI on every push), including 23 realistic briefs and contracts written the way clients send them.
- **Safety & Privacy by Design:** Zero backend database; visitor messages and brief data go only to the LLM provider configured in **AI model settings**. Closed `peer_policy` gates partner calls behind consent cards, and `lock_approved_scope` requires explicit confirmation before exporting.

## Challenges We Faced & Fixes
- **Independent Root Deploys:** Peer sites originally fetched `../../packages/fairscope-rules/` and `../scope-desk/styles.css`, which would 404 on separate HTTPS origins. Bundled local `./rules/` and `./styles.css` in every site while keeping `packages/fairscope-rules/` intact as the reusable package.
- **Runtime Action Contract:** Aligned `sites/scope-desk/site-actions.js` to the official `registerActions` + `execute` export contract expected by `runtime/index.js`, ensuring `website_*` tools and confirmation dialogs work reliably.
- **Dark-Theme Consent Contrast:** Adapted `assistant.css` for Fairscope's dark palette while preserving readable high-contrast partner consent cards and keyboard focus management.

## What's Next
- Add community-contributed rule packs (UI/UX design sprints, video, AI/data consulting, and regional tax/currency presets), and published sources for per-feature hours.
- Publish `packages/fairscope-rules` to npm for plug-and-play deterministic estimation in other Open Agentic Web apps.
- Optional PDF export alongside Markdown SOW downloads.

## Built With
`JavaScript (ES Modules)` · `HTML5` · `CSS3` · `Node.js 22` · `Open Agentic Web Runtime (cognizant-ai-labs/agentic-web)` · `Mozilla Otari / BYOK OpenAI-Compatible APIs` · `Vercel`

---

## 2-Minute Demo Video Script (Self-Narrated, Public YouTube)
*(Target length: ~1:50 — record in your own voice, no AI voiceover. One freelancer's story from start to finish. Record the ContractLens call live with your Otari key: it is the clearest proof of the open agentic web idea.)*

- **0:00–0:15 (The lowball brief):**
  > "Meet Asha, a freelance developer. A client wants 'a simple app just like Amazon', with checkout, an AI chatbot and admin, done this week, for $800, paid after launch, with unlimited revisions. Most freelancers either say yes and lose money, or say no and lose the client. Here's what Fairscope does instead."
- **0:15–0:40 (1 & 2: The audit, no key):**
  > *Open `https://fairscope-scope-desk.vercel.app`, click **Load Risky Brief**, then **Run Deterministic Audit**.*
  > "With no API key, Fairscope finds every feature in the brief, prices it in hours and in dollars and rupees, and shows Asha that $800 is far below a fair fee. It flags the rush, the pay-at-the-end terms and five risky clauses, each with a plain-English redline."
- **0:40–1:00 (3: The counter-proposal):**
  > *Scroll to **3. Counter-Proposal**, click **Draft Counter-Proposal**.*
  > "Asha doesn't have to walk away. Fairscope drafts her reply: a smaller first phase she can actually deliver, a revised quote for it and for the rest, and the contract changes as a diff, ready to send."
- **1:00–1:20 (Sealed SOW & 4: Verify):**
  > *Click **Lock & Export SOW** → confirmation dialog → **Lock & Download Sealed SOW**, then paste the file and code into **4. Verify a Locked SOW**.*
  > "When the client agrees, Asha locks the scope. That can't be undone, so the browser asks first. The SOW is sealed with a SHA-256 receipt, so if anyone edits it later, the check fails."
- **1:20–1:42 (6: A second opinion from another team's site):**
  > *Scroll to **6. Open Agentic Assistant**, ask it to get a second opinion on the contract from ContractLens, accept the consent card, and show its answer.*
  > "Before she signs, Asha asks the assistant for a second opinion. It calls ContractLens, a contract auditor built by another team on another website, but only after she agrees on this consent card. That's the open agentic web: independent sites working together, with the visitor in charge."
- **1:42–1:50 (Wrap):**
  > *Flash the GitHub repo `packages/fairscope-rules/` folder.*
  > "Fairscope's rules engine is open source, and any agentic site can call its scope check. Links are in the description."

---

## Pre-Submit Checklist
- [ ] Run visual smoke test on all 3 live URLs (in progress)
- [ ] Redeploy all 3 Vercel sites from the latest `main`, then run `check_site.mjs` on each live URL (needs Google Chrome and `CONFORMANCE_OTARI_API_KEY`). Say that all three pass, in the video or on Devpost, only once those three runs pass.
- [ ] Check that the latest CI run on `main` is green, including the `partners` job (ContractLens and Counterparty Check still accept Scope Desk's calls, and the no-key demo still plays against them).
- [ ] Capture 3–4 screenshots:
  1. Risky Brief KPI cards + redline cards
  2. Clean Brief + Lock & Export SOW confirmation modal
  3. Section 3 counter-proposal with its phased v1 and redline diff
  4. Section 5 live BYOK / Mozilla Otari chat widget with **AI model settings** expanded (or a live cross-origin consent card)
- [ ] Upload under-2:00 **Public** self-narrated YouTube demo
- [ ] *(Optional)* Open a pull request adding Fairscope to `agentic_websites.md` in cognizant-ai-labs/agentic-web, using the entry drafted in `docs/AGENTIC_WEBSITES_ENTRY.md`
- [ ] Submit at https://cognizant-agenticweb.devpost.com/ (deadline: **Jan 11, 2027, 9:30 PM IST**)
- [ ] *(If using Mozilla Otari)* Add your Otari account email + 1–2 sentences of feedback on the Devpost form
