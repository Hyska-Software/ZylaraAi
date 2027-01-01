# Chart chooser reference

## Decision table

| Goal | Best chart | Also acceptable | Avoid |
| --- | --- | --- | --- |
| Compare values across categories | vertical bar | horizontal bar for long labels, dot plot | pie, 3D, radar |
| Rank items | sorted horizontal bar | table with bars | unsorted bars |
| Trend over time | line | area for cumulative totals | pie per period, too many series |
| Several series over time | multi-line (≤ 5) | small multiples | > 6 lines without grouping |
| Part-to-whole (few slices) | pie ≤ 5–7 slices or stacked bar | 100% stacked bar | pie with many slices, exploded slices |
| Distribution | histogram (bar of bins) | box plot, strip plot | line of raw values |
| Correlation | scatter | bubble with size legend | connecting points in arbitrary order |
| Matrix / heat | heatmap | table with color scale | rainbow scale for ordered data |
| Progress toward target | gauge / progress bar | stat with target and delta | gauge without a target |
| Funnel / stages | funnel / steps | table with conversion % | funnel of unrelated items |
| Single headline metric | stat (value + comparison) | big number in a text block | chart with one point |
| Range / uncertainty | line with band, error bars, candlestick | table with min/max | hiding variance |

## Design rules

- **Bars**: start at zero; sort by value (descending) or logical order; gap
  between bars ~ half the band.
- **Lines**: time on x-axis ascending; ≤ 5 series without grouping; direct
  labels at line ends beat legends for small counts; don't smooth raw data.
- **Pies**: only for part-to-whole with ≤ 5–7 slices; largest slice first (or
  natural order); show percentages; slices sum to 100%.
- **Scatter**: label axes with units; annotate outliers; avoid implying
  causation.
- **Heatmaps**: sequential color ramp for magnitude (single hue, light → dark);
  include a legend with values; group rows meaningfully.
- **Colors**: accessible palette; avoid red/green-only encoding; don't use color
  to encode the same thing as bar length.
- **Labels**: title states the takeaway or what is shown; units in the axis
  title (e.g. "Revenue (R$ thousands)"); date/period and source below.

## Limits in Zylara GenUI

- `chart`: `bar|line|area|pie`, 2–60 data points, one `value` per label,
  optional `suffix`, requires a `title`.
- `table`: up to 8–10 columns and many rows; compact.
- `heatmap`: 2–10 columns, 1–12 rows.
- `scatter`: 2–40 points. `radar`: 3–8 axes. `candlestick`: 2–30 items.
- `gauge`: one value vs a target. `funnel`: 2–8 stages. `waterfall`: 2–12 items.
- Validate the complete block with `validate_ui` before emitting.

## Beyond GenUI

- HTML/SVG artifact: hand-built `<svg>` with zero baseline, labels and title.
- Charts in documents: put the data table in the artifact; keep chart images
  only when the format supports them.
- Large datasets: aggregate in `run_code`/`run_command` first, chart the summary
  (top 10 + "other", monthly totals, etc.) and state the aggregation.

## Common mistakes

- Pie chart with 12 slices or a pie where categories do not sum to a whole.
- Truncated bar axis exaggerating differences.
- Mixing currencies/units on one axis.
- Chart of a single data point (use `stat` or a headline sentence).
- Unlabeled axes, missing units, or a title like "Chart".
- Too many colors/series; time axis out of order.
