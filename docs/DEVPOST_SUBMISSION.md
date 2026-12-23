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

- **Fairscope Scope Desk (`fairscope_desk`):** Paste any client brief and optional contract text. With **zero API key**, it detects feature modules from 17 (including mobile apps, uploads, search, maps, multi-language, SEO and migrations), flags vague or unscoped briefs, prices a small fix as a small fix, declines to price work that isn't a web or app build (a logo, a video) or that needs a specialist (patient records, a game, smart contracts) or a brief it can't read (not in English), names likely misspellings, adds a risk buffer, and gives fair USD/INR fee bands, a 40/30/30 milestone schedule and plain-English redlines from 17 clause rules.
  - **Check a deal** view, the brief and its audit: a plain verdict and fair fee first, then your own contract marked up with the wording to use instead. The evidence behind every module is there to open, plus the verdict and reason codes an agent gets and the questions that would narrow the price.
  - **Negotiate** view: puts the freelancer's and the client's offers side by side and judges both by the same public rules. **Let two agents settle it** plays the negotiation: each agent knows only its own walk-away price, and both move toward the referee's settlement.
  - **Assistant**, under every view: the official BYOK / Mozilla Otari chat widget, run by three agents. `fairscope_assistant` talks to the visitor, `fairscope_referee` judges offers without being told whose side is asking, and `fairscope_sow` is the only one that can lock a scope. Between them they have 13 typed `website_*` actions: `get_workspace_state`, `set_project_brief`, `run_scope_audit`, `lock_approved_scope` (irreversible), `estimate_scope`, `scan_contract`, `draft_counter_proposal`, `evaluate_offer`, `compare_offers`, `next_offer`, `diff_scope`, `verify_sow` and `replay_result`.
  - **No-key demo:** a visitor with no model key presses **Play the demo**, then **Play the scripted demo**, and watches the assistant's steps: it reads the page, runs the audit, then asks Rate Desk, ContractLens and Counterparty Check, each after a consent card that shows exactly what is sent. It is labelled as scripted: no AI model runs and the wording is fixed, but every tool result is real, from this page's own actions and from each partner's own action bridge on its own origin. Contact details are stripped from the contract text first, and the visitor picks which company Counterparty Check reads.
  - **Counter-proposal**, also in **Check a deal**: a ready-to-send reply with a phased v1 that fits the client's budget, a revised quote and the contract redlines as a diff.
  - **Lock & Export SOW:** an irreversible, confirmation-gated export that seals `fairscope-sow.md` with a SHA-256 integrity receipt and a short code.
  - **After signing** view: paste or upload a sealed SOW and its code to prove it hasn't been edited, then check the client's next request against it: new work is priced and comes with a draft change order.
  - **Scope check as a service:** Scope Desk's bridge shares `estimate_scope`, `scan_contract`, `draft_counter_proposal`, `evaluate_offer`, `compare_offers`, `next_offer`, `diff_scope`, `verify_sow` and `replay_result` with any agentic site, read-only. Results carry stable reason codes, a verdict, questions that would narrow the price, and a fingerprint another agent can replay.
- **Peer 1 — Rate Benchmarker (`fairscope_rates`):** its own chat agent and a shared `get_rate_tiers` action with 2026 Junior/Mid/Senior tiers in USD and INR, hours per feature, buffers and the milestone split. Hourly tiers cite Upwork and Arc rate pages, and the INR default cites the RBI reference rate.
- **Peer 2 — Clause Guard (`fairscope_clauses`):** its own chat agent and shared `get_clause_catalog` and `scan_contract` actions for risky clauses and redlines.
- **Cross-team partner — ContractLens:** another team's independent contract auditor. Scope Desk asks it for a second opinion on clauses, after a consent card, and compares its findings with Fairscope's own.
- **Cross-team partner — Counterparty Check:** another team's public-records desk. Scope Desk sends it only the client's business name, after a consent card; it lists the companies that hold the name, the visitor picks one, and it returns that company's filings with links. It gives no score or verdict, and Fairscope adds none.
- **Reusable Open-Source Package:** `packages/fairscope-rules/` is a zero-dependency ES module engine (scope, clauses, counter-proposal, SOW integrity) plus a forkable JSON rule pack (`rule-packs/default-web-dev.json`).

