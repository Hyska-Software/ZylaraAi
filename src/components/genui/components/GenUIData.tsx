import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { asStringArray, chartFromProps, propArray, propString, type GenUIValue } from '@/lib/genui/schema';
import { tableColumnLayout } from '@/lib/tableLayout';
import { ChartSvg } from '../ChartSvg';
import type { GenUINodeProps } from './GenUILayout';

/* ------------------------------- table ------------------------------- */

export function GenUITable({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const columns = asStringArray(props?.columns);
  const rows = propArray(props, 'rows') ?? [];
  const caption = propString(props, 'caption');

  if (!columns.length || !rows.length) {
    return (
      <p className="rounded-xl border border-border bg-surface px-3 py-2.5 text-xs text-foreground-subtle">
        {t('table.empty')}
      </p>
    );
  }

  const header = columns.length ? columns : asStringArray(rows[0]);
  const cellText = (cell: GenUIValue): string =>
    typeof cell === 'string' || typeof cell === 'number' || typeof cell === 'boolean' ? String(cell) : '';
  const textRows = [
    header,
    ...rows.map((row) => (Array.isArray(row) ? (row as GenUIValue[]).map(cellText) : [])),
  ];
  const layout = tableColumnLayout(textRows, header.length);
  const style = { '--zylara-table-cols': layout.columns } as CSSProperties;

  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <div className="max-h-[420px] overflow-auto">
        <table
          className="zylara-table-balanced table-fixed w-full border-collapse text-left text-[12.5px]"
          style={style}
        >
          {caption ? <caption className="px-3 py-2 text-left text-[11px] text-foreground-subtle">{caption}</caption> : null}
          {layout.columns > 0 ? (
            <colgroup>
              {layout.widths.map((width, index) => (
                <col key={index} style={{ width: `${width}%` }} />
              ))}
            </colgroup>
          ) : null}
          <thead className="sticky top-0 z-10 bg-surface">
            <tr>
              {header.map((column, index) => (
                <th
                  key={`${column}-${index}`}
                  scope="col"
                  className="break-words border-b border-border px-3 py-2 font-semibold text-foreground"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {textRows.slice(1).map((cells, rowIndex) => (
              <tr key={rowIndex} className="odd:bg-surface-raised even:bg-surface/50">
                {header.map((_, cellIndex) => (
                  <td
                    key={cellIndex}
                    className="break-words border-b border-border px-3 py-2 align-top text-foreground-muted last:border-b-0"
                  >
                    {cells[cellIndex] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ------------------------------- chart ------------------------------- */

export function GenUIChart({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const { chart, error } = chartFromProps(props);
  const title = propString(props, 'title') || chart?.title;

  if (!chart) {
    return (
      <div className="rounded-xl border border-border bg-surface px-3 py-2.5 text-xs text-foreground-subtle">
        {error ?? t('chart.invalid')}
      </div>
    );
  }

  return (
    <div className={cn('rounded-xl border border-border bg-surface-raised p-3.5')}>
      {title ? <h4 className="mb-3 text-[12.5px] font-semibold tracking-tight text-foreground">{title}</h4> : null}
      <ChartSvg spec={{ ...chart, title: chart.title ?? title }} />
    </div>
  );
}
