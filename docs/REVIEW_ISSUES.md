# ScopeGuard — Pre-Judging Review Issues

Review date: 2026-12-19
Reviewed commit: `770ca71`

This file lists the issues found when the repo and the live sites were checked against the
official `cognizant-ai-labs/agentic-web` tooling (the same conformance script the judges run).

## Status at commit `ef7ea8b` (re-checked 2026-12-19)

| Issue | Status |
|---|---|
| 1. Peer sites fail the page check | Fixed in code (`ec65a56`): both peers mount the chat widget and list read actions (`get_rate_tiers`; `get_clause_catalog`, `scan_contract`). File checks pass on all 3 sites, `N10 network.grounded` included. The page check (`P1 page.runs`) needs Google Chrome and was not re-run in the review environment, so re-run `check_site.mjs` locally and on the live URLs after the next deploy. |
| 2. README step 5 | Fixed: step 5 now says the manifest already points at the live Vercel peers and tells forks what to change. |
| 3. `partner_rules` / `cruse_rules` | Fixed: both blocks match `templates/network.hocon` exactly (only `website_get_workspace_state` substituted); `build_network.mjs --check` gives no warning on any site. |
| 4. Devpost items | Still open: smoke test, screenshots and the self-narrated video. The checklist now has a step to re-run the live conformance check before recording the line that all three sites pass. |
| 5. Node version | Fixed: every doc says Node 22+, matching `package.json` and CI. |

## Summary

| Area | Result |
|---|---|
| Unit tests (`npm test`, Node 22) | ✅ 5/5 pass |
| Secrets scan (files + git history) | ✅ None found |
| Runtime vs official `skills/agentify-website/runtime` | ✅ Identical in all 3 sites |
| `build_network.mjs --check` | ✅ All generated files up to date (1 warning, see #3) |
| Conformance check: **Scope Desk** | ✅ 26 PASS, 0 FAIL (the one live model call wasn't run, see note) |
| Conformance check: **Rate Benchmarker** | ❌ FAIL: `P1 page.runs`, `N10 network.grounded` |
| Conformance check: **Clause Guard** | ❌ FAIL: `P1 page.runs`, `N10 network.grounded` |

> Note: the Scope Desk check couldn't make its one real model request from the review
> environment because Otari wasn't reachable from there. Re-run it locally with
> `CONFORMANCE_OTARI_API_KEY=<key>` to confirm.

---

## Issue 1 — Peer sites fail the Stage 1 page check (HIGH)

**Sites:** `sites/rate-benchmarker`, `sites/clause-guard`

**Failing checks**

- `P1 page.runs`: the checker found no message box or start button on the page within
  15 seconds, and no key field.
- `N10 network.grounded`: neither site gives its agents a grounded capability (MCP, a site
  action, or a coded/toolbox tool).

**Why it matters:** `docs/DEVPOST_SUBMISSION.md` lists all three URLs. If a judge runs
`check_site.mjs` on either peer URL, that run fails.

**Fix (pick one)**

- **A. Make each peer pass on its own (recommended)**
  1. Mount the chat widget the way Scope Desk does (`site.js`, `assistant.css`,
     `runtime/index.js`), with a visible input and a send button. Optionally add
     `data-agent-check="input"` and `data-agent-check="send"`.
  2. Add a `site-actions.js` with at least one **read** action that returns the site's data:
     - Rate Benchmarker: `get_rate_tiers` (USD/INR tiers, module hour ranges)
     - Clause Guard: `get_clause_catalog` (risky clauses and redlines)
  3. List the action in `agent-manifest.json` under `actions.agentTools`, and add
     `website_<action>` to the front agent's `tools` in the `.hocon` file.
  4. Optionally share the read action through the bridge, so Scope Desk's agent gets the
     real data rather than an answer based only on the instructions.
  5. Rebuild with `build_network.mjs`, then re-run `check_site.mjs`.
- **B. Submit only Scope Desk:** give only `https://scopeguard-scope-desk.vercel.app` as the
  submission URL and describe the other two as its partner sites.

**Verify**

```bash
node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs sites/rate-benchmarker --port 8081
node ../agentic-web/conformance/check_site.mjs http://localhost:8081/ --local-site
```

---

## Issue 2 — README step 5 is out of date (LOW)

`README.md`, Quick Start step 5, tells readers to replace `http://localhost:8081` and
`http://127.0.0.1:8082` with live HTTPS origins. The repo already uses the live Vercel
origins, so this step is misleading.

**Fix:** reword it to say the manifest already points at the live Vercel peers, and that
anyone forking the repo should swap in their own origins and rebuild.

---

## Issue 3 — `partner_rules` / `cruse_rules` differ from the official template (LOW)

`build_network.mjs --check` on Scope Desk warns:

```
WARNING: partner_rules differs from templates/network.hocon. Copy it unchanged,
with website_<read_action> replaced by the read action that gives the partner's link.
```

Also, `cruse_rules` in `sites/scope-desk/scopeguard_desk.hocon` is shortened. It leaves out
the template's component list (table, choice and form fields), so the model is more likely
to produce `render_cruse` components with the wrong fields.

**Fix:** copy both blocks from `agentic-web/skills/agentify-website/templates/network.hocon`
exactly as they are. Change only `website_<read_action>` (to `website_get_workspace_state`),
and keep your irreversible-action sentence. Then rebuild.

---

## Issue 4 — Devpost submission items still open (MEDIUM)

From `docs/DEVPOST_SUBMISSION.md`:

- [ ] Visual smoke test on all 3 live URLs (still marked "in progress")
- [ ] 2–3 screenshots
- [ ] Public YouTube demo video, **under 2 minutes**, in your own voice
- [ ] Re-check the video script after the fixes above. It claims all three origins pass with
      zero errors, which isn't true for the conformance check until Issue 1 is fixed.

---

## Issue 5 — Node version mismatch in the docs (LOW)

`package.json` and `README.md` say **Node 22+**, while `DEVPOST_SUBMISSION.md` says tests were
run on **Node 24**. Both work, since the tests pass on 22. Use one version in all the docs.

---

## Final re-check before submitting

```bash
npm test
for p in "scope-desk scopeguard_desk" "rate-benchmarker scopeguard_rates" "clause-guard scopeguard_clauses"; do
  set -- $p
  node ../agentic-web/skills/agentify-website/scripts/build_network.mjs \
    sites/$1/$2.hocon --manifest sites/$1/agent-manifest.json --check
done
CONFORMANCE_OTARI_API_KEY=<key> node ../agentic-web/conformance/check_site.mjs https://scopeguard-scope-desk.vercel.app/
CONFORMANCE_OTARI_API_KEY=<key> node ../agentic-web/conformance/check_site.mjs https://scopeguard-rate-benchmarker.vercel.app/
CONFORMANCE_OTARI_API_KEY=<key> node ../agentic-web/conformance/check_site.mjs https://scopeguard-clause-guard.vercel.app/
```
