/**
 * VS Code-style graph column for the commit-history tab.
 *
 * Purely presentational: `buildGitGraph` supplies lanes and parent connectors.
 * Rails use `currentColor` inside Tailwind text-token groups, so they follow
 * the active theme without loose hex values.
 */
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui';
import { formatDate as formatIntlDate } from '@/lib/i18n/format';
import { GIT_GRAPH_LANE_COLORS, type GitGraphRow } from '@/lib/gitGraph';
import { cn } from '@/lib/utils';

const LANE_WIDTH = 14;
const LEFT = 10;
const NODE_Y = 17;
const ROW_HEIGHT = 52;

const xForLane = (lane: number) => LEFT + lane * LANE_WIDTH;

function refVariant(ref: string): 'accent' | 'success' | 'warning' | 'neutral' {
  if (ref === 'HEAD') return 'accent';
  if (ref.startsWith('tag: ')) return 'warning';
  if (ref.includes('/')) return 'success';
  return 'neutral';
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return formatIntlDate(date, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export interface CommitGraphViewProps {
  rows: GitGraphRow[];
  laneCount: number;
  onSelect: (hash: string) => void;
  selectedHash?: string | null;
  className?: string;
}

export function CommitGraphView({
  rows,
  laneCount,
  onSelect,
  selectedHash,
  className,
}: CommitGraphViewProps) {
  const { t: translate } = useTranslation('code');
  const gutterWidth = LEFT + Math.max(laneCount, 1) * LANE_WIDTH + 2;

  return (
    <div className={cn('min-h-0 flex-1 overflow-y-auto', className)}>
      <ul role="list" aria-label={translate('code:commits.graphAria')} className="divide-y divide-border">
        {rows.map((row) => {
          const { commit, lane, parentLanes } = row;
          const selected = selectedHash === commit.hash;
          return (
            <li key={commit.hash}>
              <button
                type="button"
                onClick={() => onSelect(commit.hash)}
                title={commit.subject}
                aria-current={selected ? 'true' : undefined}
                className={cn(
                  'flex h-[52px] w-full min-w-0 items-stretch text-left transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40',
                  selected && 'bg-surface-hover',
                )}
              >
                <span aria-hidden className="relative block shrink-0" style={{ width: gutterWidth }}>
                  <svg
                    width={gutterWidth}
                    height={ROW_HEIGHT}
                    viewBox={`0 0 ${gutterWidth} ${ROW_HEIGHT}`}
                    className={cn('absolute inset-0', GIT_GRAPH_LANE_COLORS[row.colorIndex])}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.5}
                    strokeLinecap="round"
                  >
                    {parentLanes.map((parentLane, index) => (
                      <path
                        key={`in-${index}`}
                        d={`M ${xForLane(parentLane)} 0 C ${xForLane(parentLane)} ${NODE_Y / 2}, ${xForLane(lane)} ${NODE_Y / 2}, ${xForLane(lane)} ${NODE_Y}`}
                      />
                    ))}
                    {parentLanes.map((parentLane, index) => (
                      <path
                        key={`out-${index}`}
                        d={`M ${xForLane(lane)} ${NODE_Y} C ${xForLane(lane)} ${ROW_HEIGHT - 12}, ${xForLane(parentLane)} ${ROW_HEIGHT - 12}, ${xForLane(parentLane)} ${ROW_HEIGHT}`}
                      />
                    ))}
                    <circle
                      cx={xForLane(lane)}
                      cy={NODE_Y}
                      r={4.5}
                      className={selected ? 'fill-current' : 'fill-none'}
                      stroke="currentColor"
                      strokeWidth={2}
                    />
                  </svg>
                </span>
                <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-3">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="shrink-0 font-mono text-[11px] text-accent">
                      {commit.hash.slice(0, 7)}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-foreground">
                      {commit.subject}
                    </span>
                    {commit.refs.map((ref, index) => (
                      <Badge key={`${ref}-${index}`} variant={refVariant(ref)} size="sm" title={ref}>
                        {ref}
                      </Badge>
                    ))}
                  </span>
                  <span className="flex min-w-0 items-center gap-2 text-[11px] text-foreground-subtle">
                    <span className="truncate">{commit.author}</span>
                    {commit.date ? (
                      <>
                        <span aria-hidden>·</span>
                        <span className="shrink-0">{formatDate(commit.date)}</span>
                      </>
                    ) : null}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default CommitGraphView;
