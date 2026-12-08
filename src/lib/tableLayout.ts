/**
 * Deterministic column sizing shared by Markdown and GenUI tables.
 *
 * Browser `table-layout: auto` lets the longest cell claim most of the width,
 * which squeezes short headers until they wrap one word per line. We compute
 * bounded percentage widths from the rendered text instead: long content still
 * gets more room, but every column keeps a readable floor and no single column
 * can starve the others.
 */

export interface TableColumnLayout {
  /** Number of logical columns (row cells plus explicit count, when provided). */
  columns: number;
  /** Percentages rounded to one decimal; the sum is 100 when columns exist. */
  widths: number[];
}

const MAX_WEIGHT = 64;
const MIN_WEIGHT = 8;
const MIN_SHARE = 12;
const MAX_SHARE_TWO = 72;
const MAX_SHARE_THREE = 60;
const MAX_SHARE_WIDE = 45;

function measureCell(value: string | undefined): number {
  if (!value) return 0;
  return Math.min(value.replace(/\s+/g, ' ').trim().length, MAX_WEIGHT);
}

/** Distributes the extra above the floor proportionally up to the ceiling. */
function balanceShares(weights: number[], minShare: number, maxShare: number): number[] {
  const shares = weights.map(() => minShare);
  let free = weights.map((_, index) => index);
  let budget = 100 - weights.length * minShare;

  while (free.length && budget > 0) {
    const totalWeight = free.reduce((total, index) => total + weights[index], 0);
    let clamped = false;

    for (const index of [...free]) {
      if (minShare + (weights[index] / totalWeight) * budget < maxShare) continue;
      shares[index] = maxShare;
      budget -= maxShare - minShare;
      free = free.filter((candidate) => candidate !== index);
      clamped = true;
    }

    if (!clamped) {
      for (const index of free) {
        shares[index] = minShare + (weights[index] / totalWeight) * budget;
      }
      break;
    }
  }

  return shares;
}

/**
 * Computes column widths from the textual content of `rows`.
 *
 * `columnCount` is used when ragged rows or `colspan` need more logical columns
 * than any single row exposes. Weights are capped so one long token cannot
 * dictate the whole layout; the floor/ceiling water-fill keeps narrow columns
 * legible without letting wide columns take over.
 */
export function tableColumnLayout(
  rows: readonly (readonly string[])[],
  columnCount = 0,
): TableColumnLayout {
  const columns = rows.reduce(
    (count, row) => Math.max(count, row.length),
    columnCount,
  );
  if (columns <= 0) return { columns: 0, widths: [] };
  if (columns === 1) return { columns: 1, widths: [100] };

  const weights = Array.from({ length: columns }, (_, index) => {
    let longest = 0;
    for (const row of rows) longest = Math.max(longest, measureCell(row[index]));
    return Math.max(MIN_WEIGHT, longest);
  });

  const minShare = Math.min(MIN_SHARE, 100 / columns);
  const maxShare =
    columns === 2 ? MAX_SHARE_TWO : columns === 3 ? MAX_SHARE_THREE : MAX_SHARE_WIDE;

  const widths = balanceShares(weights, minShare, maxShare).map(
    (share) => Math.round(share * 10) / 10,
  );
  const widest = widths.indexOf(Math.max(...widths));
  widths[widest] = Math.round((widths[widest] + 100 - widths.reduce((total, width) => total + width, 0)) * 10) / 10;

  return { columns, widths };
}
