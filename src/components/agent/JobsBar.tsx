import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  ChevronDown,
  Eye,
  Square,
  SquareTerminal,
  TriangleAlert,
  XCircle,
} from 'lucide-react';
import { Badge, IconButton } from '@/components/ui';
import type { JobView } from '@/lib/types';
import { cn, formatDuration } from '@/lib/utils';
import {
  AGENT_INFO_CARD,
  AGENT_INFO_TILE,
  AGENT_INFO_TILE_TONES,
  type AgentInfoTone,
} from './agentInfoStyles';

export interface JobsBarProps {
  jobs: JobView[];
  onKill?: (id: string) => void;
  onOpen?: (job: JobView) => void;
  className?: string;
}

const STATUS_LABEL: Record<JobView['status'], string> = {
  running: 'jobs.status.running',
  done: 'jobs.status.done',
  failed: 'jobs.status.failed',
  killed: 'jobs.status.killed',
};

const STATUS_META: Record<
  JobView['status'],
  { labelKey: string; Icon: typeof SquareTerminal; tone: AgentInfoTone }
> = {
  running: { labelKey: STATUS_LABEL.running, Icon: SquareTerminal, tone: 'accent' },
  done: { labelKey: STATUS_LABEL.done, Icon: CheckCircle2, tone: 'success' },
  failed: { labelKey: STATUS_LABEL.failed, Icon: XCircle, tone: 'danger' },
  killed: { labelKey: STATUS_LABEL.killed, Icon: TriangleAlert, tone: 'warning' },
};

function StatusIcon({ status }: { status: JobView['status'] }) {
  const meta = STATUS_META[status];
  const Icon = meta.Icon;
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-5 shrink-0 items-center justify-center rounded-full ring-1 ring-inset',
        AGENT_INFO_TILE_TONES[meta.tone],
      )}
    >
      <Icon
        className={cn(
          'size-3',
          status === 'running' && 'motion-safe:animate-pulse',
        )}
        strokeWidth={1.75}
      />
    </span>
  );
}

function elapsed(job: JobView): string {
  const ms = job.durationMs ?? (job.status === 'running' ? Date.now() - job.startedAt : null);
  return ms == null ? '—' : formatDuration(ms);
}

/**
 * Faixa de jobs em background (WORKBENCH §7.4/§9) no padrão Clesson:
 * cartão com glint de topo, cabeçalho colapsável com ícone em tile e
 * contador, linhas com marcador de status, comando mono, tempo tabular e
 * ações "ver"/"parar". Recolhível; some quando não há jobs.
 */
export function JobsBar({ jobs, onKill, onOpen, className }: JobsBarProps) {
  const { t } = useTranslation('agents');
  const listId = useId();
  const [open, setOpen] = useState(true);

  if (jobs.length === 0) return null;

  const running = jobs.filter((job) => job.status === 'running').length;

  return (
    <section aria-label={t('jobs.aria')} className={cn(AGENT_INFO_CARD, className)}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={listId}
        className={cn(
          'flex w-full min-w-0 items-center gap-2.5 px-3.5 py-3 text-left',
          'transition-colors duration-150 hover:bg-surface-hover/50 motion-reduce:transition-none',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40',
          open && 'border-b border-border/70',
        )}
      >
        <span
          aria-hidden
          className={cn(
            AGENT_INFO_TILE,
            AGENT_INFO_TILE_TONES[running > 0 ? 'accent' : 'success'],
          )}
        >
          <SquareTerminal className="size-4" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold leading-snug text-foreground">
            {t('jobs.title')}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] leading-snug tabular-nums text-foreground-muted">
            {running > 0 ? (
              <Badge variant="accent" className="h-5 px-1.5 text-[10px]">
                {t('jobs.runningCount', { count: running })}
              </Badge>
            ) : null}
            <span>{jobs.length}</span>
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className={cn(
            'size-4 shrink-0 text-foreground-subtle transition-transform duration-150 ease-out-soft motion-reduce:transition-none',
            open && 'rotate-180',
          )}
        />
      </button>

      {open ? (
        <div className="p-2.5">
          <ul
            id={listId}
            aria-label={t('jobs.listAria')}
            className="flex min-w-0 flex-col gap-1"
          >
            {jobs.map((job) => {
              const isRunning = job.status === 'running';
              return (
                <li
                  key={job.id}
                  className="flex min-w-0 items-center gap-2 rounded-xl bg-background/45 px-2.5 py-2 ring-1 ring-inset ring-border/60 transition-colors duration-150 hover:bg-surface-hover/40 motion-reduce:transition-none"
                >
                  <StatusIcon status={job.status} />
                  <code
                    title={job.command}
                    className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground"
                  >
                    {job.command}
                  </code>
                  <span className="sr-only">{t(STATUS_LABEL[job.status])}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {job.exitCode != null && !isRunning ? (
                      <span className="rounded-full bg-surface-hover px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-foreground-muted">
                        exit {job.exitCode}
                      </span>
                    ) : null}
                    <span className="text-[10.5px] tabular-nums text-foreground-subtle">
                      {elapsed(job)}
                    </span>
                    {onOpen ? (
                      <IconButton
                        size="sm"
                        variant="ghost"
                        label={t('jobs.openJob', { command: job.command })}
                        onClick={() => onOpen(job)}
                      >
                        <Eye className="size-3.5" />
                      </IconButton>
                    ) : null}
                    {isRunning && onKill ? (
                      <IconButton
                        size="sm"
                        variant="ghost"
                        label={t('jobs.killJob', { command: job.command })}
                        onClick={() => onKill(job.id)}
                      >
                        <Square className="size-3.5" />
                      </IconButton>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
