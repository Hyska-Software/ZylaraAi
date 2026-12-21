import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { asStringArray, chartFromProps, propArray, propString, type GenUIValue } from '@/lib/genui/schema';
import { numericColumns } from '../genuiVariants';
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
      <div className="genui-empty genui-reveal px-3 py-2.5 text-xs">
        {t('table.empty')}
      </div>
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
  const numeric = numericColumns(textRows.slice(1), header.length);

  return (
    <div className="genui-card genui-reveal overflow-hidden">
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
                  className={cn(
                    'break-words border-b border-border px-3 py-2 font-semibold text-foreground',
                    numeric[index] && 'text-right',
                  )}
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {textRows.slice(1).map((cells, rowIndex) => (
              <tr
                key={rowIndex}
                style={{ '--genui-index': Math.min(rowIndex, 10) } as CSSProperties}
                className="genui-table-row odd:bg-surface-raised even:bg-surface/50 hover:bg-accent-soft/35"
              >
                {header.map((_, cellIndex) => (
                  <td
                    key={cellIndex}
                    className={cn(
                      'break-words border-b border-border px-3 py-2 align-top text-foreground-muted last:border-b-0',
                      numeric[cellIndex] && 'genui-table-meta text-right tabular-nums text-foreground',
                    )}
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
      <div className="genui-empty genui-reveal px-3 py-2.5 text-xs">
        {error ?? t('chart.invalid')}
      </div>
    );
  }

  return (
    <div className="genui-card genui-reveal genui-viz">
      <div className="genui-card-body flex flex-col gap-3.5">
        {title ? <h4 className="text-[12.5px] font-semibold tracking-tight text-foreground">{title}</h4> : null}
        <ChartSvg spec={{ ...chart, title: chart.title ?? title }} />
      </div>
    </div>
  );
}
