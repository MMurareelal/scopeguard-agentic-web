# ScopeGuard — Strict Judge Review

Review date: 2026-12-19 · Reviewed commit: `770ca71` · Submission deadline: **2027-01-11, 16:00 UTC**

This review scores ScopeGuard against the four criteria published on the Cognizant Open
Agentic Web Challenge Devpost page, the way a strict judge would. The conformance-check
failures it found at that commit have since been fixed: all three sites pass the file checks.

## Verdict

ScopeGuard meets the requirements and would land **mid-pack**. The idea is useful and Scope
Desk feels like a product. But the "3-site mesh" is mostly for show, and the rules engine
makes mistakes a judge would trigger in a live demo.

## Scorecard

| Criterion (from Devpost) | Score | Reasoning |
|---|---|---|
| **Technological Implementation**: how well it's built and how it uses the open agentic web spec | 6/10 | Official runtime, typed `website_*` actions, and the irreversible action is confirmation-gated. But the peers have no tools and no other site can call ScopeGuard. |
| **Design**: a complete product, not a proof of concept | 6/10 | Scope Desk looks finished. The peer sites are bare 40–50-line pages with no chat. |
| **Potential Impact**: a real problem for a real audience, plus tools shared with the community | 6/10 | Freelancers are a real audience, and the reusable rules package is a plus. But it isn't published and nothing else can call it. |
| **Quality of the Idea**: a creative, non-obvious use of an open agentic website | 5/10 | A scope estimator doesn't need an agentic web. The case for multiple sites is weak, because both peers repeat the desk's own rule pack. |

## Problems a judge would catch

1. **Peers add no real value.** `scopeguard_rates` has `"tools": []`, and its "data" is a few
   numbers written into its instructions. Any answer it gives is the model repeating text the
   desk already has. Clause Guard works the same way.
2. **Keyword matching gives false positives.** The engine used `String.includes`:
   - "Please **maintain** our restaurant site and send a detailed email. **Deliver** in two weeks."
     → detected **AI/LLM Workflow** (`ai` in "maintain"), **Real-Time** (`live` in
     "deliver") and **API Integrations** (`email`).
3. **Negations are flagged as risks.** "The freelancer shall **NOT** be required to provide
   unlimited revisions" → flagged `unlimited_revisions_clause`.
4. **The fee band is too wide to use.** The minimum is lowest hours × lowest rate and the
   maximum is highest hours × highest rate. For the brief above: **$1,890–$8,500** (4.5×).
5. **Nothing is callable from outside.** Scope Desk's bridge shares no actions, so no other
   agentic site can use ScopeGuard.
6. **Smaller issues:**
   - Milestone amounts are taken from the minimum fee and ignore the budget entered.
   - The USD→INR rate is fixed at 92.4 with no date or source.
   - Only 5 tests, and no CI.
   - The missing-protection checks match loosely (any use of "interest" counts as a late-fee clause).

## Fixes to make first

- [x] Whole-word keyword matching, with multi-word phrases matched as phrases *(done in this change)*
- [x] Skip a match when a negation ("not", "no", "never", "without", "shall not") comes just before it *(done)*
- [x] A likely fee and an "evidence" list next to the min/max range; milestones based on the likely fee *(done)*
- [x] Regression tests for every bug above *(done)*
- [x] Peers: real read actions plus the chat widget *(done: `get_rate_tiers`; `get_clause_catalog` and `scan_contract`; all three sites pass `check_site.mjs --local-site`)*
- [x] GitHub Action: `npm test` plus `build_network.mjs --check` on every push *(done: `.github/workflows/ci.yml`)*
- [x] Feature #1, scope check as a service: Scope Desk shares `estimate_scope` and `scan_contract` through its bridge *(done)*
- [x] Feature #3, counter-proposal generator: Scope Desk section 3 and `draft_counter_proposal`, also shared through the bridge *(done)*
- [x] Feature #5, tamper-evident SOW: SHA-256 receipt and short code on lock, Scope Desk section 4 and `verify_sow` *(done)*
- [x] Feature #6, dated benchmarks and a user-set exchange rate: `provenance` in the rule pack, shown on Rate Desk and Scope Desk; Scope Desk takes the visitor's USD→INR rate *(done; hourly tiers cite Upwork and Arc, the INR default cites the RBI reference rate, and feature hours stay labelled an estimate)*
- [x] Feature #2, work with another team's site: Scope Desk calls ContractLens (`https://zoupeng-ai.github.io/contractlens/contractlens`) for a second opinion on clauses *(done; listing ScopeGuard in `agentic_websites.md` not done, by choice)*

## Features that could win

| # | Feature | Criteria it lifts | Effort |
|---|---|---|---|
| 1 | **Scope check as a service:** share `run_scope_audit` and `scan_contract` as read-only bridge actions (no personal data) so any marketplace or agency site can call ScopeGuard | Tech, Impact, Idea | M |
| 2 | **Work with another team's site:** call one real external site from `agentic_websites.md`, and get ScopeGuard listed there | Tech, Idea | M |
| 3 | **Counter-proposal generator:** a ready-to-send client reply with a phased v1 offer, clause redlines as a diff, and a revised budget | Design, Impact | M |
| 4 | **Rule packs by URL, plus an npm package:** JSON Schema, contribution guide, `?pack=<url>` | Impact (community tools) | S–M |
| 5 | **Tamper-evident SOW:** a SHA-256 hash and receipt on lock, so both parties can check for edits | Tech, Design | S |
| 6 | **Sourced, dated benchmarks:** show where each rate band comes from and when it was updated; let the user set the exchange rate | Impact | S |

**Order if time is short:** engine fixes → peers pass the conformance check → #1 → #3 → #5.

## Submission and video

- Tell the story through one persona with before/after numbers: "an $800 offer for a $4k job".
- Show the live product, not the terminal. Leave out `check_partner.mjs` output.
- Keep the video under 2 minutes, in your own voice, public on YouTube.
- If you use Otari, have the required sentence on a problem you hit and how Otari could improve.
- Submit Scope Desk as the main URL. List the peers only once they pass `check_site.mjs`.
