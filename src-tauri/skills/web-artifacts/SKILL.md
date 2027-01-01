---
name: web-artifacts
description: Use when building a self-contained HTML page or interactive artifact for Chat or a workspace: single-file HTML/CSS/JS with inline data, theme-aware styles and no external dependencies by default.
---

# Web artifacts (single-file HTML)

Build a complete, self-contained `index.html` (or `report.html`) that opens in
Zylara's artifacts panel and in any browser. Read
`references/artifact-recipes.md` for ready-made patterns.

## How the preview works

- In Chat, deliver the file with `create_file("name.html", html, "text/html")`;
  in Code write it in the workspace (`write_file`). The artifacts panel renders
  HTML in a **sandboxed iframe** (`sandbox="allow-scripts"`): scripts run, but
  there is **no same-origin** — no cookies, `localStorage`, `window.parent`
  access, or app APIs.
- The preview injects theme CSS variables and `color-scheme` (light/dark):
  use `var(--background)`, `var(--surface)`, `var(--foreground)`,
  `var(--foreground-muted)`, `var(--border)`, `var(--accent)`,
  `var(--font-sans)`, `var(--font-mono)` with sensible fallbacks. Never bake in
  a dark-only or light-only palette when the tokens can adapt.
- Keep it **self-contained by default**: inline CSS/JS and embedded data; no
  CDN scripts, fonts or `fetch` on external URLs (may be blocked or offline).
  External requests are allowed only when the user asks for them, with a
  graceful fallback when offline.
- The preview auto-sizes to the content with a minimum of 240 px and a maximum
  of 1200 px (taller pages scroll inside the frame).

## Structure

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Report title</title>
  <style>
    :root { color-scheme: light dark; }
    body { margin: 0; padding: 20px; font-family: var(--font-sans, system-ui); background: var(--background, #fff); color: var(--foreground, #111); }
    ...
  </style>
</head>
<body>
  <main>…</main>
  <script>/* inline, vanilla JS */</script>
</body>
</html>
```

## Build checklist

- [ ] Single file; `<meta charset>` and viewport; semantic landmarks
      (`<main>`, `<h1>`…), `lang` set.
- [ ] Styles at the top; layout responsive to narrow widths; no horizontal
      scroll.
- [ ] All data embedded (const array/JSON in `<script>` or an HTML table);
      no network needed to render.
- [ ] Interactivity (filters, tabs, calculators, sorting) works with keyboard;
      buttons are `<button>` with labels.
- [ ] Charts: inline SVG or `<canvas>` drawn from the embedded data with axis
      labels and units (see `data-visualization`).
- [ ] Accessible: contrast, focus visible, alt/aria labels, reduced-motion
      respected.
- [ ] Validate: parse the JS (run `node --check` on extracted script or keep the
      script simple), check the first `<html>` bytes, open in a browser/Playwright
      when available (`webapp-testing`) and verify no console errors.
- [ ] Print-friendly when the user mentions PDF/printing (`@media print`).

## When to use a workspace app instead

If the artifact needs routing, state management, build tooling or many pages,
use the `frontend-app-builder` skill in Code instead of one big file.
