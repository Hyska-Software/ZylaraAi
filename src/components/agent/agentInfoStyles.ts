/**
 * Shared Clesson-derived styling for the session info cards (plan, tasks,
 * background jobs, subagents and goals). Frames come from the tokenized
 * `.ui-info-card` utility plus inset hairlines; only single-sided dividers use
 * `border-b`/`border-t`, so the closed-border guard stays satisfied.
 */
export const AGENT_INFO_CARD =
  'ui-info-card relative flex min-w-0 shrink-0 flex-col overflow-hidden rounded-2xl';

export const AGENT_INFO_HEADER = 'flex min-w-0 items-center gap-2.5 px-3.5 py-3';

export const AGENT_INFO_HEADER_DIVIDER =
  'flex min-w-0 items-center gap-2.5 border-b border-border/70 px-3.5 py-3';

export const AGENT_INFO_BODY = 'flex min-w-0 flex-col gap-3 p-3.5';

export const AGENT_INFO_TILE =
  'flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset';

export type AgentInfoTone = 'accent' | 'success' | 'warning' | 'danger' | 'neutral';

export const AGENT_INFO_TILE_TONES: Record<AgentInfoTone, string> = {
  accent: 'bg-accent-soft text-accent ring-accent/25',
  success: 'bg-success-soft text-success ring-success/25',
  warning: 'bg-warning-soft text-warning ring-warning/25',
  danger: 'bg-danger-soft text-danger ring-danger/25',
  neutral: 'bg-surface-hover text-foreground-muted ring-border/70',
};

export const AGENT_INFO_TITLE = 'min-w-0 text-[13px] font-semibold leading-snug text-foreground';

export const AGENT_INFO_META =
  'shrink-0 text-[11px] font-medium leading-snug tabular-nums text-foreground-muted';

export const AGENT_INFO_NOTE =
  'min-w-0 rounded-xl bg-background/60 px-3 py-2 text-[11px] leading-relaxed text-foreground-muted ring-1 ring-inset ring-border/70';

export const AGENT_INFO_SUBTLE =
  'min-w-0 text-[11px] leading-snug text-foreground-subtle';
