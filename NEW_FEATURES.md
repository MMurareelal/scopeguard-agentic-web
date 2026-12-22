# New features: where Fairscope can win

The other scope-creep tools are closed apps for one person. A freelancer pastes a client message, an LLM reads the contract, and the tool writes a reply. We shouldn't fight them on that ground.

Our strength is that **agents can use Fairscope directly**. Its answers are deterministic, can be reproduced and checked, carry no personal data, and are shared through the Open Agentic Web bridge. So the features below aim at two kinds of user:

- **Agents** that need a trustworthy answer they can act on: marketplace bots, agency assistants, and a client's or freelancer's own assistant.
- **People** who need what the closed tools can't give them: a neutral third party, numbers they can check, and no upload to a vendor's server.

Each feature lists what it is, why the competition doesn't have it, and how it fits the code we already have. The judging criteria are the four from the challenge: **Tech** (how well it uses the agentic web), **Design** (a finished product), **Impact** (real users and shared tools) and **Idea** (a creative, non-obvious use of agent sites).

Already built, so not repeated here: `estimate_scope`, `scan_contract`, `draft_counter_proposal` and `verify_sow` shared through the bridge, sealed SOWs, dated and sourced benchmarks, the visitor's own exchange rate, and the ContractLens second opinion.

---

## Priority order

| # | Feature | For | Lifts | Effort |
|---|---|---|---|---|
| 1 | ✅ Neutral referee for two agents | Agents | Idea, Tech, Impact | M |
| 2 | ✅ Typed results with reason codes | Agents | Tech, Impact | S |
| 3 | ✅ Reproducible answers (pack hash + replay) | Agents | Tech, Idea | S |
| 4 | ✅ Missing-information questions | Agents, people | Design, Impact | S |
| 5 | ✅ Change-order check (`diff_scope`) | Agents, people | Impact, Design | M |
| 6 | Clause patches agents can apply | Agents | Tech, Impact | M |
| 7 | Personal-data guard on shared actions (guard widened to card, bank and tax numbers; not yet run on shared actions) | Agents, people | Tech, Impact | S |
| 8 | Rule packs by URL, plus the npm package | Agents, developers | Impact | S–M |
| 9 | Screen many job posts in one call | Agents | Impact | S |
| 10 | Read-only client view link | People | Design, Idea | S |
| 11 | Integration kit for other teams | Developers | Impact, Tech | S |

**If time is short before Jan 11:** do 2 → 3 → 4 → 1. *(All four are done.)* Numbers 2 to 4 are small and make every existing action more useful to agents. Number 1 is the headline for the demo and the write-up.

---

## For agents

### 1. Neutral referee for two agents ⭐ headline ✅ done
*Built: `evaluate_offer` and `compare_offers`, shared with every agent site and replayable. To be neutral, the rule pack gained `clientClauseRules` (unfair-to-the-client clauses) and an overpriced check, and every flag says whom it harms. The brief's own scope flags are listed but not scored, so they don't tilt either offer. Scope Desk has a "Referee a deal" section. The shapes differ a little from the sketch below: see the README.*

