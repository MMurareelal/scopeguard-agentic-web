# Next steps after the Fairscope rename

The repo was renamed from ScopeGuard to Fairscope in commit `2c54441` on `design-system-redesign`. The code, agent IDs and docs now use the new name, but the live sites still run the old ScopeGuard build. Do these steps in order before the Devpost deadline (**Jan 11, 2027, 9:30 PM IST**).

## 1. Get the branch onto GitHub

- [ ] Push `design-system-redesign` and open a pull request into `main`.
- [ ] Check that CI passes: tests, the runtime match and `build_network.mjs --check` for all three sites.
- [ ] Merge into `main`.

## 2. Rename the GitHub repository

The README and Devpost write-up link to `https://github.com/MMurareelal/fairscope-agentic-web`.

- [ ] On GitHub, go to **Settings → General → Repository name** and rename `scopeguard-agentic-web` to `fairscope-agentic-web`. GitHub redirects the old URL.
- [ ] Point your local clone at the new name:

```bash
git remote set-url origin https://github.com/MMurareelal/fairscope-agentic-web.git
```

## 3. Deploy the three sites under the new names

The manifests, hocon files and pages now point to these origins, and none of them exist yet:

| Site | New origin | Vercel root directory |
|---|---|---|
| Scope Desk | `https://fairscope-scope-desk.vercel.app` | `sites/scope-desk` |
| Rate Desk | `https://fairscope-rate-benchmarker.vercel.app` | `sites/rate-benchmarker` |
| Clause Guard | `https://fairscope-clause-guard.vercel.app` | `sites/clause-guard` |

- [ ] For each site, either create a new Vercel project with exactly that name, or rename the existing `scopeguard-*` project and add the `fairscope-*.vercel.app` domain. Renaming a project doesn't change its old domain on its own.
- [ ] Keep each project's root directory as shown above, so each site's own `vercel.json` and `_headers` apply. These keep the CORS headers on `*.json`, `*.hocon`, `.well-known/*` and `bridge/*`.
- [ ] Deploy all three.
- [ ] Open each URL and confirm the header says **Fairscope**.

## 4. Verify the live mesh

Run these from the repo root with the official tooling checked out at `../agentic-web`.

Check that Scope Desk can reach both peers:

```bash
node ../agentic-web/skills/agentify-website/scripts/check_partner.mjs https://fairscope-rate-benchmarker.vercel.app/fairscope_rates --origin https://fairscope-scope-desk.vercel.app
```

```bash
node ../agentic-web/skills/agentify-website/scripts/check_partner.mjs https://fairscope-clause-guard.vercel.app/fairscope_clauses --origin https://fairscope-scope-desk.vercel.app
```

Run the conformance check on each live site:

```bash
node ../agentic-web/conformance/check_site.mjs https://fairscope-scope-desk.vercel.app/
```

```bash
node ../agentic-web/conformance/check_site.mjs https://fairscope-rate-benchmarker.vercel.app/
```

```bash
node ../agentic-web/conformance/check_site.mjs https://fairscope-clause-guard.vercel.app/
```

- [ ] Both partner checks return `OK`.
- [ ] All three conformance checks pass.
- [ ] In Scope Desk's assistant, ask a question that calls Rate Desk, one that calls Clause Guard and one that calls ContractLens. Confirm that the consent cards appear and the answers come back.

## 5. Tell the ContractLens team

Scope Desk calls ContractLens, and their site may list our old URLs as a partner.

- [ ] Send them the new network URLs, without any visitor data:
  - `https://fairscope-scope-desk.vercel.app/fairscope_desk`
  - `https://fairscope-rate-benchmarker.vercel.app/fairscope_rates`
  - `https://fairscope-clause-guard.vercel.app/fairscope_clauses`
- [ ] Ask them to update their `tools` and `allowed_peers` if they call us.

## 6. Retire the old ScopeGuard sites

- [ ] After the new sites pass step 4, take down the `scopeguard-*.vercel.app` deployments, or replace them with a page pointing to the new URLs. Otherwise two versions with different names stay live.
- [ ] SOWs locked before the rename have the old `scopeguard-receipt` marker, and the new **Verify a Locked SOW** reports them as unsealed. If you've already handed sealed SOWs to anyone, re-lock them on the new site.

## 7. Finish the Devpost submission

Use the **Pre-Submit Checklist** at the end of [docs/DEVPOST_SUBMISSION.md](docs/DEVPOST_SUBMISSION.md), with the new name:

- [ ] Take new screenshots that show **Fairscope**.
- [ ] Record the under-2-minute demo video, saying "Fairscope" in the narration and using the new URLs.
- [ ] Paste the updated write-up into Devpost, including the **Prior Art & How We Differ** section, and submit.

## Optional

- [ ] Before you rely on the name publicly, check trademarks and domain availability for "Fairscope". So far only quick web searches have been done.
- [ ] Set your git author identity, so future commits don't fail:

```bash
git config --global user.name "Your Name"
```

```bash
git config --global user.email "you@example.com"
```
