---
name: data-visualization
description: Use when choosing or building a chart from data: pick the chart type from the question, encode values honestly, label axes and units, use accessible color and validate numbers before plotting.
---

# Data visualization

Turn data into a chart that answers a specific question honestly. Read
`references/chart-chooser.md` for the type selection table and limits.

## 1. Start from the question

Name the question before picking a chart: comparison between categories,
trend over time, distribution, ranking, part-to-whole, correlation, or progress
toward a target. The question dictates the chart type; the data size and format
dictate the implementation.

## 2. Validate the data first

- Recompute totals, shares and deltas yourself; check units (currency, %,
  thousands), date ranges and missing values.
- Remove duplicates, normalize keys, state the period and source.
- Do not chart numbers you cannot source from the data the user gave you.

## 3. Choose the chart

| Question | Chart | Notes |
| --- | --- | --- |
| Compare categories / ranking | bar (horizontal if long labels) | zero baseline, sort by value |
| Trend over time | line (area for cumulative volume) | time axis ascending, intervals even |
| Part-to-whole | bar or stacked bar; pie only with ≤ 5–7 slices | pie slices must sum to 100% |
| Correlation | scatter | label axes, don't imply causation |
| Matrix / two dimensions | heatmap | consistent color scale and legend |
| Progress vs target | gauge / progress | value + target clearly stated |
| Single headline number | stat | include comparison and units |
| Stages of a process | funnel / steps | show values and conversion |

Full matrix with anti-patterns: `references/chart-chooser.md`.

## 4. Implement

- **Chat (GenUI)**: use a `ui` block with `chart` (`bar|line|area|pie`, 2–60
  points, `title`, `suffix`), `table`, `heatmap`, `scatter`, `radar`,
  `candlestick`, `gauge`, `funnel`, `waterfall` or `stat`; follow the component
  limits and design rules from the contract and call `validate_ui` before
  emitting.
- **HTML/SVG artifact** (`web-artifacts`): inline SVG/CSS chart with no external
  library; or a workspace chart module in the app.
- **Documents** (PDF/DOCX/XLSX): generate the numeric table and a simple chart;
  reuse the `office-*`/`pdf` skills.

## 5. Honesty and accessibility

- Bars start at zero; no truncated bar axes. Line charts may zoom only when the
  axis is clearly marked.
- Consistent scales and units; no 3D, no area distortion; aggregate large
  series instead of plotting noise.
- Label axes with units; put the source, period and last update near the chart.
- Do not rely on color alone (add labels/markers/patterns); use a palette with
  contrast; order colors meaningfully for ordered data.
- Every chart needs a title that states what it shows; tables are better for
  exact values and small datasets.

## 6. Verify

Recompute the plotted values from the source data, check the chart renders
(`validate_ui` or a browser preview), confirm the takeaway in one sentence, and
state the caveats (missing data, small sample, estimates).
