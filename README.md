# Fairscope — Open Agentic Web Freelance Scope & Contract Mesh

**Fairscope** is a 3-site, zero-backend **Open Agentic Web** ecosystem and reusable deterministic rules engine built for the **Cognizant Open Agentic Web Challenge (2026–27)**.

It helps solo developers, freelancers, and clients catch **scope creep, under-priced budgets, and predatory contract clauses** *before* signing — running 100% in the browser with zero API key required for deterministic audits, and BYOK / Mozilla Otari support for conversational multi-agent coordination.

## Live Demo URLs

- **Scope Desk (`fairscope_desk`):** https://fairscope-scope-desk.vercel.app
- **Peer 1 — Rate Benchmarker (`fairscope_rates`):** https://fairscope-rate-benchmarker.vercel.app
- **Peer 2 — Clause Guard (`fairscope_clauses`):** https://fairscope-clause-guard.vercel.app
- **Partner — ContractLens** (another team's site, by Peng Zou): https://zoupeng-ai.github.io/contractlens/ — Scope Desk asks it for an independent second opinion on contract clauses, after a consent card.

## Repository Layout

- `packages/fairscope-rules/` — Zero-dependency, reusable ES module engine (`scope-rules.js`, `clause-rules.js`) + forkable JSON rule pack (`rule-packs/default-web-dev.json`).
- `packages/fairscope-design/` — Shared design system (`fairscope.css`, `assistant.css`, `styleguide.html`); each site serves identical copies. See its README.
- `sites/scope-desk/` — Main site (`fairscope_desk`): interactive brief/contract workspace, `website_*` actions (`site-actions.js`), confirmation-gated irreversible SOW export, and peer links.
- `sites/rate-benchmarker/` — Peer 1 (`fairscope_rates`): closed leaf benchmark desk publishing 2026 USD/INR rate tiers and module hour ranges.
- `sites/clause-guard/` — Peer 2 (`fairscope_clauses`): closed leaf contract-risk desk with plain-English redlines.
- `tests/rules.test.mjs` — Automated Node.js 22+ tests (`npm test`).
- `docs/DEVPOST_SUBMISSION.md` — Draft Devpost write-up and sub-2-minute video narration script.
- `vercel.json` & `_headers` — Pre-configured `Access-Control-Allow-Origin: *` headers for public agent files.

## Quick Start (Local Testing)

Requires **Node.js 22+**.

1. **Run unit tests right away:**
   ```bash
   npm test
   ```

2. **Copy the unmodified official browser runtime** from `cognizant-ai-labs/agentic-web`:
   ```bash
   git clone https://github.com/cognizant-ai-labs/agentic-web ../agentic-web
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

CI (`.github/workflows/ci.yml`) runs `npm test`, checks each site's `runtime/` against the pinned official runtime, and runs `build_network.mjs --check` on every push.

## Where the numbers come from

`packages/fairscope-rules/rule-packs/default-web-dev.json` has a `provenance` block. For the hourly rates, the feature hours and the USD→INR rate it records when they were set (`asOf`), how (`basis`), and their `sources`, each `{ "title", "url", "accessed" }`. The pages show it, and any section with no sources is labelled an estimate. To cite a source, add it there and copy the pack into each site's `rules/` (the tests check the copies). Scope Desk also takes the visitor's own USD→INR rate.

## Use Fairscope from your own agent site

Each site shares read-only actions through its action bridge with every agent site (`callerOrigins: ["*"]`). They run the public rule pack on the text you send, store nothing, and return nothing about other visitors. Add a site's network URL to your agent's `tools` and `allowed_peers`, and its assistant can call:

| Site | Network URL | Shared reads |
|---|---|---|
| Scope Desk | `https://fairscope-scope-desk.vercel.app/fairscope_desk` | `estimate_scope` (brief, level, budgetUsd), `scan_contract` (contractText), `draft_counter_proposal` (brief, level, budgetUsd, contractText, title), `verify_sow` (sowText, expectedCode) |
| Rate Desk | `https://fairscope-rate-benchmarker.vercel.app/fairscope_rates` | `get_rate_tiers` |
| Clause Guard | `https://fairscope-clause-guard.vercel.app/fairscope_clauses` | `get_clause_catalog`, `scan_contract` (contractText) |

Send briefs and clauses without names, emails or other personal details.

## License

MIT License. Educational templates only — not legal advice.
