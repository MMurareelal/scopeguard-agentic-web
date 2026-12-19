# Draft entry for `agentic_websites.md`

Draft rows for the community list in
[cognizant-ai-labs/agentic-web `docs/agentic_websites.md`](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md).
They follow that table's columns: URL, Name, Description, DevPost Team, Agent URL.
Add your Devpost team name in the fourth column, check that each live site passes
`check_site.mjs`, then open the pull request there yourself.

```markdown
|https://scopeguard-scope-desk.vercel.app/|ScopeGuard Scope Desk| Paste a client brief and contract: it finds the features (17 modules, mobile to migrations), flags vague briefs and lowball budgets, gives fair hours and a USD/INR fee band, drafts a phased counter-proposal that fits the budget, and locks a SHA-256-sealed SOW after a confirmation dialog. Plain code does the math with no AI key, and a labelled scripted demo shows the assistant's steps with real tool results for visitors without a key. Asks Rate Desk, Clause Guard and two other teams' sites after consent cards: ContractLens for a second opinion on clauses, and Counterparty Check for the public records under the client's business name. Callable by peers: its bridge shares four read actions (estimate_scope, scan_contract, draft_counter_proposal, verify_sow) with any site.| - | [Link](https://scopeguard-scope-desk.vercel.app/scopeguard_desk.network.json) |
|https://scopeguard-rate-benchmarker.vercel.app/|ScopeGuard Rate Desk| 2026 freelance web and full-stack rate tiers in USD and INR, baseline hours per feature, risk buffers and a 40/30/30 milestone split, each with its date and sources. Callable by peers: its bridge shares get_rate_tiers with any site.| - | [Link](https://scopeguard-rate-benchmarker.vercel.app/scopeguard_rates.network.json) |
|https://scopeguard-clause-guard.vercel.app/|ScopeGuard Clause Guard| Catalog of 15 risky freelance contract clauses (unlimited revisions, uncapped indemnity, pay-when-paid, auto-renewal and more) with plain-English redlines, and a scanner for pasted contract text. Educational, not legal advice. Callable by peers: its bridge shares get_clause_catalog and scan_contract with any site.| - | [Link](https://scopeguard-clause-guard.vercel.app/scopeguard_clauses.network.json) |
```
