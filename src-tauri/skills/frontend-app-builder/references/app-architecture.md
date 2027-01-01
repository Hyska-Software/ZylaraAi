# Frontend app architecture reference

## Suggested layout (React + Vite)

```
index.html
package.json
vite.config.ts
src/
  main.tsx
  App.tsx                 # composition only: providers + routes/shell
  styles/
    tokens.css            # CSS variables: colors, type, spacing, radii, shadows
    global.css            # reset, base elements, utilities
  components/ui/          # shared primitives: Button, Input, Card, Badge, Dialog…
  features/
    dashboard/            # feature module: pages, components, hooks, data
    settings/
  lib/
    api.ts                # data access (fetch wrappers)
    format.ts             # dates, numbers, currency
    cn.ts                 # className helper
  data/
    sample.ts             # realistic sample data for demos
```

Rules:

- `App` composes; feature logic lives in its feature folder.
- Reused controls become primitives with explicit variants (`primary`,
  `secondary`, `ghost`, `danger`, sizes) — no duplicated className strings.
- Styles: tokens via CSS variables, then component classes/utility classes.
  Avoid inline hex values scattered in components.
- State: local `useState` first; lift only when shared; no global store for a
  prototype unless the repo already has one.
- Accessibility: buttons are `<button>`, links are `<a>`, labels tie to inputs,
  dialogs trap focus and close on Escape, icons-only buttons get `aria-label`.

## Plain HTML/CSS/JS variant

For single-page deliverables: one `index.html` plus `styles.css` and `app.js`
(or a single file when it has to be portable). Use CSS custom properties for
tokens, semantic landmarks, `<template>`/`<dialog>` where useful, and no build
step.

## Data and states

- Provide a data module with realistic sample data; keep it separate from UI.
- Render explicit `loading`, `empty`, `error` and `success` states.
- Validate forms and show messages next to the field; disable submit while
  pending.
- Formats: dates and numbers through `Intl`/utilities; keep locale consistent.

## Styling details that read as finished

- 8px spacing rhythm; consistent vertical rhythm between sections.
- A clear type scale (e.g. 12/14/16/20/28/40) with line-heights 1.2–1.6.
- Focus ring: `outline: 2px solid var(--accent); outline-offset: 2px`.
- Transitions 120–240 ms; honor `prefers-reduced-motion`.
- Empty containers are explicit states, not blank boxes.

## Verification checklist

- [ ] `npm run build` (or the project command) succeeds; typecheck/lint pass.
- [ ] Dev server loads without console errors.
- [ ] Primary flow works with keyboard only.
- [ ] Mobile (360px) and desktop (1440px) layouts have no overflow.
- [ ] Loading/empty/error states reachable and readable.
- [ ] No leftover QA files or debug logs.
