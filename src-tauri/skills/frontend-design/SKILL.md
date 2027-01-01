---
name: frontend-design
description: Use when designing a new UI or redesigning an existing page: aesthetic direction, design tokens, typography, layout, copy and accessibility before writing frontend code.
---

# Frontend design direction

Approach the UI as a design lead giving the product a distinct point of view
that fits its subject. Avoid the generic defaults that make a page feel
templated. Read `references/design-review.md` before finalizing.

## 1. Ground the design in the subject

Name the product/subject, the audience and the page's main job before choosing
anything visual. If the brief does not say, infer a plausible subject and confirm
it in one sentence. A dashboard for finance analysts and a toy shop need
different type, density and color.

## 2. Plan the visual system (short, written down)

Write a compact plan first:

- **Palette**: 4–6 named values (background, surface, text, muted, accent,
  semantic) as hex; state whether the base is white, off-white, gray, dark or
  tinted.
- **Type**: one or two families with clearly different roles; a type scale
  (size/weight/line-height); body line length under ~80 characters.
- **Layout**: one-sentence concept plus an ASCII wireframe; alignment and
  spacing scale (4/8-based); container model (bands, lists, tables, rails,
  cards only where they carry meaning).
- **Principles**: 3–5 choices that make this page specific — and what you are
  deliberately not doing.
- **Motion**: at most one orchestrated moment (page-load reveal); micro
  transitions on interaction are fine.

Review the plan against the brief and generic defaults (see reference); revise
anything that reads like a default you would use for any similar page.

## 3. Avoid the common generated-design tells

- Warm cream background + high-contrast serif + terracotta accent used as a
  default (fine only if the brief actually asks for it).
- Near-black background with a single acid-green accent; big-number hero with
  tiny label and gradient accent; bento grids of identical rounded cards with
  the same soft shadow.
- All-caps eyebrows above every heading, number labels (01/02/03) on content
  that is not a sequence, "→" appended to every link, monospace for small data
  labels, polished strings with "·" separators.
- Fade-and-slide-up on every section, hover transitions on every card.

## 4. Details that carry quality

- Structure is information: borders, dividers, numbers and labels only when
  they encode grouping, sequence or hierarchy.
- Actionable copy: buttons say what happens ("Save changes", not "Submit");
  the same action keeps the same name; errors explain what failed and how to fix
  it; empty states invite the next action.
- Accessibility floor: semantic elements, visible keyboard focus, accessible
  names on icon buttons, 4.5:1 text contrast, reduced-motion respected,
  responsive to mobile widths.
- Visual hierarchy first: one focal point per viewport; spend boldness in one
  place and keep the rest quiet.
- Real content over lorem ipsum; realistic numbers and labels when the user has
  not provided copy.

## 5. Verify

When a browser is available (Zylara browser tools or Playwright — see
`webapp-testing`), screenshot the page at desktop and mobile widths and compare
against the plan; fix drift in spacing, type and color before finishing.
Report the design choices briefly and what is still open.
