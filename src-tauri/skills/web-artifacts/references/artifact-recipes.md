# Artifact recipes

Self-contained snippets for a single HTML file. Use semantic HTML, the theme
CSS variables and inline data.

## 1. Dashboard with KPI cards and a table

```html
<main class="wrap">
  <header>
    <h1>Q3 Revenue</h1>
    <p class="muted">Source: finance export · 2026-10</p>
  </header>
  <section class="kpis" aria-label="Key metrics">
    <article class="kpi"><span>Revenue</span><strong>R$ 4.82M</strong><em>+18% QoQ</em></article>
    <article class="kpi"><span>Churn</span><strong>1.4%</strong><em>−0.3 pt</em></article>
  </section>
  <table>
    <thead><tr><th scope="col">Product</th><th scope="col">Revenue</th></tr></thead>
    <tbody id="rows"></tbody>
  </table>
</main>
<style>
  .wrap{max-width:860px;margin:0 auto;padding:24px;display:grid;gap:20px}
  .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}
  .kpi{display:grid;gap:4px;padding:14px;border:1px solid var(--border,#ddd);border-radius:10px;background:var(--surface,#fff)}
  .kpi span{font-size:12px;color:var(--foreground-muted,#666)}
  .kpi strong{font-size:24px}
  .kpi em{font-size:12px;color:var(--success,#1a7f37);font-style:normal}
  table{width:100%;border-collapse:collapse}
  th,td{padding:6px 8px;border-bottom:1px solid var(--border,#ddd);text-align:left}
</style>
<script>
  const rows = [["Platform", 2910000], ["Integrations", 1180000], ["Services", 730000]];
  const format = (n) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  document.getElementById("rows").innerHTML = rows
    .map(([name, value]) => `<tr><td>${name}</td><td>${format(value)}</td></tr>`)
    .join("");
</script>
```

## 2. Inline SVG bar chart

Use directly in the HTML (no library): bars start at a **zero baseline**, with
value labels and axis labels. Scale:

```js
const width = 480, height = 220, pad = 32;
const max = Math.max(...data.map((d) => d.value));
const bar = (width - pad * 2) / data.length;
const y = (value) => height - pad - (value / max) * (height - pad * 2);
```

Render `<rect>` per value, `<text>` for labels/values, a baseline `<line>`, and
a `<title>` inside each bar for accessibility.

## 3. Filterable table

Embed rows as JSON; render `<tbody>` on input; include a count and an empty
state. Never build HTML with unescaped user text — use `textContent` or an
`escape()` helper.

## 4. Tabs or toggle panels

Use `<button role="tab" aria-selected>` + `<section role="tabpanel" hidden>`;
toggle `hidden` in JS and keep arrow-key navigation optional for small pages.

## 5. Interactive calculator

Inputs with `<label>`, `<input type="number" inputmode="decimal">`; recompute on
`input`; show units; validate ranges and show a message instead of `NaN`.

## 6. Quiz / checklist

A list of `<fieldset><legend>` questions with radio inputs; a "Check answers"
button marks correct/incorrect with text (not color alone); a `<noscript>` note.

## 7. Timeline or process

Ordered list `<ol class="timeline">` with dates in `<time datetime>`; use CSS
`border-left` and dots. Use numbering only when the content is a sequence.

## Data hygiene

- Escape untrusted strings; never interpolate raw HTML from data.
- Keep numbers in one unit; show the unit in the axis or header.
- Note the source and date under the chart/table.
- Make every interactive control reachable by keyboard with visible focus.
