# ScopeGuard Design System

One look for the three ScopeGuard sites. Plain CSS, no build step, no web fonts, no external requests.

| File | What it is |
|---|---|
| `scopeguard.css` | Tokens, base styles, layout helpers, components and utilities, in cascade layers. |
| `assistant.css` | Themes the official agent runtime (`runtime/ui.js`) with the same tokens. Unlayered, so it beats the runtime's injected styles. |
| `styleguide.html` | Every component on one page, in all three site accents. Open it from this folder. |

Each site serves identical copies as `./scopeguard.css` and `./assistant.css`, and keeps only its page layout in its own `styles.css`. `tests/regressions.test.mjs` fails when a copy drifts. After editing here:

```bash
for site in scope-desk rate-benchmarker clause-guard; do cp packages/scopeguard-design/{scopeguard,assistant}.css "sites/$site/"; done
```

Load order on every page: `scopeguard.css`, then `styles.css`, then `assistant.css`.

## Principles

1. **A contract on a desk.** Paper surfaces, ink text, hairline rules. A serif for headings that reads like a document; a sans for the interface; tabular mono for every number, hour range, hash and short code.
2. **Same rules, different desks.** One accent per site, set with `<html data-site="…">`: `desk` indigo, `rates` green, `clauses` oxblood. Everything else is shared.
3. **Severity is universal.** `low` / `medium` / `high` are green / amber / red on every site, and always carry a text label, never colour alone. Bands follow the engine: low < 25, medium 25–49, high ≥ 50.
4. **Deterministic first.** The audit, numbers and redlines lead; the assistant sits last on each page.
5. **Light and dark.** `color-scheme: light dark` with `light-dark()` tokens follows the visitor's system setting. Forced-colours mode keeps borders and the gauge visible.

## Tokens

All tokens are custom properties on `:root`.

| Group | Tokens |
|---|---|
| Surfaces | `--color-canvas`, `--color-surface`, `--color-sunken`, `--color-border`, `--color-border-strong` |
| Text | `--color-text`, `--color-text-muted`, `--color-text-faint` |
| Accent | `--color-accent`, `--color-on-accent`, `--color-accent-soft`, `--color-accent-line` |
| Severity | `--color-ok`, `--color-warn`, `--color-danger` and their `-soft` fills |
| Type | `--font-sans`, `--font-serif`, `--font-mono`; sizes `--text-2xs` (11px) to `--text-3xl` (fluid, up to 44px) |
| Space | `--space-1` (4px) to `--space-16` (64px) |
| Shape | `--radius-sm` 6, `--radius-md` 10, `--radius-lg` 14, `--radius-pill`; `--shadow-sheet`, `--shadow-float` |
| Layout | `--page-max` 1240px, `--page-gutter`, `--header-h` |
| Motion | `--dur-fast`, `--dur`, `--ease` (zero under `prefers-reduced-motion`) |

## Components

| Component | Classes | Notes |
|---|---|---|
| Header | `.site-header`, `.brand`, `.brand__mark`, `.network-nav`, `.network-switch`, `.partner-link` | The switch shows the three sites; `aria-current="page"` marks this one. Partners use the dashed `.partner-link`. |
| Hero | `.hero`, `.hero__eyebrow`, `.hero__title`, `.hero__lede`, `.chip` | Chips state trust facts (runs locally, not legal advice). |
| Stepper | `.stepper` | Numbered in-page workflow links. |
| Card | `.card`, `.card--sunken` | Every page section. |
| Section head | `.section-head`, `__title`, `__step`, `__desc` | Step number, serif title, one right-aligned badge or action, description. |
| Field | `.fieldset`, `.field`, `.field-row`, `.field__label-row`, `.field__optional`, `.field__hint` | Labels above inputs; optional fields say so. |
| Button | `.btn` + `.btn-primary` / `.btn-secondary` / `.btn-ghost`, `.btn-sm`, `.btn-block` | One primary per group. |
| Badge | `.status-badge` + `neutral` / `low` / `medium` / `high` / `info`; `.count` | The scripts set these class names directly. |
| Stat | `.stat-grid`, `.stat-grid--3`, `.stat`, `.stat__value`, `.stat__sub` | Value in mono, range underneath. |
| Gauge | `.gauge[data-level]` with `--value` 0–100, `.gauge__track`, `.gauge__fill`, `.gauge__scale` | Decorative (`aria-hidden`); the score is always printed as text too. |
| Callout | `.callout` + `tone-ok` / `tone-warn` / `tone-danger` (or `verify-ok` / `verify-warn` / `verify-bad`) | |
| Report block | `.report-block`, `.report-block__head` | A titled result inside a card. |
| List | `.clean-list` | Use `li.muted` for an empty-state line. |
| Finding | `.finding-card` + severity, `.finding-card__head`, `.finding-card__meta`, `.finding-redline` | A clause flag with its suggested redline. |
| Diff | `.redline-diff` with `.del` / `.add` / `.note` lines | |
| Table | `.table-wrap` around a `<table>`, `.num` cells | |
| Dialog | `dialog.modal`, `.modal-actions` | Scroll under the modal is contained. Name what can't be undone. |
| Footer | `.site-footer` | |
| Utilities | `.muted`, `.faint`, `.mono`, `.serif`, `.visually-hidden`, `.hidden`, `.mt-*`, `.cluster`, `.stack` | |

## Accessibility

- Text tokens meet WCAG AA on their surfaces in both schemes; severity is always labelled in words.
- Every interactive element gets a 2px accent `:focus-visible` ring; pages start with a skip link.
- The agent consent card keeps its fixed high-contrast colours from the upstream template.
