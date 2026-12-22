import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '@/lib/i18n/format';
import {
  asStringArray,
  propArray,
  propNumber,
  propObjectArray,
  propString,
} from '@/lib/genui/schema';
import {
  VIZ_COLORS,
  VIZ_VIEW_WIDTH as VIEW_WIDTH,
  formatDelta,
  formatValue,
  niceDomain,
  niceMax,
  truncateLabel,
} from '../chartPrimitives';
import type { GenUINodeProps } from './GenUILayout';

/* ------------------------------------------------------------------ */
/* Shared frame + accessible table                                     */
/* ------------------------------------------------------------------ */

/** Moldura de visualização (superfície Clesson + reveal). */
function VizFrame({ title, caption, children }: { title: string; caption: string; children: ReactNode }) {
  return (
    <figure className="genui-card genui-reveal genui-viz flex w-full min-w-0 flex-col gap-2.5">
      <div className="genui-card-body flex min-w-0 flex-col gap-2.5">
        {title ? <h4 className="text-[12.5px] font-semibold tracking-tight text-foreground">{title}</h4> : null}
        {children}
        {caption ? <figcaption className="text-[11px] leading-relaxed text-foreground-subtle">{caption}</figcaption> : null}
      </div>
    </figure>
  );
}

/**
 * Screen-reader view of a visualization. Charts are decorative SVGs; the data
 * must stay available as text (docs/GENUI.md §7).
 */
function VizTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: string[];
  rows: (string | number)[][];
}) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          {columns.map((column, index) => (
            <th key={index} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, rowIndex) => (
          <tr key={rowIndex}>
            {row.map((cell, cellIndex) =>
              cellIndex === 0 ? (
                <th key={cellIndex} scope="row">
                  {cell}
                </th>
              ) : (
                <td key={cellIndex}>{cell}</td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function VizEmpty({ message }: { message: string }) {
  return (
    <p className="genui-empty genui-reveal px-3 py-2.5 text-xs">{message}</p>
  );
}

/** Y-axis grid + tick labels shared by the cartesian visualizations. */
function AxisGrid({
  height,
  top,
  bottom,
  yOf,
  domain,
}: {
  height: number;
  top: number;
  bottom: number;
  yOf: (value: number) => number;
  domain: { min: number; max: number; step: number };
}) {
  const count = Math.max(1, Math.min(6, Math.round((domain.max - domain.min) / domain.step)));
  return (
    <g aria-hidden>
      {Array.from({ length: count + 1 }, (_, index) => {
        const value = domain.min + index * domain.step;
        const y = yOf(value);
        return (
          <g key={index}>
            <line
              x1={48}
              x2={VIEW_WIDTH - 12}
              y1={y}
              y2={y}
              stroke="var(--border)"
              strokeWidth={1}
              strokeDasharray={value === 0 ? undefined : '3 5'}
            />
            <text x={42} y={y + 3} textAnchor="end" fontSize={9.5} fill="var(--foreground-subtle)">
              {formatValue(value)}
            </text>
          </g>
        );
      })}
      <line
        x1={48}
        x2={VIEW_WIDTH - 12}
        y1={yOf(domain.min)}
        y2={yOf(domain.min)}
        stroke="var(--border-strong)"
        strokeWidth={1}
      />
      <line x1={48} x2={48} y1={top} y2={height - bottom} stroke="var(--border-strong)" strokeWidth={1} />
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* gauge                                                               */
/* ------------------------------------------------------------------ */

const GAUGE_START = 150;
const GAUGE_SWEEP = 240;

function polar(cx: number, cy: number, radius: number, degrees: number) {
  const radians = (degrees * Math.PI) / 180;
  return { x: cx + radius * Math.cos(radians), y: cy + radius * Math.sin(radians) };
}

function arcPath(cx: number, cy: number, radius: number, from: number, to: number): string {
  const start = polar(cx, cy, radius, from);
  const end = polar(cx, cy, radius, to);
  const largeArc = Math.abs(to - from) > 180 ? 1 : 0;
  return `M${start.x},${start.y} A${radius},${radius} 0 ${largeArc} 1 ${end.x},${end.y}`;
}

export function GenUIGauge({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const caption = propString(props, 'caption');
  const suffix = propString(props, 'suffix');
  const value = propNumber(props, 'value');
  const min = propNumber(props, 'min', 0) ?? 0;
  const max = propNumber(props, 'max', 100) ?? 100;
  const target = propNumber(props, 'target');
  const label = title || t('gauge.aria');

  if (value === undefined || !Number.isFinite(value) || !(max > min)) {
    return <VizEmpty message={t('gauge.invalidRange')} />;
  }

  const width = 260;
  const height = 176;
  const cx = width / 2;
  const cy = 118;
  const radius = 84;
  const ratio = Math.min(1, Math.max(0, (value - min) / (max - min)));
  const targetRatio =
    target === undefined || !Number.isFinite(target)
      ? null
      : Math.min(1, Math.max(0, (target - min) / (max - min)));
  const targetPoint = targetRatio === null ? null : polar(cx, cy, radius, GAUGE_START + GAUGE_SWEEP * targetRatio);
  const targetInner = targetRatio === null ? null : polar(cx, cy, radius - 9, GAUGE_START + GAUGE_SWEEP * targetRatio);
  const targetOuter = targetRatio === null ? null : polar(cx, cy, radius + 9, GAUGE_START + GAUGE_SWEEP * targetRatio);
  const minPoint = polar(cx, cy, radius + 20, GAUGE_START);
  const maxPoint = polar(cx, cy, radius + 20, GAUGE_START + GAUGE_SWEEP);
  const ariaLabel =
    targetRatio === null
      ? `${label}: ${formatValue(value, suffix)}`
      : `${label}: ${formatValue(value, suffix)}, ${t('viz.target')} ${formatValue(target ?? 0, suffix)}`;

  return (
    <VizFrame title={title} caption={caption}>
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <title>{ariaLabel}</title>
        <path
          d={arcPath(cx, cy, radius, GAUGE_START, GAUGE_START + GAUGE_SWEEP)}
          fill="none"
          stroke="var(--border)"
          strokeWidth={11}
          strokeLinecap="round"
        />
        {ratio > 0 ? (
          <path
            d={arcPath(cx, cy, radius, GAUGE_START, GAUGE_START + GAUGE_SWEEP * ratio)}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={11}
            strokeLinecap="round"
            pathLength={1}
            data-genui-anim="draw"
          />
        ) : null}
        {targetInner && targetOuter ? (
          <line
            x1={targetInner.x}
            y1={targetInner.y}
            x2={targetOuter.x}
            y2={targetOuter.y}
            stroke="var(--foreground-muted)"
            strokeWidth={2}
            strokeLinecap="round"
            data-genui-anim="fade"
          />
        ) : null}
        <text x={cx} y={cy - 2} textAnchor="middle" fontSize={24} fontWeight={600} fill="var(--foreground)">
          {formatValue(value, suffix)}
        </text>
        <text x={cx} y={cy + 18} textAnchor="middle" fontSize={9.5} fill="var(--foreground-subtle)">
          {t('viz.min')} {formatValue(min, suffix)} · {t('viz.max')} {formatValue(max, suffix)}
        </text>
        <text x={minPoint.x} y={minPoint.y + 3} textAnchor="middle" fontSize={9} fill="var(--foreground-subtle)">
          {formatValue(min, suffix)}
        </text>
        <text x={maxPoint.x} y={maxPoint.y + 3} textAnchor="middle" fontSize={9} fill="var(--foreground-subtle)">
          {formatValue(max, suffix)}
        </text>
        {targetPoint ? (
          <text
            x={targetPoint.x}
            y={targetPoint.y - 14}
            textAnchor="middle"
            fontSize={9}
            fill="var(--foreground-muted)"
          >
            {t('viz.target')} {formatValue(target ?? 0, suffix)}
          </text>
        ) : null}
      </svg>
      <VizTable
        caption={t('viz.tableCaption')}
        columns={[t('viz.label'), t('viz.value')]}
        rows={[
          [t('viz.value'), formatValue(value, suffix)],
          ...(targetRatio === null ? [] : [[t('viz.target'), formatValue(target ?? 0, suffix)]]),
          [t('viz.min'), formatValue(min, suffix)],
          [t('viz.max'), formatValue(max, suffix)],
        ]}
      />
    </VizFrame>
  );
}

/* ------------------------------------------------------------------ */
/* funnel                                                              */
/* ------------------------------------------------------------------ */

export function GenUIFunnel({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const caption = propString(props, 'caption');
  const suffix = propString(props, 'suffix');

  const stages = propObjectArray(props, 'stages').flatMap((entry) => {
    const label = propString(entry, 'label');
    const value = propNumber(entry, 'value');
    return label && value !== undefined && Number.isFinite(value) ? [{ label, value: Math.max(0, value) }] : [];
  });
  if (stages.length < 2) return <VizEmpty message={t('chart.noData')} />;

  const top = Math.max(...stages.map((stage) => stage.value), 1);
  const rowHeight = 38;
  const height = stages.length * rowHeight + 8;
  const barX = 152;
  const barMaxWidth = 242;
  const ariaLabel = title || t('funnel.aria');

  return (
    <VizFrame title={title} caption={caption}>
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${VIEW_WIDTH} ${height}`}
        className="h-auto w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <title>{ariaLabel}</title>
        {stages.map((stage, index) => {
          const rowY = 4 + index * rowHeight;
          const previous = stages[index - 1];
          const conversion = index === 0 ? 100 : previous && previous.value > 0 ? (stage.value / previous.value) * 100 : 0;
          const width = Math.max(2, (stage.value / top) * barMaxWidth);
          return (
            <g key={`${stage.label}-${index}`}>
              <text x={4} y={rowY + 23} fontSize={11} fill="var(--foreground)">
                {truncateLabel(stage.label, 20)}
              </text>
              <rect
                x={barX}
                y={rowY + 8}
                width={width}
                height={22}
                rx={4}
                fill={VIZ_COLORS[index % VIZ_COLORS.length]}
                opacity={0.9}
                data-genui-anim="grow-x"
                style={{ '--genui-index': Math.min(index, 8) } as CSSProperties}
              />
              <text x={barX + barMaxWidth + 12} y={rowY + 23} fontSize={10} fill="var(--foreground-subtle)">
                {formatNumber(conversion, { maximumFractionDigits: 0 })}%
              </text>
              <text x={VIEW_WIDTH - 4} y={rowY + 23} textAnchor="end" fontSize={11} fill="var(--foreground-muted)">
                {formatValue(stage.value, suffix)}
              </text>
            </g>
          );
        })}
      </svg>
      <VizTable
        caption={t('viz.tableCaption')}
        columns={[t('viz.label'), t('viz.value'), t('viz.conversion')]}
        rows={stages.map((stage, index) => {
          const previous = stages[index - 1];
          const conversion = index === 0 ? 100 : previous && previous.value > 0 ? (stage.value / previous.value) * 100 : 0;
          return [stage.label, formatValue(stage.value, suffix), `${formatNumber(conversion, { maximumFractionDigits: 0 })}%`];
        })}
      />
    </VizFrame>
  );
}

/* ------------------------------------------------------------------ */
/* waterfall                                                           */
/* ------------------------------------------------------------------ */

export function GenUIWaterfall({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const caption = propString(props, 'caption');
  const suffix = propString(props, 'suffix');

  const rawItems = propObjectArray(props, 'items').flatMap((entry) => {
    const label = propString(entry, 'label');
    const value = propNumber(entry, 'value');
    return label && value !== undefined && Number.isFinite(value)
      ? [{ label, value, isTotal: propString(entry, 'kind', 'delta') === 'total' }]
      : [];
  });
  if (rawItems.length < 2) return <VizEmpty message={t('chart.noData')} />;

  let running = 0;
  const steps = rawItems.map((item) => {
    const start = item.isTotal ? 0 : running;
    const end = item.isTotal ? item.value : running + item.value;
    running = end;
    return { ...item, start, end };
  });

  const height = 240;
  const top = 18;
  const bottom = 28;
  const domain = niceDomain(steps.flatMap((step) => [step.start, step.end, 0]), 4);
  const plotWidth = VIEW_WIDTH - 48 - 12;
  const plotHeight = height - top - bottom;
  const yOf = (value: number) => top + ((domain.max - value) / (domain.max - domain.min)) * plotHeight;
  const slot = plotWidth / steps.length;
  const barWidth = Math.max(6, Math.min(34, slot * 0.55));
  const ariaLabel = title || t('waterfall.aria');

  return (
    <VizFrame title={title} caption={caption}>
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${VIEW_WIDTH} ${height}`}
        className="h-auto w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <title>{ariaLabel}</title>
        <AxisGrid height={height} top={top} bottom={bottom} yOf={yOf} domain={domain} />
        {steps.map((step, index) => {
          const x = 48 + slot * index + (slot - barWidth) / 2;
          const yTop = yOf(Math.max(step.start, step.end));
          const barHeight = Math.max(2, Math.abs(yOf(step.start) - yOf(step.end)));
          const fill = step.isTotal ? 'var(--foreground-muted)' : step.value >= 0 ? 'var(--success)' : 'var(--danger)';
          const previous = steps[index - 1];
          return (
            <g key={`${step.label}-${index}`}>
              {previous ? (
                <line
                  x1={48 + slot * (index - 1) + (slot + barWidth) / 2}
                  x2={x}
                  y1={yOf(previous.end)}
                  y2={yOf(previous.end)}
                  stroke="var(--border-strong)"
                  strokeWidth={1}
                  strokeDasharray="2 3"
                  aria-hidden
                />
              ) : null}
              <rect
                x={x}
                y={yTop}
                width={barWidth}
                height={barHeight}
                rx={2}
                fill={fill}
                opacity={step.isTotal ? 0.5 : 0.9}
                data-genui-anim="grow-y"
                style={{ '--genui-index': Math.min(index, 12) } as CSSProperties}
              />
              <text
                x={x + barWidth / 2}
                y={step.value >= 0 ? yTop - 5 : yTop + barHeight + 11}
                textAnchor="middle"
                fontSize={9}
                fill="var(--foreground-muted)"
              >
                {step.isTotal ? formatValue(step.value, suffix) : formatDelta(step.value, suffix)}
              </text>
              {index % Math.ceil(steps.length / 8) === 0 ? (
                <text
                  x={x + barWidth / 2}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize={9.5}
                  fill="var(--foreground-subtle)"
                >
                  {truncateLabel(step.label, Math.max(6, Math.floor(slot / 6)))}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <VizTable
        caption={t('viz.tableCaption')}
        columns={[t('viz.label'), t('viz.change'), t('viz.total')]}
        rows={steps.map((step) => [
          step.label,
          step.isTotal ? '—' : formatDelta(step.value, suffix),
          formatValue(step.end, suffix),
        ])}
      />
    </VizFrame>
  );
}

/* ------------------------------------------------------------------ */
/* heatmap                                                             */
/* ------------------------------------------------------------------ */

export function GenUIHeatmap({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const caption = propString(props, 'caption');
  const suffix = propString(props, 'suffix');
  const columns = asStringArray(props?.columns);

  const rows = propObjectArray(props, 'rows').flatMap((entry) => {
    const label = propString(entry, 'label');
    const values = (propArray(entry, 'values') ?? []).filter(
      (value): value is number => typeof value === 'number' && Number.isFinite(value),
    );
    return label && values.length ? [{ label, values }] : [];
  });
  if (columns.length < 2 || !rows.length) return <VizEmpty message={t('chart.noData')} />;

  const all = rows.flatMap((row) => row.values);
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;

  const labelWidth = 86;
  const headerHeight = 22;
  const rowHeight = 26;
  const gap = 3;
  const cellWidth = (VIEW_WIDTH - labelWidth - 4) / columns.length;
  const legendY = headerHeight + rows.length * rowHeight + 14;
  const height = legendY + 30;
  const ariaLabel = title || t('heatmap.aria');
  const opacityOf = (value: number) => 0.08 + ((value - min) / span) * 0.82;

  return (
    <VizFrame title={title} caption={caption}>
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${VIEW_WIDTH} ${height}`}
        className="h-auto w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <title>{ariaLabel}</title>
        {columns.map((column, index) => (
          <text
            key={`${column}-${index}`}
            x={labelWidth + index * cellWidth + (cellWidth - gap) / 2}
            y={14}
            textAnchor="middle"
            fontSize={9.5}
            fill="var(--foreground-subtle)"
          >
            {truncateLabel(column, Math.max(4, Math.floor(cellWidth / 6)))}
          </text>
        ))}
        {rows.map((row, rowIndex) => (
          <g key={`${row.label}-${rowIndex}`}>
            <text
              x={labelWidth - 8}
              y={headerHeight + rowIndex * rowHeight + rowHeight / 2 + 4}
              textAnchor="end"
              fontSize={10}
              fill="var(--foreground-muted)"
            >
              {truncateLabel(row.label, 14)}
            </text>
            {columns.map((_, columnIndex) => {
              const value = row.values[columnIndex];
              const x = labelWidth + columnIndex * cellWidth;
              const y = headerHeight + rowIndex * rowHeight;
              return (
                <g key={columnIndex}>
                  <rect
                    x={x}
                    y={y}
                    width={cellWidth - gap}
                    height={rowHeight - gap}
                    rx={3}
                    fill="var(--accent)"
                    opacity={value === undefined ? 0.04 : opacityOf(value)}
                    data-genui-anim="fade"
                    style={{ '--genui-index': Math.min(rowIndex * columns.length + columnIndex, 24) } as CSSProperties}
                  />
                  {value !== undefined && cellWidth >= 52 ? (
                    <text
                      x={x + (cellWidth - gap) / 2}
                      y={y + (rowHeight - gap) / 2 + 3.5}
                      textAnchor="middle"
                      fontSize={9}
                      fill="var(--foreground)"
                    >
                      {truncateLabel(formatValue(value, suffix), 7)}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </g>
        ))}
        {Array.from({ length: 5 }, (_, index) => (
          <rect
            key={index}
            x={labelWidth + ((VIEW_WIDTH - labelWidth - 40) / 5) * index}
            y={legendY}
            width={(VIEW_WIDTH - labelWidth - 40) / 5}
            height={8}
            fill="var(--accent)"
            opacity={0.08 + (index / 4) * 0.82}
          />
        ))}
        <text x={labelWidth} y={legendY + 20} fontSize={9} fill="var(--foreground-subtle)">
          {formatValue(min, suffix)}
        </text>
        <text x={VIEW_WIDTH - 40} y={legendY + 20} textAnchor="end" fontSize={9} fill="var(--foreground-subtle)">
          {formatValue(max, suffix)}
        </text>
      </svg>
      <VizTable
        caption={t('viz.tableCaption')}
        columns={[t('viz.label'), ...columns]}
        rows={rows.map((row) => [
          row.label,
          ...columns.map((_, index) =>
            row.values[index] === undefined ? '—' : formatValue(row.values[index] as number, suffix),
          ),
        ])}
      />
    </VizFrame>
  );
}

/* ------------------------------------------------------------------ */
/* scatter                                                             */
/* ------------------------------------------------------------------ */

export function GenUIScatter({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const caption = propString(props, 'caption');
  const xLabel = propString(props, 'xLabel');
  const yLabel = propString(props, 'yLabel');

  const points = propObjectArray(props, 'points').flatMap((entry) => {
    const x = propNumber(entry, 'x');
    const y = propNumber(entry, 'y');
    const label = propString(entry, 'label');
    return x !== undefined && y !== undefined && Number.isFinite(x) && Number.isFinite(y)
      ? [{ x, y, label }]
      : [];
  });
  if (points.length < 2) return <VizEmpty message={t('chart.noData')} />;

  const height = 236;
  const left = 52;
  const right = 14;
  const top = 16;
  const bottom = 36;
  const plotWidth = VIEW_WIDTH - left - right;
  const plotHeight = height - top - bottom;
  const xDomain = niceDomain(points.map((point) => point.x), 4);
  const yDomain = niceDomain(points.map((point) => point.y), 4);
  const xOf = (value: number) => left + ((value - xDomain.min) / (xDomain.max - xDomain.min)) * plotWidth;
  const yOf = (value: number) => top + ((yDomain.max - value) / (yDomain.max - yDomain.min)) * plotHeight;
  const xTicks = Math.max(1, Math.min(6, Math.round((xDomain.max - xDomain.min) / xDomain.step)));
  const yTicks = Math.max(1, Math.min(6, Math.round((yDomain.max - yDomain.min) / yDomain.step)));
  const ariaLabel = title || t('scatter.aria');

  return (
    <VizFrame title={title} caption={caption}>
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${VIEW_WIDTH} ${height}`}
        className="h-auto w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <title>{ariaLabel}</title>
        <g aria-hidden>
          {Array.from({ length: yTicks + 1 }, (_, index) => {
            const value = yDomain.min + index * yDomain.step;
            const y = yOf(value);
            return (
              <g key={`y-${index}`}>
                <line x1={left} x2={VIEW_WIDTH - right} y1={y} y2={y} stroke="var(--border)" strokeWidth={1} strokeDasharray="3 5" />
                <text x={left - 6} y={y + 3} textAnchor="end" fontSize={9.5} fill="var(--foreground-subtle)">
                  {formatValue(value)}
                </text>
              </g>
            );
          })}
          {Array.from({ length: xTicks + 1 }, (_, index) => {
            const value = xDomain.min + index * xDomain.step;
            const x = xOf(value);
            return (
              <g key={`x-${index}`}>
                <line x1={x} x2={x} y1={top} y2={height - bottom} stroke="var(--border)" strokeWidth={1} strokeDasharray="3 5" />
                <text x={x} y={height - bottom + 14} textAnchor="middle" fontSize={9.5} fill="var(--foreground-subtle)">
                  {formatValue(value)}
                </text>
              </g>
            );
          })}
          <line x1={left} x2={VIEW_WIDTH - right} y1={height - bottom} y2={height - bottom} stroke="var(--border-strong)" strokeWidth={1} />
          <line x1={left} x2={left} y1={top} y2={height - bottom} stroke="var(--border-strong)" strokeWidth={1} />
        </g>
        {xLabel ? (
          <text x={left + plotWidth / 2} y={height - 6} textAnchor="middle" fontSize={10} fill="var(--foreground-subtle)">
            {truncateLabel(xLabel, 48)}
          </text>
        ) : null}
        {yLabel ? (
          <text x={left} y={11} fontSize={10} fill="var(--foreground-subtle)">
            {truncateLabel(yLabel, 48)}
          </text>
        ) : null}
        {points.map((point, index) => (
          <g key={`${point.label}-${index}`}>
            <circle
              cx={xOf(point.x)}
              cy={yOf(point.y)}
              r={points.length > 20 ? 3 : 4}
              fill="var(--accent)"
              opacity={0.85}
              stroke="var(--surface-raised)"
              strokeWidth={1}
              data-genui-anim="pop"
              style={{ '--genui-index': Math.min(index, 20) } as CSSProperties}
            />
            {point.label && points.length <= 12 ? (
              <text x={xOf(point.x) + 7} y={yOf(point.y) - 6} fontSize={9} fill="var(--foreground-muted)">
                {truncateLabel(point.label, 16)}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
      <VizTable
        caption={t('viz.tableCaption')}
        columns={[t('viz.label'), xLabel || t('viz.xAxis'), yLabel || t('viz.yAxis')]}
        rows={points.map((point, index) => [
          point.label || `${t('viz.value')} ${index + 1}`,
          formatValue(point.x),
          formatValue(point.y),
        ])}
      />
    </VizFrame>
  );
}

/* ------------------------------------------------------------------ */
/* radar                                                               */
/* ------------------------------------------------------------------ */

export function GenUIRadar({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const caption = propString(props, 'caption');

  const axes = propObjectArray(props, 'axes').flatMap((entry) => {
    const label = propString(entry, 'label');
    const value = propNumber(entry, 'value');
    return label && value !== undefined && Number.isFinite(value) ? [{ label, value }] : [];
  });
  if (axes.length < 3) return <VizEmpty message={t('chart.noData')} />;

  const max = propNumber(props, 'max') ?? niceMax(Math.max(...axes.map((axis) => axis.value)));
  const safeMax = max > 0 ? max : 1;
  const height = 280;
  const cx = VIEW_WIDTH / 2;
  const cy = 140;
  const radius = 92;
  const ariaLabel = title || t('radar.aria');
  const pointAt = (index: number, ratio: number) => {
    const angle = -90 + (360 / axes.length) * index;
    return polar(cx, cy, radius * ratio, angle);
  };
  const polygon = (ratio: number) =>
    axes
      .map((_, index) => {
        const point = pointAt(index, ratio);
        return `${index === 0 ? 'M' : 'L'}${point.x},${point.y}`;
      })
      .join(' ') + ' Z';
  const dataPolygon =
    axes
      .map((axis, index) => {
        const point = pointAt(index, Math.min(1, Math.max(0, axis.value / safeMax)));
        return `${index === 0 ? 'M' : 'L'}${point.x},${point.y}`;
      })
      .join(' ') + ' Z';

  return (
    <VizFrame title={title} caption={caption}>
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${VIEW_WIDTH} ${height}`}
        className="h-auto w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <title>{ariaLabel}</title>
        <g aria-hidden>
          {[0.25, 0.5, 0.75, 1].map((ratio) => (
            <path key={ratio} d={polygon(ratio)} fill="none" stroke="var(--border)" strokeWidth={1} />
          ))}
          {axes.map((axis, index) => {
            const point = pointAt(index, 1);
            return <line key={axis.label} x1={cx} y1={cy} x2={point.x} y2={point.y} stroke="var(--border)" strokeWidth={1} />;
          })}
        </g>
        <path
          d={dataPolygon}
          fill="var(--accent)"
          opacity={0.22}
          stroke="var(--accent)"
          strokeWidth={2}
          strokeLinejoin="round"
          data-genui-anim="pop"
        />
        {axes.map((axis, index) => {
          const point = pointAt(index, Math.min(1, Math.max(0, axis.value / safeMax)));
          return (
            <circle
              key={axis.label}
              cx={point.x}
              cy={point.y}
              r={2.5}
              fill="var(--accent)"
              data-genui-anim="pop"
              style={{ '--genui-index': Math.min(index + 1, 8) } as CSSProperties}
            />
          );
        })}
        {axes.map((axis, index) => {
          const degrees = -90 + (360 / axes.length) * index;
          const labelPoint = polar(cx, cy, radius + 18, degrees);
          const radians = (degrees * Math.PI) / 180;
          const cos = Math.cos(radians);
          const sin = Math.sin(radians);
          const anchor = cos > 0.3 ? 'start' : cos < -0.3 ? 'end' : 'middle';
          const dy = sin < -0.3 ? -4 : sin > 0.3 ? 12 : 4;
          return (
            <text
              key={`label-${axis.label}`}
              x={labelPoint.x}
              y={labelPoint.y + dy}
              textAnchor={anchor}
              fontSize={10}
              fill="var(--foreground-muted)"
            >
              {truncateLabel(axis.label, 16)}
            </text>
          );
        })}
      </svg>
      <VizTable
        caption={t('viz.tableCaption')}
        columns={[t('viz.label'), t('viz.value')]}
        rows={axes.map((axis) => [axis.label, formatValue(axis.value)])}
      />
    </VizFrame>
  );
}

/* ------------------------------------------------------------------ */
/* candlestick                                                         */
/* ------------------------------------------------------------------ */

export function GenUICandlestick({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const caption = propString(props, 'caption');
  const suffix = propString(props, 'suffix');

  const items = propObjectArray(props, 'items').flatMap((entry) => {
    const label = propString(entry, 'label');
    const open = propNumber(entry, 'open');
    const high = propNumber(entry, 'high');
    const low = propNumber(entry, 'low');
    const close = propNumber(entry, 'close');
    if (!label || open === undefined || high === undefined || low === undefined || close === undefined) return [];
    if (![open, high, low, close].every((value) => Number.isFinite(value))) return [];
    return [{ label, open, high, low, close }];
  });
  if (items.length < 2) return <VizEmpty message={t('chart.noData')} />;

  const height = 240;
  const left = 52;
  const right = 14;
  const top = 16;
  const bottom = 28;
  const plotWidth = VIEW_WIDTH - left - right;
  const plotHeight = height - top - bottom;
  const domain = niceDomain(items.flatMap((item) => [item.low, item.high]), 4);
  const yOf = (value: number) => top + ((domain.max - value) / (domain.max - domain.min)) * plotHeight;
  const slot = plotWidth / items.length;
  const bodyWidth = Math.max(3, Math.min(14, slot * 0.5));
  const labelStep = Math.ceil(items.length / 8);
  const ariaLabel = title || t('candlestick.aria');

  return (
    <VizFrame title={title} caption={caption}>
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${VIEW_WIDTH} ${height}`}
        className="h-auto w-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <title>{ariaLabel}</title>
        <AxisGrid height={height} top={top} bottom={bottom} yOf={yOf} domain={domain} />
        {items.map((item, index) => {
          const x = left + slot * index + slot / 2;
          const up = item.close >= item.open;
          const color = up ? 'var(--success)' : 'var(--danger)';
          const bodyTop = yOf(Math.max(item.open, item.close));
          const bodyHeight = Math.max(1.5, Math.abs(yOf(item.open) - yOf(item.close)));
          return (
            <g key={`${item.label}-${index}`}>
              <line
                x1={x}
                x2={x}
                y1={yOf(item.high)}
                y2={yOf(item.low)}
                stroke={color}
                strokeWidth={1.5}
                data-genui-anim="fade"
                style={{ '--genui-index': Math.min(index, 24) } as CSSProperties}
              />
              <rect
                x={x - bodyWidth / 2}
                y={bodyTop}
                width={bodyWidth}
                height={bodyHeight}
                rx={1}
                fill={color}
                opacity={0.9}
                data-genui-anim="grow-y"
                style={{ '--genui-index': Math.min(index, 24) } as CSSProperties}
              />
              {index % labelStep === 0 ? (
                <text x={x} y={height - 8} textAnchor="middle" fontSize={9.5} fill="var(--foreground-subtle)">
                  {truncateLabel(item.label, Math.max(6, Math.floor(slot / 6)))}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <VizTable
        caption={t('viz.tableCaption')}
        columns={[t('viz.label'), t('viz.open'), t('viz.high'), t('viz.low'), t('viz.close')]}
        rows={items.map((item) => [
          item.label,
          formatValue(item.open, suffix),
          formatValue(item.high, suffix),
          formatValue(item.low, suffix),
          formatValue(item.close, suffix),
        ])}
      />
    </VizFrame>
  );
}
