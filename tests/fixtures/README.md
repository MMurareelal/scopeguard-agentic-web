# Fairscope test data

Shared test data for Fairscope: realistic briefs, contracts, budgets and offers, each with the result Fairscope should give. `tests/fixtures.test.mjs` runs every case through the engine and, where another site could send it, through the shared site actions (`npm test` runs it with the rest). `tests/mcp-fixtures.test.mjs` sends the briefs, contracts, counter-proposals, offers and service calls through the local MCP server too, and checks it gives the sites' answers. The manual scripts in `docs/TEST_SCRIPTS.md` use the same data on the live sites.

Expected results are worked out by a person from the rule pack and the README's method, never copied from the engine's output. Where the engine gives a different answer today, the case keeps the right answer and says why in `knownIssue`; it runs as a todo test until the engine is fixed.

## Files

| File | What it covers | Cases |
|---|---|---|
| `briefs.json` | Scope audit and `estimate_scope`: every feature module and its synonyms, negation and "Out of scope" lists, vague briefs, every scope-creep signal, briefs that aren't web work or aren't in English, typos, budgets from $0 to 3× the ceiling, the USD to INR rate and its warning, the three rate tiers, clarifying answers, and adversarial text (empty, 18,000 characters, prompt injection, HTML, emoji, zero-width and non-breaking characters) | 110 |
| `contracts.json` | Clause scan on Scope Desk and Clause Guard: fair contracts that must stay LOW, each of the 17 clause rules, the three missing protections, negation and double negatives, numbers written as words, PDF line breaks, curly quotes, Windows line endings, and a 19,000-character contract with no full stop | 50 |
| `counter-proposals.json` | Counter-proposal: no budget, fair budget, budget above range, phased offers, a first phase still over budget, a scope that can't be split, redline diffs | 10 |
| `offers.json` | The referee: one offer judged from both sides, two offers compared with a settlement, and refused offers | 22 |
| `sow.json` | Lock, seal and verify: intact files, kept codes with and without dashes, full hashes, every kind of tampering, and files that only went through another editor | 21 |
| `service.json` | The shared scope check as another site's assistant calls it: input limits and validation, refusals, the 64 KB result limit, replay | 30 |
| `privacy.json` | Privacy guard: contact details removed before a partner call, what is kept, consent log entries, the partner list, the privacy panel's previews | 45 |
| `peer-sites.json` | What Rate Desk and Clause Guard publish to other sites | 3 groups |
| `mcp.json` | The local MCP server: arguments it refuses and why, raw protocol messages, and the cases in the other files where its published schema is stricter than the engine | 49, plus 9 stricter cases |

## Format

Each file has an `about` line and a list of cases. A case has an `id` (unique in its file), the input, and an `expect` block. Only the fields an `expect` block gives are checked, so a case can test one thing.

Long or shared text uses a shorthand that `lib.mjs` expands:

- `{"$repeat": ["text ", 400]}`: the text 400 times.
- `{"$join": ["part one", {"$repeat": ["x", 10]}, "part two"]}`: the parts joined.
- `{"$repeatList": [{"code": "ASK_AUTH", "choice": "sso_rbac"}, 21]}`: a list of 21 copies.
- `{"$ref": "fair"}`: the file's top-level value called `fair`.

## Adding a case

1. Add the case to the right file with its input and what Fairscope should do: for a brief, the module ids and signal ids a person would expect (see the rule pack's `featureModules` and `scopeRiskSignals`); for a contract, the clause rule ids and missing protections.
2. Run `node tests/fixtures/tools/fill-expected.mjs --write`. It adds the hours, fees and risk scores that follow from those lists by the README's method, without running the engine's matching. It never changes numbers already there unless you pass `--force`.
3. Run `npm test`. If the engine disagrees, decide which is right. If the engine is wrong and the fix is not part of your change, add a `knownIssue` line that says what goes wrong.

The page's two presets (`real-risky-preset`, `real-saas-clean-preset` in `briefs.json`, and the matching contracts) are pinned: their numbers must not change, because the video and screenshots show them.
