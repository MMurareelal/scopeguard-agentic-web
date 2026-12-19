# Devpost Submission Draft — ScopeGuard

## Tagline
A 3-site Open Agentic Web mesh and zero-dependency rules engine that stops freelance scope creep, lowball budgets, and predatory contracts before you sign.

## Live Demo URLs
- **Scope Desk (`scopeguard_desk`):** https://scopeguard-scope-desk.vercel.app
- **Peer 1 — Rate Benchmarker (`scopeguard_rates`):** https://scopeguard-rate-benchmarker.vercel.app
- **Peer 2 — Clause Guard (`scopeguard_clauses`):** https://scopeguard-clause-guard.vercel.app

## Inspiration
Freelancers and solo developers lose thousands of dollars every year to vague project briefs, unlimited revision traps, premature IP transfer, and Net 90 payment terms. Existing AI chatbots can give advice, but they hallucinate numbers and lock logic inside one proprietary backend. On the **Open Agentic Web**, pricing benchmarks, contract redlines, and project scoping can live as **three independent, auditable sites** running directly in the visitor's browser.

## What It Does
- **ScopeGuard Scope Desk (`/`)**: Paste a client brief and optional contract text. Immediately computes deterministic module hours, risk buffers, fair USD/INR fee bands, 40/30/30 milestones, and plain-English clause redlines—with **zero API key required**. Confirmation-gated `lock_approved_scope` exports a clean Markdown Statement of Work.
- **Peer 1 — Rate Desk (`/rates/`)**: Independent leaf agentic site publishing the 2026 web/full-stack benchmark tiers and module baselines.
- **Peer 2 — Clause Guard (`/clauses/`)**: Independent leaf agentic site cataloging 8 high-risk contract clauses and safe plain-English redlines.
- **Reusable Open-Source Bonus**: `packages/scopeguard-rules/` is a zero-dependency ES module + JSON rule pack (`default-web-dev.json`) anyone can fork for design, mobile, video, or agency scoping.

## 2-Minute Demo Video Script (Self-Narrated, Public YouTube)
- **0:00–0:20 (Hook):** "I'm building ScopeGuard for the Open Agentic Web Challenge—a 3-site browser-native mesh that protects freelancers from scope creep and bad contracts."
- **0:20–0:55 (Live Demo — Risky Brief):** Click **Load Risky Brief** → show detected modules, 1.25× risk buffer, under-scoped budget alert ($800 vs fair range), and the 4+ high-risk clause redlines.
- **0:55–1:20 (Live Demo — Clean Brief + Lock SOW):** Click **Load Clean Brief** → show LOW risk → click **Lock & Export SOW** → confirm the irreversible action dialog and show the downloaded `scopeguard-sow.md`.
- **1:20–1:45 (Open Agentic Web Architecture):** Show `agent-manifest.json`, the two closed leaf peers (`Rate Desk` and `Clause Guard`), and `build_network.mjs --check` passing cleanly.
- **1:45–1:55 (Wrap):** Mention the forkable `default-web-dev.json` rule pack and MIT-licensed GitHub repo.
