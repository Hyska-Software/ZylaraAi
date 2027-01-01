# Design review checklist

Run after building the page or before proposing the design.

## Specificity

- Could this page be for a different company with only the logo swapped? If
  yes, the direction is too generic.
- Does the visual vocabulary come from the subject (materials, artifacts,
  language, audience expectations)?
- Is there one memorable element and is the rest restrained?

## Typical generated defaults (check if they were intentional)

- [ ] Warm cream (`#F4F1EA`-like) + serif display + terracotta accent used by
      default.
- [ ] Near-black background + a single bright accent.
- [ ] Broadsheet look with hairline rules, zero radius, dense columns.
- [ ] Identical rounded cards for every section, one radius everywhere, same
      soft gray shadow.
- [ ] All-caps eyebrow above headings; numbered markers on non-sequence content.
- [ ] "A · B · C" meta strings; "→" on links; tiny monospace data labels.
- [ ] Fade-and-slide-up entrance on every section; hover on every card.

If one was a deliberate choice for this brief, keep it.

## Typography

- [ ] Typefaces are chosen deliberately (not default Inter/system for its own
      sake); at most two families with distinct roles.
- [ ] Scale and weights clear: H1 > H2 > body > caption; no 16px-everything.
- [ ] Body line length < 80 chars for sans; serif slightly wider with more
      line-height.
- [ ] Controls, tabs, labels and buttons have deliberate type sizes.
- [ ] No single word italicized/bold/colored inside a headline for emphasis.

## Layout and color

- [ ] Base background is an explicit choice (white/off-white/gray/dark/tinted);
      implemented exactly, not warmed up or muted.
- [ ] Spacing scale is consistent (4/8 based); section rhythm varies on long
      pages.
- [ ] Container model is intentional: not cards inside cards or giant rounded
      wrappers around every band.
- [ ] Palette has contrast: text 4.5:1 on its background; interactive elements
      distinguishable in hover/focus/disabled.
- [ ] Accent is used sparingly for the primary action and one or two signals.

## Content and interaction

- [ ] Every visible string helps the user; no filler subtitles.
- [ ] Primary action is obvious; secondary actions do not compete.
- [ ] Buttons name the outcome; the result state matches the action name.
- [ ] Errors explain what happened and how to fix it; empty states suggest a
      next step.
- [ ] Loading, empty, error and long-content states are covered.

## Accessibility and responsiveness

- [ ] Semantic headings, landmarks, labels, alt text.
- [ ] Visible keyboard focus (`:focus-visible`); focus order is logical.
- [ ] Icon-only buttons have `aria-label`; toggles expose state.
- [ ] `prefers-reduced-motion` respected for non-essential motion.
- [ ] Layout works at 360px width and at 1440px; no horizontal scroll.

## Screenshot review (when a browser is available)

- [ ] Capture desktop and mobile screenshots; compare to the design plan.
- [ ] Fix visible drift: spacing, alignment, type size, color, overflow.
- [ ] Remove temporary screenshots/QA artifacts before handing off.
