# Fairscope — Open Agentic Web Freelance Scope & Contract Mesh

**Fairscope** is a 3-site, zero-backend **Open Agentic Web** ecosystem and reusable deterministic rules engine built for the **Cognizant Open Agentic Web Challenge (2026–27)**.

It helps solo developers, freelancers, and clients catch **scope creep, under-priced budgets, and predatory contract clauses** *before* signing — running 100% in the browser with zero API key required for deterministic audits, and BYOK / Mozilla Otari support for conversational multi-agent coordination.

## Live Demo URLs

- **Scope Desk (`fairscope_desk`):** https://fairscope-scope-desk.vercel.app
- **Peer 1 — Rate Benchmarker (`fairscope_rates`):** https://fairscope-rate-benchmarker.vercel.app
- **Peer 2 — Clause Guard (`fairscope_clauses`):** https://fairscope-clause-guard.vercel.app
- **Partner — ContractLens** (another team's site, by Peng Zou): https://zoupeng-ai.github.io/contractlens/ — Scope Desk asks it for an independent second opinion on contract clauses, after a consent card.
- **Partner — Counterparty Check** (another team's site): https://foxapis.com/agentic/ — Scope Desk asks it what public records are filed under the client's business name, after a consent card. It sends only the business name, lets the visitor pick the company, and adds no verdict.

## No-key demo

Visitors with no model key can press **Play the demo** at the top of Scope Desk, then **Play the scripted demo**. It is labelled as scripted: no AI model runs, and the steps and wording are fixed in `sites/scope-desk/demo-script.js`. Every tool result is real. The page's reads (`get_workspace_state`, `run_scope_audit`) run through `site-actions.js`, the same code as the assistant's `website_*` tools. Each partner's read (`get_rate_tiers` on Rate Desk, `audit_clause_text` on ContractLens, `check_company` and `check_chosen_company` on Counterparty Check) goes to that partner's own action bridge on its own origin through the official runtime's `ActionBridgeClient`, after a consent card that shows exactly what is sent. The demo checks each action is a read the partner shares with this site, strips emails, phone numbers, card and bank numbers and tax IDs from the contract text, and lets the visitor pick which company Counterparty Check reads. With a key, the live assistant does the same work and chooses the steps itself.

## Repository Layout

- `packages/fairscope-rules/` — Zero-dependency, reusable ES module engine, ready to publish to npm (see its README) (`scope-rules.js`, `clause-rules.js`, `result-codes.js`, `fingerprint.js`, `referee.js`, `negotiation.js`, `change-request.js`, `privacy-guard.js`) + forkable JSON rule pack (`rule-packs/default-web-dev.json`) + the result schema (`result-v1.schema.json`).
- `packages/fairscope-design/` — Shared design system (`fairscope.css`, `assistant.css`, `styleguide.html`); each site serves identical copies. See its README.
- `packages/fairscope-mcp/` — Local, read-only MCP server that gives Claude Code, Claude Desktop, Cursor and other MCP clients the same checks. See its README.
- `sites/scope-desk/` — Main site (`fairscope_desk`): interactive brief/contract workspace, `website_*` actions (`site-actions.js`), confirmation-gated irreversible SOW export, and peer links.
- `sites/rate-benchmarker/` — Peer 1 (`fairscope_rates`): closed leaf benchmark desk publishing 2026 USD/INR rate tiers and module hour ranges.
- `sites/clause-guard/` — Peer 2 (`fairscope_clauses`): closed leaf contract-risk desk with plain-English redlines.
- `tests/` — Automated Node.js 22+ tests for the rules engine, site actions, counter-proposal, benchmarks, SOW integrity, partner consent cards and the no-key demo (`npm test`). `tests/e2e/demo-live.mjs` plays the demo in Chrome against the live partners (CI runs it). `tests/fixtures/` holds shared test data (briefs, contracts, budgets, offers and SOWs, each with its expected result) that `tests/fixtures.test.mjs` runs through the engine and the shared actions, and `docs/TEST_SCRIPTS.md` has the manual test scripts for the live sites and the pre-submission checklist.
- `docs/DEVPOST_SUBMISSION.md` — Draft Devpost write-up and sub-2-minute video narration script.
- `docs/AGENTIC_WEBSITES_ENTRY.md` — Draft rows for the community `agentic_websites.md` list.
- `vercel.json` & `_headers` — Pre-configured `Access-Control-Allow-Origin: *` headers for public agent files.

## Quick Start (Local Testing)

Requires **Node.js 22+**.

1. **Run unit tests right away:**
   ```bash
   npm test
   ```

2. **Copy the unmodified official browser runtime** from `cognizant-ai-labs/agentic-web`, at the commit CI pins (`a54a1e4`), so your copy matches what CI checks:
   ```bash
   git clone https://github.com/cognizant-ai-labs/agentic-web ../agentic-web
   git -C ../agentic-web checkout a54a1e499ad0f8166752795cb13210b87b4eb0e9
   for site in scope-desk rate-benchmarker clause-guard; do
     rm -rf "sites/$site/runtime"
     cp -R ../agentic-web/skills/agentify-website/runtime "sites/$site/runtime"
   done
   ```

3. **Build & verify all 3 agent networks** with the official checker:
   ```bash
   node ../agentic-web/skills/agentify-website/scripts/build_network.mjs sites/scope-desk/fairscope_desk.hocon --manifest sites/scope-desk/agent-manifest.json
   node ../agentic-web/skills/agentify-website/scripts/build_network.mjs sites/rate-benchmarker/fairscope_rates.hocon --manifest sites/rate-benchmarker/agent-manifest.json
   node ../agentic-web/skills/agentify-website/scripts/build_network.mjs sites/clause-guard/fairscope_clauses.hocon --manifest sites/clause-guard/agent-manifest.json
   ```

4. **Serve all 3 sites locally on distinct host names** (keeps key cookies isolated per official linking guide):
   ```bash
   node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs sites/scope-desk --port 8080 --open-as 127.0.0.1
   node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs sites/rate-benchmarker --port 8081 --open-as localhost
   node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs sites/clause-guard --port 8082 --open-as 127.0.0.1
   ```

5. **Production origins:** `sites/scope-desk/agent-manifest.json` and `sites/scope-desk/fairscope_desk.hocon` already point at the live Vercel peers (`https://fairscope-rate-benchmarker.vercel.app` and `https://fairscope-clause-guard.vercel.app`). If you fork the repo, swap in your own HTTPS origins, rebuild with `build_network.mjs`, and verify each peer with `check_partner.mjs`.

6. **Run the official conformance check** on each site (add `CONFORMANCE_OTARI_API_KEY=<key>` to include the one real model request):
   ```bash
   node ../agentic-web/conformance/check_site.mjs http://127.0.0.1:8080/ --local-site
   node ../agentic-web/conformance/check_site.mjs http://127.0.0.1:8081/ --local-site
   node ../agentic-web/conformance/check_site.mjs http://127.0.0.1:8082/ --local-site
   ```

CI (`.github/workflows/ci.yml`) runs `npm test`, checks each site's copies of `packages/`, checks each site's `runtime/` against the pinned official runtime, and runs `build_network.mjs --check` on every push. Its `partners` job runs `check_partner.mjs` from Scope Desk's origin against ContractLens and Counterparty Check and plays the no-key demo against them in Chrome; its `conformance` job runs `check_site.mjs` on a local copy of each site (no key, so the real model request is skipped).

## Where the numbers come from

`packages/fairscope-rules/rule-packs/default-web-dev.json` has a `provenance` block. For the hourly rates, the feature hours and the USD→INR rate it records when they were set (`asOf`), how (`basis`), and their `sources`, each `{ "title", "url", "accessed" }`. The pages show it, and any section with no sources is labelled an estimate. To cite a source, add it there and run `npm run sync` to copy it into each site's `rules/` (the tests check the copies). Scope Desk also takes the visitor's own USD→INR rate.

## Use Fairscope from your own agent site

Each site shares read-only actions through its action bridge with every agent site (`callerOrigins: ["*"]`). They run the public rule pack on the text you send, store nothing, and return nothing about other visitors. Add a site's network URL to your agent's `tools` and `allowed_peers`, and its assistant can call:

| Site | Network URL | Shared reads |
|---|---|---|
| Scope Desk | `https://fairscope-scope-desk.vercel.app/fairscope_desk` | `estimate_scope` (brief, level, budgetUsd, answers), `scan_contract` (contractText), `draft_counter_proposal` (brief, level, budgetUsd, contractText, title, answers), `evaluate_offer` (brief, budgetUsd, contractText, level, answers), `compare_offers` (brief, freelancerOffer, clientOffer, level, answers), `next_offer` (brief, role, myOffer, theirOffer, limitUsd, level, answers), `diff_scope` (newRequest, sowText and expectedCode or originalBrief, level), `verify_sow` (sowText, expectedCode), `replay_result` (action, fingerprint, inputs) |
| Rate Desk | `https://fairscope-rate-benchmarker.vercel.app/fairscope_rates` | `get_rate_tiers` |
| Clause Guard | `https://fairscope-clause-guard.vercel.app/fairscope_clauses` | `get_clause_catalog`, `scan_contract` (contractText) |

Send briefs and clauses without names, emails or other personal details.

### From an MCP client

Assistants that aren't agent sites, such as Claude Code, Claude Desktop and Cursor, can use the same reads through a local MCP server. From the root of this repository:

```bash
claude mcp add fairscope -- node "$PWD/packages/fairscope-mcp/server.js"
```

It runs on your machine, needs no key and makes no network request. [Its README](packages/fairscope-mcp/README.md) covers other clients, the tools and privacy.

### Typed results and replay

`estimate_scope`, `scan_contract` and `draft_counter_proposal` return results that an agent can act on without reading prose. Clause Guard's `scan_contract` gives the same `verdict` and `flags`.

- **`verdict`:** `recommendation` is `accept`, `negotiate` or `decline`, with the `reasonCodes` that decided it. `decline` means the offered budget is under 75% of the fair floor. `negotiate` means any other critical or warning flag.
- **`flags`:** everything the rules flagged, each with a stable `code`, a `severity` (`critical`, `warning` or `info`), a message and the text that triggered it. Codes come from the rule pack's IDs: `BUDGET_LOWBALL`, `SCOPE_RISK_VAGUE_SCOPE`, `CLAUSE_PREMATURE_IP_TRANSFER`, `MISSING_CHANGE_ORDERS`, and so on.
- **`fingerprint`:** the engine version, plus SHA-256 hashes of the rule pack, the inputs and the result. **`replayInputs`** are the inputs exactly as the engine used them.
- **`replay_result`:** send it a result's `fingerprint` and `replayInputs`. It runs them again and reports `reproduced`, `result_differs`, `inputs_differ`, `rule_pack_differs` or `engine_differs`. It also returns the freshly computed result, so you can compare it with the one you were shown. In code, `replayResult` also takes the whole result and catches any edit to it.

### A neutral referee

`evaluate_offer` and `compare_offers` let a freelancer's assistant and a client's assistant settle a deal on one public set of rules. Both sides get the same answer, every time.

- **Both sides' risks count.** A price under the fair range harms the freelancer, and one over it harms the client (`BUDGET_OVERPRICED` when it's more than 25% over). The rule pack's `clauseRules` protect the freelancer, and its `clientClauseRules` protect the client: 100% upfront payment, the contractor keeping the IP, no refunds ever, walking away at will, and price changes at any time (`CLIENT_CLAUSE_*`). Every flag says who it `harms`.
- **`evaluate_offer`** scores one offer: `fairness.score` combines a price score (60%) and a terms score (40%). It also gives a `status` (`fair`, `needs_changes` or `unfair`), which side it `favors`, and a `counterOffer`. The counter-offer is the smallest change that makes the offer fair: the price moved to the nearest edge of the fair range, each unfair clause rewritten, and missing protections added. The brief's own scope-creep flags are listed but not scored, because they come with the brief, not the offer.
- **`compare_offers`** scores the freelancer's and the client's offers for the same brief and says which is `closerToFair`. It proposes one `settlement`: the midpoint of the two prices, kept inside the fair range, with every clause change either offer needs, and how far each side moves. `agreement` is `agreed` (both fair and within $50), `within_reach` (both prices in range) or `apart`. Agents call it again with new offers until it says `agreed`.

Both are replayable and fingerprinted like the other results. On Scope Desk, the **Negotiate** view runs `compare_offers` on two offers for the brief in **Check a deal**.

### Two agents, one deal

`next_offer` gives one side's next move. A freelancer's assistant and a client's assistant, each on its own site, call it with the same brief, both last offers and **their own** `limitUsd`, the price they won't go past.

1. Each side sends its opening offer to the other.
2. Each round, both call `next_offer` on the same two offers. `action` is `accept`, `counter` or `hold`, with an `offer` and a `message` that are safe to send: neither names the limit. A side that reaches its limit stops at the last whole $50 step inside it. If it then holds there, the other side can guess the limit is near.
3. Both move two thirds of the way toward the referee's settlement, so they meet at a fair price both limits allow. If there isn't one, both hold, and the scope has to change instead of the price.
4. Either side checks the deal with `compare_offers`.

An opening offer that is already past its own side's limit is refused.

The two sides must not share `limitUsd`, and a caller should not log it. Each call runs in the caller's browser and Fairscope keeps nothing. On Scope Desk, **Let two agents settle it** in the **Negotiate** view plays both sides in one page, with no AI model.

### Is a new request extra work?

`diff_scope` compares what a client asks for now with what was agreed. Give it the sealed SOW (`sowText`, and the short code as `expectedCode`), or `originalBrief` when there is no SOW. A SOW that was edited after locking is refused.

- `status` is `change_order` (something new, priced in `quoteUsd` with a ready `changeOrder` in Markdown), `likely_in_scope`, `removal` (with a suggested `creditUsd`) or `unclear`.
- A request can add and remove work at once ("drop the login, add an AI chatbot"): the change order prices the new part and suggests a credit for the rest.
- The price uses the SOW's own rate tier. A SOW locked before tiers were written into it has none, so the price uses mid, `tierAssumed` is true and the summary says so.
- On Scope Desk's own page, `diff_scope` and `verify_sow` read the SOW box in **After signing** when they get no text, so no model has to copy a SOW, where one changed character would look like tampering.
- It compares features, not amounts: "three more pages" comes back `unclear` with the question to settle.
- Flags use `CHANGE_<MODULE>` codes, and the result is fingerprinted and replayable. The receipt check (`sowCheck`) is outside the fingerprint, because `verify_sow` answers it.

### What Fairscope won't price

A short brief that only fixes or changes something is priced as a small task (2 to 6 hours each), not as the feature it touches. Specialist work, such as patient records, games, smart contracts, banking systems or firmware, is refused with the reason: web hours would make it look far too cheap. A page about such work, or a shop that syncs with an ERP the client already has, is still priced. The lists are in the rule pack's `briefFit` block.

## The agents in `fairscope_desk`

| Agent | Job | Why it is separate |
|---|---|---|
| `fairscope_assistant` | Talks to the visitor, audits and prices, plans one side's next offer, asks partner sites | The only one that sees the chat |
| `fairscope_referee` | Judges offers and replays results | Neutral: it gets the brief and the offers, never whose side is asking |
| `fairscope_sow` | Locks, verifies and compares SOWs | The only one that can run the irreversible lock |

### Questions that narrow the price

When a brief leaves a feature open, `estimate_scope` returns `missingInfo`: questions sorted by how much answering each one can narrow the fee range (`narrowsBandByUpToUsd`).

- **`choose` questions** come from the rule pack: every feature module has a `clarify` question whose options split its hours, such as "How do users sign in, and how many roles are there?" for `ASK_AUTH`. Send the answer back as `answers: [{ "code": "ASK_AUTH", "choice": "email_one_role" }]`. The module then uses that option's hours, and the question leaves the list.
- **`edit_brief` questions** come from vague wording, a rushed deadline or a brief with no known feature. Answer them by rewriting the brief.
- The result lists the answers it applied in `answered`. Answers that matched no open question or option are listed in `ignoredAnswers`.

Answers count as inputs, so they're part of the fingerprint, and `replay_result` takes them too. On Scope Desk, the audit report asks the same questions with a dropdown each, and the locked SOW records the answers under "Scope Assumptions".

The shape is published as JSON Schema at `/rules/result-v1.schema.json` (source: `packages/fairscope-rules/result-v1.schema.json`). A fingerprint is a content hash anyone can recompute, not a signature: a site with no backend can't keep a signing key secret.

## License

MIT License. Educational templates only — not legal advice.
