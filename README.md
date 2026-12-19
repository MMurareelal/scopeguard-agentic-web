# ScopeGuard — Open Agentic Web Freelance Scope & Contract Mesh

**ScopeGuard** is a 3-site, zero-backend **Open Agentic Web** ecosystem and reusable deterministic rules engine built for the **Cognizant Open Agentic Web Challenge (2026–27)**.

It helps solo developers, freelancers, and clients catch **scope creep, under-priced budgets, and predatory contract clauses** *before* signing — running 100% in the browser with zero API key required for deterministic audits, and BYOK / Mozilla Otari support for conversational multi-agent coordination.

## Live Demo URLs

- **Scope Desk (`scopeguard_desk`):** https://scopeguard-scope-desk.vercel.app
- **Peer 1 — Rate Benchmarker (`scopeguard_rates`):** https://scopeguard-rate-benchmarker.vercel.app
- **Peer 2 — Clause Guard (`scopeguard_clauses`):** https://scopeguard-clause-guard.vercel.app

## Repository Layout

- `packages/scopeguard-rules/` — Zero-dependency, reusable ES module engine (`scope-rules.js`, `clause-rules.js`) + forkable JSON rule pack (`rule-packs/default-web-dev.json`).
- `sites/scope-desk/` — Main site (`scopeguard_desk`): interactive brief/contract workspace, `website_*` actions (`site-actions.js`), confirmation-gated irreversible SOW export, and peer links.
- `sites/rate-benchmarker/` — Peer 1 (`scopeguard_rates`): closed leaf benchmark desk publishing 2026 USD/INR rate tiers and module hour ranges.
- `sites/clause-guard/` — Peer 2 (`scopeguard_clauses`): closed leaf contract-risk desk with plain-English redlines.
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
   node ../agentic-web/skills/agentify-website/scripts/build_network.mjs sites/scope-desk/scopeguard_desk.hocon --manifest sites/scope-desk/agent-manifest.json
   node ../agentic-web/skills/agentify-website/scripts/build_network.mjs sites/rate-benchmarker/scopeguard_rates.hocon --manifest sites/rate-benchmarker/agent-manifest.json
   node ../agentic-web/skills/agentify-website/scripts/build_network.mjs sites/clause-guard/scopeguard_clauses.hocon --manifest sites/clause-guard/agent-manifest.json
   ```

4. **Serve all 3 sites locally on distinct host names** (keeps key cookies isolated per official linking guide):
   ```bash
   node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs sites/scope-desk --port 8080 --open-as 127.0.0.1
   node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs sites/rate-benchmarker --port 8081 --open-as localhost
   node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs sites/clause-guard --port 8082 --open-as 127.0.0.1
   ```

5. **Before production deploy:** Replace `http://localhost:8081` and `http://127.0.0.1:8082` in `sites/scope-desk/agent-manifest.json` and `sites/scope-desk/scopeguard_desk.hocon` with your live HTTPS origins (e.g., Vercel or Cloudflare Pages), rebuild with `build_network.mjs`, and verify each peer with `check_partner.mjs`.

## License

MIT License. Educational templates only — not legal advice.