## Prior Art & How We Differ
We are not the first to tackle scope creep. This project started as "ScopeGuard", but several freelance tools with that name already exist (listed on Product Hunt, Peerlist, Contra and elsewhere), and other Devpost projects use it for unrelated ideas, such as an authorization gateway for AI agents. So we renamed it **Fairscope**, and we steered clear of names that contract-review tools already use, such as BeforeYouSign, SafeToSign, ClauseShield and ScopeProof. This is where Fairscope on the Open Agentic Web is different:

| | Typical scope-creep tools | Fairscope (this project) |
|---|---|---|
| **When it helps** | After signing: is this new client request out of scope? | Before signing: is the brief priced fairly, is the contract safe, and what would both sides call fair? Then after it, against the sealed SOW |
| **How it decides** | An LLM reads your contract and the client's message | A deterministic, tested rule pack; the LLM is optional and only coordinates |
| **Who can use it** | A person in that one app | People, and any Open Agentic Web agent through shared read-only actions (`estimate_scope`, `scan_contract`, `draft_counter_proposal`, `evaluate_offer`, `compare_offers`, `next_offer`, `diff_scope`, `verify_sow`, `replay_result`) |
| **Architecture** | One closed app with its own backend | Three independent sites (desk, rates, clauses), plus a call to another team's site (ContractLens) |
| **Numbers** | Not shown, or not sourced | Rate tiers and hour ranges with an as-of date and cited sources; the visitor can set the USD→INR rate |
| **Data** | Contracts uploaded to a vendor's server | Zero backend: nothing is stored, and no API key is needed for audits |
| **After agreement** | An LLM judges whether a request is in scope | Locked SOWs carry a SHA-256 receipt anyone can verify, and new requests are priced against that sealed text by fixed rules |
| **Reuse** | Closed or paid | MIT-licensed rule engine and a JSON rule pack you can fork for other trades |

In short, the other tools help a freelancer argue about scope after the deal. Fairscope makes a fair, verifiable deal before signing, and it does this as open infrastructure that other agents can call, not as another closed app.

## How We Built It
- **3-Site Independent Cross-Origin Mesh:** Deployed each site (`sites/scope-desk`, `sites/rate-benchmarker`, `sites/clause-guard`) as its own self-contained static root on Vercel with CORS headers (`vercel.json` and `_headers`) for `*.json`, `*.hocon`, `.well-known/*`, and `bridge/*`.
- **Official `cognizant-ai-labs/agentic-web` Runtime:** Bundled the unmodified browser runtime into all 3 sites, generated `*.network.json`, `agent-mcp.json`, `.well-known/*`, and `bridge/*` using `build_network.mjs`, and verified live cross-origin discoverability with `check_partner.mjs`. CI re-runs `check_partner.mjs` from Scope Desk's origin against both outside partners on every push, plays the no-key demo in Chrome against the live partners, and runs the official `check_site.mjs` page check on a local copy of each site.
- **Deterministic Rules Engine:** Pure ES modules + JSON rule pack tested with Node's built-in test runner (`npm test` on Node 22+, run in CI on every push), including 23 realistic briefs and contracts written the way clients send them.
- **Safety & Privacy by Design:** Zero backend database; visitor messages and brief data go only to the LLM provider configured in **AI model settings**. Closed `peer_policy` gates partner calls behind consent cards, and `lock_approved_scope` requires explicit confirmation before exporting.

## Challenges We Faced & Fixes
- **Independent Root Deploys:** Peer sites originally fetched `../../packages/fairscope-rules/` and `../scope-desk/styles.css`, which would 404 on separate HTTPS origins. Bundled local `./rules/` and `./styles.css` in every site while keeping `packages/fairscope-rules/` intact as the reusable package.
- **Runtime Action Contract:** Aligned `sites/scope-desk/site-actions.js` to the official `registerActions` + `execute` export contract expected by `runtime/index.js`, ensuring `website_*` tools and confirmation dialogs work reliably.
- **A biased negotiator:** in our first negotiation rule, whoever moved first gave up more. Now both sides choose from the same two offers each round, and a test runs a grid of offers and limits to check every deal is fair and inside both.
- **Consent Card Contrast:** Adapted `assistant.css` to Fairscope's palette in light and dark mode while preserving readable high-contrast partner consent cards and keyboard focus management.

## What's Next
- Add community-contributed rule packs (UI/UX design sprints, video, AI/data consulting, and regional tax/currency presets), and published sources for per-feature hours.
- Publish `packages/fairscope-rules` to npm (the package and its guide are ready) for deterministic estimation in other Open Agentic Web apps.
- Optional PDF export alongside Markdown SOW downloads.