**What:** The freelancer's assistant and the client's assistant both call Fairscope as a neutral third party. One side sends terms, and the other gets back a deterministic fairness score, the reasons and a counter-offer. They repeat until both are inside the fair band or one side stops. *(`next_offer` now plays one side's move without showing its limit.)* New shared reads: `evaluate_offer(brief, budgetUsd, contractText)` → `{ fairness, gaps[], counterOffer }`, and `compare_offers(offerA, offerB)` → which one is closer to fair, and why.

**Why the competition can't:** each of their tools works for one side, so it's an advocate, not a referee. An LLM judge also gives a different answer each time. Ours gives both sides the same answer, which is what makes it trustworthy as a referee.

**Fits:** builds on `analyzeScope`, `scanContractClauses` and `buildCounterProposal`. Shared through the bridge like the existing reads, with no state kept between calls, because each call carries the full offer. Demo: two browser tabs, two assistants, one deal.

### 2. Typed results with reason codes ✅ done
*Built: `verdict` and `flags` in `estimate_scope`, `scan_contract` (both sites) and `draft_counter_proposal`; schema at `rules/result-v1.schema.json`; a "Verdict for agents" block on Scope Desk. The list is called `flags`, because a clause scan already returns its own `findings`.*

**What:** Publish a versioned JSON Schema for every shared action's result, for example `/schemas/estimate-v1.json`. Every finding gets a stable code (`BUDGET_BELOW_FAIR_BAND`, `CLAUSE_UNLIMITED_REVISIONS`, `IP_TRANSFER_BEFORE_PAYMENT`), a severity, and the span of input text it came from. Add `"decision": "accept" | "negotiate" | "decline"` with a list of reasons.

**Why:** an agent can branch on `CLAUSE_UNLIMITED_REVISIONS`, but it can't reliably branch on a paragraph of prose. Competitors only return prose meant for people.

**Fits:** the rule pack already has IDs for modules and clauses. This is mostly naming them in the output, plus a schema file and a test that checks every result against it.

### 3. Reproducible answers ✅ done
*Built: `fingerprint` and `replayInputs` in each result, and the shared `replay_result` action. The runtime only accepts action arguments with fixed fields, so agents send the fingerprint and inputs rather than the whole result, and compare the result `replay_result` sends back.*

**What:** Every result includes `engineVersion`, `rulePack.id`, `rulePack.sha256` and `inputSha256`. A new read, `replay(inputs, rulePackSha256)`, recomputes the result, so any agent or person can confirm that a number really came from Fairscope and wasn't edited along the way.

**Why:** LLM tools can't do this, because the same question gives a different answer tomorrow. It turns our determinism into a feature people can see.

**Fits:** reuses `canonicalize` and the SHA-256 code from `sow-integrity.js`. Be honest in the docs that this is a content hash anyone can recompute, not a signature: a site with no backend can't keep a private key secret.

### 4. Missing-information questions ✅ done
*Built: a `clarify` question with three hour-splitting options for every feature module in the rule pack, plus questions for vague wording, rush deadlines and briefs with no known feature. `estimate_scope` returns `missingInfo`, ranked by how much each answer can narrow the fee range, and takes `answers` back (as does `draft_counter_proposal`). Scope Desk shows the questions with a dropdown each, and the locked SOW lists the answers as scope assumptions. Field names differ slightly from the sketch below: `narrowsBandByUpToUsd`, and `kind` is `choose` or `edit_brief`.*

**What:** When a brief is too vague to price tightly, return `missingInfo: [{ code, question, wouldNarrowBandBy }]`. For example: "How many user roles?" or "Is content migration included?" The calling agent asks its user and calls again, and the fee band narrows.

**Why:** agents are good at asking follow-up questions if someone tells them which ones matter. Competitors just guess.

**Fits:** modules already have `hoursMin` and `hoursMax`. The widest modules and the scope-creep triggers in the buffer rules give the questions.

### 5. Change-order check (`diff_scope`) ✅ done
*Built: `diff_scope` compares a request with the sealed SOW (receipt checked first) or the original brief, prices only the new modules and drafts the change order. It compares features, not amounts, and says so.*

**What:** `diff_scope(originalBrief, newRequest, budgetUsd)` → modules added or removed, the change in hours and fee, whether the request is in scope, and a draft change order. It accepts a locked SOW and checks its receipt first.

**Why:** this is the after-signing job the competitors do, but deterministic, priced against the original sealed SOW, and callable by agents. We cover their use case and keep our advantage.

**Fits:** run `analyzeScope` on both texts and compare the results. `verify_sow` already checks the baseline.

### 6. Clause patches agents can apply
**What:** `scan_contract` returns, for each risky clause, `{ find, replaceWith, ruleCode }` patches, plus the protections that are missing, as clauses ready to insert. A contract-drafting agent can apply them, not just display them.

**Why:** competitors show redlines to a person. We'd hand an agent the edit itself.

**Fits:** the clause rules already have plain-English redlines. This puts them in a structured form tied to the exact sentence found by `sentenceAround`.

### 7. Personal-data guard on shared actions
**What:** Before a shared action runs, find emails, phone numbers and similar identifiers in the input, replace them with placeholders, and report `redacted: n` in the result. An option lets the caller ask for a refusal instead.

**Why:** our README already tells callers not to send personal details. Enforcing it makes Fairscope safe to wire into automated pipelines. This fits GDPR data minimisation, and competitors upload whole contracts to their servers.

**Fits:** a small pure function in `fairscope-rules`, run at the start of each bridge action, with tests.

### 8. Rule packs by URL, plus the npm package
**What:** Shared actions take an optional `rulePackUrl`. We publish a JSON Schema for packs and a contribution guide, and seed packs for mobile apps, UI/UX design and data consulting. The engine goes on npm as `fairscope-rules`.

**Why:** a design agency's agent can bring its own pricing and still get deterministic answers. The community can share the rules, not just a closed app.

**Fits:** this is feature #4 from `docs/JUDGE_REVIEW.md`. Only fetch over HTTPS, cap the size, check against the schema, and don't run code from a pack.

### 9. Screen many job posts in one call
**What:** `estimate_batch([{ id, brief, budgetUsd }])` → one ranked list with a decision and reason codes for each post (up to around 25 per call).

**Why:** a freelancer's agent on a marketplace can screen a whole page of job posts and flag the underpriced ones. Competitors check one message at a time.

**Fits:** loop over `analyzeScope`. Sort by how far the budget is from the fair band.

---

## For people

### 10. Read-only client view link
**What:** A share link that opens the same audit for the client. All the data sits in the URL fragment (`#...`), which browsers never send to the server, so nothing is stored. The client sees the same numbers, reasons and pack hash as the freelancer.

**Why:** it gives both sides one shared, checkable set of facts instead of the freelancer's word against the client's. Closed tools only show their results to the paying user.

**Fits:** compress the inputs into the fragment, and render them read-only on page load.

### 11. Integration kit for other teams
**What:** A page with copy-paste `tools` and `allowed_peers` entries, example calls and responses for every shared action, and sample inputs that other teams can use as test cases.

**Why:** this lifts Impact. The challenge rewards tools shared with the community, and every team that calls us is a working example of the agentic web.

**Fits:** extend the "Use Fairscope from your own agent site" section of the README into its own page on Scope Desk.

---

## What we won't build

These are the competitors' strengths. Chasing them would make us a weaker copy:

- **Reading inboxes or Slack** (Gmail or Chrome extensions). It needs broad access to personal data and conflicts with our no-backend, no-personal-data position.
- **An LLM that writes free-form replies to clients.** The counter-proposal generator already gives a deterministic draft. The assistant can make it friendlier, but the numbers stay deterministic.
- **Accounts, billing and saved history.** These add a backend and storage of personal data for little gain in the challenge.

## Privacy rules for every new action

- Shared actions stay read-only, store nothing and return nothing about other visitors.
- Inputs pass through the personal-data guard (#7) before any rule runs.
- Anything fetched (#8) must be HTTPS, size-capped and checked against the schema, and is never run as code.
- New features keep consent cards before calling partners and confirmation before anything irreversible.
