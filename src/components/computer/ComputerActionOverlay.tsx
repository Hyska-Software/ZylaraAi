import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { pointInFrame } from '@/lib/computerFrame';
import type { ComputerLiveActivity } from '@/lib/types';
import { cn } from '@/lib/utils';

const ACTIVE_PHASES = new Set(['observing', 'awaiting_approval', 'acting']);

function actionLabelKey(op: string | null, tool: string, target: string): string {
  switch (op) {
    case 'observe':
      return 'computerActivity.actions.observe';
    case 'click':
    case 'double_click':
    case 'right_click':
      return target === 'browser' ? 'computerActivity.actions.browserClick' : 'computerActivity.actions.click';
    case 'type':
      return target === 'browser' ? 'computerActivity.actions.browserType' : 'computerActivity.actions.type';
    case 'key':
    case 'press':
      return target === 'browser' ? 'computerActivity.actions.press' : 'computerActivity.actions.key';
    case 'drag':
      return 'computerActivity.actions.drag';
    case 'scroll':
      return 'computerActivity.actions.scroll';
    case 'move':
      return 'computerActivity.actions.move';
    case 'wait':
      return 'computerActivity.actions.wait';
    case 'focus':
      return 'computerActivity.actions.focus';
    case 'clipboard':
      return 'computerActivity.actions.clipboard';
    case 'open':
      return 'computerActivity.actions.browserOpen';
    case 'navigate':
      return 'computerActivity.actions.browserNavigate';
    case 'tabs':
      return 'computerActivity.actions.tabs';
    case 'extract':
      return 'computerActivity.actions.extract';
    case 'hover':
      return 'computerActivity.actions.hover';
    case 'select':
      return 'computerActivity.actions.select';
    case 'upload':
      return 'computerActivity.actions.upload';
    case 'download':
      return 'computerActivity.actions.browserDownload';
    case 'screenshot':
      return 'computerActivity.actions.screenshot';
    case 'windows':
      return 'computerActivity.actions.windows';
    case 'ui_tree':
      return 'computerActivity.actions.uiTree';
    case 'snapshot':
      return 'computerActivity.actions.browserSnapshot';
    default:
      if (tool === 'computer_observe') return 'computerActivity.actions.observe';
      return 'computerActivity.actions.actUnknown';
  }
}

interface Props {
  activity: ComputerLiveActivity | null;
  target: 'desktop' | 'browser';
  frame: { width: number; height: number } | null;
  className?: string;
}

/**
 * Visual layer drawn over a live preview: click rings, drag lines and a small
 * status chip for actions without coordinates (ref clicks, typing, waits,
 * approval). Purely presentational and never intercepts pointer input.
 */
export function ComputerActionOverlay({ activity, target, frame, className }: Props) {
  const { t } = useTranslation('agents');
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      setSize({ width: rect.width, height: rect.height });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) setSize({ width: rect.width, height: rect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const visible = Boolean(activity && activity.target === target && ACTIVE_PHASES.has(activity.phase));
  const point = visible && activity
    ? pointInFrame({ x: activity.x, y: activity.y }, frame, size)
    : null;
  const dragFrom = visible && activity
    ? pointInFrame({ x: activity.fromX, y: activity.fromY }, frame, size)
    : null;
  const dragTo = visible && activity
    ? pointInFrame({ x: activity.toX, y: activity.toY }, frame, size)
    : null;

  const showDrag = Boolean(dragFrom && dragTo);
  const showChip = visible && Boolean(activity) && (
    activity!.phase === 'observing'
    || activity!.phase === 'awaiting_approval'
    || (!point && !showDrag)
  );

  const label = (() => {
    if (!activity) return '';
    if (activity.phase === 'observing') return t('computerLive.overlay.observing');
    if (activity.phase === 'awaiting_approval') return t('computerLive.overlay.awaitingApproval');
    const base = t(actionLabelKey(activity.op, activity.tool, activity.target) as never);
    return activity.reference ? `${base} · ${activity.reference}` : base;
  })();

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-testid="computer-action-overlay"
      data-phase={visible ? activity?.phase : 'idle'}
      className={cn('pointer-events-none absolute inset-0 z-10 overflow-hidden', className)}
    >
      {visible && showDrag && dragFrom && dragTo ? (
        <svg className="pointer-events-none absolute inset-0 size-full text-accent" aria-hidden="true">
          <line
            x1={dragFrom.x}
            y1={dragFrom.y}
            x2={dragTo.x}
            y2={dragTo.y}
            stroke="currentColor"
            strokeWidth={2}
            strokeDasharray="5 4"
            strokeLinecap="round"
          />
          <circle cx={dragFrom.x} cy={dragFrom.y} r={4} fill="currentColor" opacity={0.75} />
          <circle cx={dragTo.x} cy={dragTo.y} r={5} fill="currentColor" />
        </svg>
      ) : null}

      {visible && point ? (
        <span
          data-testid="computer-action-point"
          className="pointer-events-none absolute flex size-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
          style={{ left: point.x, top: point.y }}
        >
          <span className="absolute inset-0 rounded-full bg-accent/20 ring-2 ring-accent motion-safe:animate-ping" />
          <span className="relative size-2 rounded-full bg-accent ring-2 ring-surface" />
        </span>
      ) : null}

      {visible && showChip && label ? (
        <span
          data-testid="computer-action-chip"
          className={cn(
            'absolute left-2 top-2 inline-flex max-w-[calc(100%-1rem)] items-center gap-1.5 truncate rounded-full',
            'bg-surface/90 px-2.5 py-1 text-[11px] font-medium text-foreground shadow-sm ring-1 ring-inset ring-border/70 backdrop-blur-sm',
            activity?.phase === 'awaiting_approval' && 'bg-warning-soft text-warning ring-warning/20',
          )}
        >
          <span
            className={cn(
              'size-1.5 shrink-0 rounded-full',
              activity?.phase === 'observing'
                ? 'bg-accent motion-safe:animate-pulse'
                : activity?.phase === 'awaiting_approval'
                  ? 'bg-warning'
                  : 'bg-accent',
            )}
          />
          <span className="truncate">{label}</span>
        </span>
      ) : null}
    </div>
  );
}
