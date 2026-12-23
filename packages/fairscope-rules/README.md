# fairscope-rules

Fixed rules for freelance web work: price a brief, scan a contract, settle an offer, seal a Statement of Work and check later requests against it. The same input always gives the same answer. There is no AI model, no dependency and no network call, so nothing you pass in leaves your program.

Educational templates, not legal advice. Fees are 2026 benchmarks, not quotes.

## Install

```bash
npm install fairscope-rules
```

Needs Node.js 22 or later, or a current browser.

## Use

```js
import { analyzeScope, scanContractClauses, compareOffers, runNegotiation, checkChangeRequest } from "fairscope-rules";
import rulePack from "fairscope-rules/rule-pack.json" with { type: "json" };

const brief = "Landing page, login with roles and Stripe subscriptions.";

const scope = analyzeScope(brief, { level: "mid", budgetUsd: 1500 }, rulePack);
if (!scope.briefFit.priced) console.log(scope.briefFit.reason); // not web work, or specialist work
else console.log(scope.estimatedHours, scope.fairFeeUsd, scope.budgetStatus);

scanContractClauses("Invoices are payable Net 90 days.", rulePack).findings;

compareOffers(rulePack, { brief, freelancerOffer: { budgetUsd: 6000 }, clientOffer: { budgetUsd: 3000 } }).settlement;

runNegotiation(rulePack, {
  brief,
  freelancer: { offer: { budgetUsd: 6000 }, limitUsd: 3500 },
  client: { offer: { budgetUsd: 2000 }, limitUsd: 5000 },
}).outcome;

checkChangeRequest(rulePack, { originalBrief: brief, newRequest: "Can you add an AI chatbot?" }).status;
```

| Function | What it does |
|---|---|
| `analyzeScope(brief, options, rulePack)` | Features, risks, hours, fair fee, open questions |
| `scanContractClauses(text, rulePack)` | Risky clauses with redlines, missing protections |
| `buildCounterProposal({ scope, clauses, title })` | A phased reply that fits the client's budget |
| `evaluateOffer(rulePack, offer)`, `compareOffers(rulePack, offers)` | Fairness scores and one settlement |
| `nextOffer(rulePack, move)`, `runNegotiation(rulePack, sides)` | One side's next move, or both sides to the end |
| `sealSow(body, meta)`, `verifySow(text, code)` | A SHA-256 receipt: a checksum, not a signature |
| `checkChangeRequest(rulePack, request)` | Is this new request extra work, and what does it cost? |
| `redactContactDetails(text)` | Removes emails, phone, card and bank numbers and tax IDs |

Check `briefFit.priced` before you use a price. `checkChangeRequest` doesn't check a SOW's receipt: call `verifySow` first.

## Privacy

- `redactContactDetails` can't recognise a person's name or a street address. Leave them out, and show people the text before you send it anywhere.
- A `limitUsd` is one side's private walk-away price. Don't log it or send it to the other side.
- If you store briefs or contracts, that is your processing: collect only what you need, encrypt it, control and log access, and delete it when it has done its job.

## Another trade

Copy `rule-packs/default-web-dev.json`, change the rates, modules, signals and clauses, and pass your pack instead. `provenance` says where each number came from; keep it honest for yours. Patterns are regular expressions that run on text other people wrote, so test yours on long input.

MIT licensed.