## Built With
`JavaScript (ES Modules)` · `HTML5` · `CSS3` · `Node.js 22` · `Open Agentic Web Runtime (cognizant-ai-labs/agentic-web)` · `Mozilla Otari / BYOK OpenAI-Compatible APIs` · `Vercel`

---

## 2-Minute Demo Video Script (Self-Narrated, Public YouTube)
*(Target length: ~1:50 — record in your own voice, no AI voiceover. One freelancer's story from start to finish. Record the ContractLens call live with your Otari key: it is the clearest proof of the open agentic web idea.)*

- **0:00–0:15 (The lowball brief):**
  > "Meet Asha, a freelance developer. A client wants a simple app just like the big online stores, with checkout, an AI chatbot and admin, done this week, for $800, paid after launch, with unlimited revisions. Say yes and she loses money. Say no and she loses the client. Here's what Fairscope does instead."
- **0:15–0:35 (Check a deal: the audit, no key):**
  > *Open `https://fairscope-scope-desk.vercel.app`, click **Risky brief**. Point at the verdict and the fair fee, then click **Unlimited Revisions** under "What to change" to jump to the marked-up contract.*
  > "With no API key, Fairscope finds every feature in the brief and prices it in hours, dollars and rupees. $800 is far below a fair fee. It flags the rush, the pay-at-the-end terms and five risky clauses, and marks up the contract itself, with the wording to use instead."
- **0:35–1:02 (Negotiate: two agents, one deal):**
  > *Click **Clean brief**, open **Negotiate**, click **Try an example**, and point at the rounds.*
  > "Now the client's agent sits across the table. Each agent knows only its own walk-away price. A neutral referee scores both offers by the same public rules, and they move until they meet at a fair price, with the unfair clauses on both sides rewritten. Run it again and you get the same answer, because no AI decides what's fair."
- **1:02–1:22 (Assistant: a second opinion from another team's site):**
  > *Scroll to the **Assistant**, ask for a second opinion on the contract from ContractLens, accept the consent card, and show its answer.*
  > "Before she signs, Asha asks the assistant for a second opinion. It calls a contract auditor built by another team, on another website, but only after she agrees on this card. That's the open agentic web: independent sites working together, with the visitor in charge."
- **1:22–1:45 (After signing: the sealed SOW and the next request):**
  > *Click **Lock & export SOW** in **Check a deal** and confirm. **After signing** opens: type "Can you also add an AI chatbot?" and click **Check the request**.*
  > "She locks the scope, and the SOW is sealed, so any later edit shows. A week on, the client wants one more thing. Fairscope checks it against the sealed SOW, prices only the new work, and writes the change order."
- **1:45–1:52 (Wrap):**
  > *Show the GitHub repo's `packages/fairscope-rules/` folder.*
  > "The rules engine is open source, and any agentic site can call it. Links are in the description."

*(Show no other company's logo or name on screen: leave the demo's business name field empty. ContractLens is another entrant's project, so ask its author before you record it, or say "another team's contract auditor" and crop its name.)*

---

## Pre-Submit Checklist
- [ ] Run visual smoke test on all 3 live URLs (in progress)
- [ ] Redeploy all 3 Vercel sites from the latest `main`, then run `check_site.mjs` on each live URL (needs Google Chrome and `CONFORMANCE_OTARI_API_KEY`). Say that all three pass, in the video or on Devpost, only once those three runs pass.
- [ ] Check that the latest CI run on `main` is green, including the `partners` job (ContractLens and Counterparty Check still accept Scope Desk's calls, and the no-key demo still plays against them).
- [ ] Capture 4–5 screenshots, with no other company's name or logo in them:
  1. Risky brief: the verdict, the fair fee and "What to change"; or the marked-up contract
  2. Clean brief + the Lock & export SOW confirmation
  3. **Negotiate**, two agents settling a price round by round
  4. The live BYOK / Mozilla Otari chat widget with a cross-origin consent card
  5. **After signing**, a change order priced against the sealed SOW
- [ ] Upload under-2:00 **Public** self-narrated YouTube demo
- [ ] *(Optional)* Open a pull request adding Fairscope to `agentic_websites.md` in cognizant-ai-labs/agentic-web, using the entry drafted in `docs/AGENTIC_WEBSITES_ENTRY.md`
- [ ] Submit at https://cognizant-agenticweb.devpost.com/ (deadline: **Jan 11, 2027, 9:30 PM IST**)
- [ ] *(If using Mozilla Otari)* Add your Otari account email + 1–2 sentences of feedback on the Devpost form
