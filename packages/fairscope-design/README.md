# Fairscope Design System

One look for the three Fairscope sites. Plain CSS, no build step, no web fonts, no external requests.

| File | What it is |
|---|---|
| `fairscope.css` | Tokens, base styles, layout helpers, components and utilities, in cascade layers. |
| `assistant.css` | Themes the official agent runtime (`runtime/ui.js`) with the same tokens. Unlayered, so it beats the runtime's injected styles. |
| `styleguide.html` | Every component on one page, in all three site accents. Open it from this folder. |

Each site serves identical copies as `./fairscope.css` and `./assistant.css`, and keeps only its page layout in its own `styles.css`. `tests/regressions.test.mjs` fails when a copy drifts. After editing here:

```bash
for site in scope-desk rate-benchmarker clause-guard; do cp packages/fairscope-design/{fairscope,assistant}.css "sites/$site/"; done
```

Load order on every page: `fairscope.css`, then `styles.css`, then `assistant.css`.

## Principles

1. **A contract on a desk.** The page is a cool grey-blue desk and its panels lie flat on it. White paper, with the only shadow, is kept for contract wording: the marked-up contract, the fields that take contract text, and suggested clauses. If something isn't contract text, it isn't white.
2. **Same rules, different desks.** One accent per site, set with `<html data-site="…">`: `desk` indigo, `rates` green, `clauses` oxblood. Everything else is shared.
3. **Severity is universal.** `low` / `medium` / `high` are green / amber / red on every site, and always carry a text label, never colour alone. Bands follow the engine: low < 25, medium 25–49, high ≥ 50.
4. **Plain labels.** Sentence case everywhere: no all-caps, no eyebrow above a title, no step numbers on sections. A status is a coloured word, not a pill. Body text is 16px and nothing of ours goes below 13px (the runtime's settings panel keeps some 12px text). A serif for headings and contract wording, a sans for everything else with tabular figures for money and hours, mono for codes and hashes only.
5. **Deterministic first.** The audit, numbers and redlines lead; the assistant sits last on each page.
6. **Light and dark.** `color-scheme: light dark` with `light-dark()` tokens follows the visitor's system setting. Forced-colours mode keeps borders and the gauge visible.

## Tokens

All tokens are custom properties on `:root`.

| Group | Tokens |
|---|---|
| Surfaces | `--color-canvas` (the desk), `--color-surface` (panels), `--color-sunken`, `--color-field`, `--color-paper` (contract text only), `--color-border`, `--color-border-strong`, `--color-control` (the edge of a field or button, at least 3:1) |
| Text | `--color-text`, `--color-text-muted`, `--color-text-faint` |
| Accent | `--color-accent`, `--color-on-accent`, `--color-accent-soft`, `--color-accent-line` |
| Severity | `--color-ok`, `--color-warn`, `--color-danger` and their `-soft` fills |
| Type | `--font-sans`, `--font-serif`, `--font-mono`; sizes `--text-xs` (13px) to `--text-3xl` (fluid, up to 44px); body is `--text-md` (16px) |
| Space | `--space-1` (4px) to `--space-16` (64px) |
| Shape | `--radius-sm` 5, `--radius-md` 7, `--radius-lg` 10, `--radius-pill` (gauges); `--shadow-paper`, `--shadow-float` (dialogs) |
| Layout | `--page-max` 1240px, `--page-gutter`, `--header-h` |
| Motion | `--dur-fast`, `--dur`, `--ease` (zero under `prefers-reduced-motion`) |

## Components

| Component | Classes | Notes |
|---|---|---|
| Header | `.site-header`, `.brand`, `.brand__mark`, `.network-nav`, `.network-switch`, `.partner-link` | Plain links to the three sites; `aria-current="page"` marks this one. Partners use `.partner-link`, in a `.partner-row` beside the assistant. |
| Hero | `.hero`, `.hero__title`, `.hero__lede`, `.hero__facts` | The facts line says what runs where, and that it isn't legal advice. |
| View switch | `.view-nav` | The views of one site, in its header; `aria-current="page"` marks the open one. |
| Card | `.card`, `.card--sunken` | A flat panel for a page section. |
| Paper | `.paper`, `textarea.paper-field` | Contract wording, and nothing else. |
| Section head | `.section-head`, `__title`, `__desc` | Serif title, one right-aligned status or action, description. |
| Label | `.label` | A small label over a value or a group, in sentence case. |
| Field | `.fieldset`, `.field`, `.field-row`, `.field__label-row`, `.field__optional`, `.field__hint` | Labels above inputs; optional fields say so. |
| Button | `.btn` + `.btn-primary` / `.btn-secondary` / `.btn-ghost`, `.btn-sm`, `.btn-block` | One primary per group. |
| Status | `.status-badge` + `neutral` / `low` / `medium` / `high`; `.count` | A coloured word. The scripts set these class names directly. |
| Reason code | `.chip` | A machine name in a list of them. |
| Stat | `.stat-grid`, `.stat-grid--3`, `.stat`, `.stat__value`, `.stat__sub` | Tabular figures, range underneath. |
| Gauge | `.gauge[data-level]` with `--value` 0–100, `.gauge__track`, `.gauge__fill`, `.gauge__scale` | Decorative (`aria-hidden`); the score is always printed as text too. |
| Callout | `.callout` + `tone-ok` / `tone-warn` / `tone-danger` (or `verify-ok` / `verify-warn` / `verify-bad`) | |
| Report block | `.report-block`, `.report-block__head` | A titled result inside a card. |
| List | `.clean-list` | Use `li.muted` for an empty-state line. |
| Finding | `.finding-card` + severity, `.finding-card__head`, `.finding-card__meta`, `.finding-redline` | An entry in a list: a clause flag with its suggested wording on paper. |
| Diff | `.redline-diff` with `.del` / `.add` / `.note` lines | |
| Table | `.table-wrap` around a `<table>`, `.num` cells | |
| Dialog | `dialog.modal`, `.modal-actions` | Scroll under the modal is contained. Name what can't be undone. |
| Footer | `.site-footer` | |
| Utilities | `.muted`, `.faint`, `.mono`, `.serif`, `.visually-hidden`, `.hidden`, `.mt-*`, `.cluster`, `.stack` | |

## Accessibility

- Text tokens meet WCAG AA on their surfaces in both schemes; severity is always labelled in words.
- Every interactive element gets a 2px accent `:focus-visible` ring; pages start with a skip link.
- The agent consent card keeps its fixed high-contrast colours from the upstream template.
