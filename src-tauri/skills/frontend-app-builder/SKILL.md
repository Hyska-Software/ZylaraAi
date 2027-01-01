---
name: frontend-app-builder
description: Use when building a polished frontend app, dashboard or landing page in a workspace: design spec, tokens, components, implementation and browser verification.
---

# Frontend app builder

Build a real, usable frontend in the workspace that matches a deliberate design
spec. Combine this skill with `frontend-design` for the visual direction and
`webapp-testing` for browser verification.

## 1. Plan before coding

Write a short spec (in the reply or `docs/design/<slug>.md` when the user wants
a file):

- Goal, audience, primary task, required screens/states (loading, empty, error,
  long content, mobile).
- Design tokens: palette (background, surface, text, muted, border, accent,
  semantic), type scale, spacing, radii, shadows, motion.
- Component inventory: which families exist (buttons, inputs, rows, panels,
  tables, charts, modals…) and their variants; avoid one-off copied markup.
- File plan: app shell, routing/pages, feature modules, shared primitives, data
  layer, styles.

Choose the stack from the repo first. For a new complex app default to
**React + Vite** with the repo's package manager; for a tiny static page use
plain HTML/CSS/JS. Read `references/app-architecture.md` for the structure.

## 2. Implement in slices

1. Scaffold the app and tokens (`index.html`, entry, global CSS with variables
   for the palette/type/spacing).
2. Build the shell (navigation, layout regions) and the first viewport/primary
   screen.
3. Build each feature region with small focused components and shared
   primitives; keep state local unless it is truly shared.
4. Real content: realistic sample data in a separate module; empty/loading/error
   states; keyboard support and ARIA names.
5. Assets: create SVG illustrations/icons inline or with the `imagens` skill
   (no placeholder stock). No bundler-only magic that breaks the browser preview.

Respect the repo conventions (lint, formatting, file icons, i18n, component
library) when the project already has them.

## 3. Verify in the browser

- Start the dev server with `run_command` (`run_in_background: true` when long),
  or use the project's preview/build output.
- Use the Zylara browser tools when `browserUse` is enabled (`computer_observe`
  → `computer_act`, see `browser-automation`), otherwise Playwright via
  `webapp-testing`; if neither is available, run the build and say what was not
  visually checked.
- Check: the primary task works, no console errors, responsive at mobile width,
  focus visible, no layout overflow, loading/empty/error states.
- Compare against the design tokens (spacing, type, colors) and fix drift.
- Run the project's checks (`run_checks` or `typecheck`/`lint`/`build`).
- Remove temporary QA screenshots/files before finishing.

## 4. Report

What was built (routes/screens), stack choice, where the tokens live, how it
was verified (commands, browser checks, screenshots if useful) and what remains
(unimplemented states, known gaps).
