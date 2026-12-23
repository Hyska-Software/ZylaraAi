import { useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Sparkles,
  SquareTerminal,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';

import { ToolPresentationCard } from '@/components/agent/ToolPresentationCard';
import { requestOpenAgentSubagent } from '@/components/agents/agentSubagentOpenRequest';
import { DiffView } from '@/components/code/DiffView';
import { GenUIBlock } from '@/components/genui';
import { Spinner } from '@/components/ui';
import { useReduceMotion } from '@/components/layout/hooks';
import { describeCodeTool, type CodeToolLabel } from '@/lib/agentTrace';
import { effortLabel, modelDisplayName } from '@/lib/catalog';
import { useChatStore, useUiStore, type CodeSubagentTab } from '@/lib/store';
import { api } from '@/lib/api';
import type { SubagentLiveState, ToolCallRecord, ToolImageRef } from '@/lib/types';
import { cn, copyText, formatDuration, formatTokens } from '@/lib/utils';
import { ChatIconTile } from './ChatPrimitives';
import { CHAT_CAPSULE_CLASS, CHAT_PANEL_CLASS } from './chatStyles';

export interface ToolCallRowProps {
  tool: ToolCallRecord;
  icon: LucideIcon;
  parentConversationId?: string;
  className?: string;
}

function parseExitCode(result: string | null | undefined): number | null {
  if (!result) return null;
  const match = result.match(/\[exit code:\s*(\d+)\]/);
  return match ? Number(match[1]) : null;
}

function parseResultDuration(result: string | null | undefined): number | null {
  if (!result) return null;
  const match = result.match(/\(duração:\s*(\d+)\s*ms\)/);
  return match ? Number(match[1]) : null;
}

/** Corpo da saída sem as linhas de metadados que já viram badges na linha. */
function resultBody(result: string | null | undefined): string {
  if (!result) return '';
  return result
    .split('\n')
    .filter(
      (line) =>
        !/^\[exit code:/.test(line.trim()) && !/^\(duração:/.test(line.trim()),
    )
    .join('\n')
    .trim();
}

function fileChangeOf(tool: ToolCallRecord) {
  return tool.presentation?.kind === 'file_change' ? tool.presentation : null;
}

function taskPrompt(tool: ToolCallRecord): string | null {
  try {
    const parsed = JSON.parse(tool.arguments) as { prompt?: unknown };
    return typeof parsed.prompt === 'string' ? parsed.prompt : null;
  } catch {
    return null;
  }
}

function durationMs(tool: ToolCallRecord): number | null {
  if (tool.startedAt != null && tool.finishedAt != null) {
    return Math.max(0, tool.finishedAt - tool.startedAt);
  }
  return parseResultDuration(tool.result);
}

type SubagentPresentation = Extract<
  NonNullable<ToolCallRecord['presentation']>,
  { kind: 'subagent' }
>;
type SubagentStatus = SubagentLiveState['status'];
type SubagentStatusKey =
  | 'tool.statusLive'
  | 'tool.statusDone'
  | 'tool.statusError'
  | 'tool.statusCancelled';

interface SubagentView {
  description: string;
  status: SubagentStatus;
  steps: number | null;
  tokens: number | null;
  durationMs: number | null;
  effort: string | null;
  providerId: string | null;
  modelId: string | null;
  model: string | null;
  preview: string | null;
  error: string | null;
  conversationId: string | null;
}

const SUBAGENT_STATUS: Record<SubagentStatus, { key: SubagentStatusKey; tone: string }> = {
  running: { key: 'tool.statusLive', tone: 'bg-accent-soft text-accent' },
  done: { key: 'tool.statusDone', tone: 'bg-success-soft text-success' },
  error: { key: 'tool.statusError', tone: 'bg-danger-soft text-danger' },
  cancelled: { key: 'tool.statusCancelled', tone: 'bg-surface-hover text-foreground-subtle' },
};

function trimmedOrNull(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Merges the live child state with the persisted `subagent` presentation so the
 * transcript panel keeps its description, status and metrics after the turn
 * ends (when `streaming.subagents` is gone).
 */
function buildSubagentView(
  live: SubagentLiveState | null,
  presentation: SubagentPresentation | null,
  tool: ToolCallRecord,
  fallbackDescription: string,
): SubagentView | null {
  if (!live && !presentation) return null;
  const providerId = trimmedOrNull(live?.providerId) ?? trimmedOrNull(presentation?.providerId);
  const modelId = trimmedOrNull(live?.modelId) ?? trimmedOrNull(presentation?.modelId);
  const model = modelId ? (providerId ? `${providerId}/${modelId}` : modelId) : null;
  return {
    description:
      trimmedOrNull(live?.description) ??
      trimmedOrNull(presentation?.description) ??
      fallbackDescription,
    status: live?.status ?? (tool.status === 'error' ? 'error' : 'done'),
    steps: typeof live?.steps === 'number' ? live.steps : (presentation?.steps ?? null),
    tokens: live?.usage?.totalTokens ?? presentation?.usage?.totalTokens ?? null,
    durationMs: live?.durationMs ?? presentation?.durationMs ?? null,
    effort: trimmedOrNull(live?.effort) ?? trimmedOrNull(presentation?.effort),
    providerId,
    modelId,
    model,
    preview: trimmedOrNull(live?.text),
    error: trimmedOrNull(live?.error),
    conversationId:
      trimmedOrNull(live?.conversationId) ?? trimmedOrNull(presentation?.conversationId),
  };
}

/** Flat `.ui-chat-panel` summary of a delegated subagent, in the tool-detail rhythm. */
function SubagentPanel({
  view,
  onOpenChat,
}: {
  view: SubagentView;
  onOpenChat: () => void;
}) {
  const { t } = useTranslation('chat');
  const status = SUBAGENT_STATUS[view.status];
  const modelName = modelDisplayName(view.providerId, view.modelId);
  const meta: Array<{ key: string; node: ReactNode }> = [];
  if (view.steps != null && view.steps > 0) {
    meta.push({
      key: 'steps',
      node: <span>{t('tool.steps', { count: view.steps })}</span>,
    });
  }
  if (view.tokens != null) {
    meta.push({
      key: 'tokens',
      node: <span>{t('tool.tokens', { tokens: formatTokens(view.tokens) })}</span>,
    });
  }
  if (view.durationMs != null && view.durationMs > 0) {
    meta.push({ key: 'duration', node: <span>{formatDuration(view.durationMs)}</span> });
  }
  if (view.effort) {
    meta.push({
      key: 'effort',
      node: (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-active/70 px-1.5 py-0.5 text-[10px] font-medium leading-none text-foreground-muted ring-1 ring-inset ring-border/60">
          <Sparkles aria-hidden className="size-2.5 text-accent" strokeWidth={1.9} />
          {t('tool.effort', { effort: effortLabel(view.effort) })}
        </span>
      ),
    });
  }
  if (modelName) {
    meta.push({
      key: 'model',
      node: (
        <span
          title={view.model ?? undefined}
          className="min-w-0 truncate text-[10.5px] font-medium text-foreground-muted"
        >
          {modelName}
        </span>
      ),
    });
  }
  return (
    <div className={cn(CHAT_PANEL_CLASS, 'px-2.5 py-1.5 text-[11px] text-foreground-muted')}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
        <span
          title={view.description}
          className="min-w-0 flex-1 truncate text-[12px] font-semibold text-foreground"
        >
          {view.description}
        </span>
        <span
          className={cn(
            'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
            status.tone,
          )}
        >
          {t(status.key)}
        </span>
        {view.conversationId ? (
          <button
            type="button"
            onClick={onOpenChat}
            aria-label={`${t('tool.openChat')}: ${view.description}`}
            className="ui-chat-source-chip inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            {t('tool.openChat')}
            <ChevronRight aria-hidden className="size-3.5" strokeWidth={1.9} />
          </button>
        ) : null}
      </div>
      {meta.length > 0 ? (
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums text-foreground-subtle">
          {meta.map((item, index) => (
            <span key={item.key} className="inline-flex min-w-0 items-center gap-2">
              {index > 0 ? (
                <span aria-hidden className="text-foreground-subtle">
                  ·
                </span>
              ) : null}
              {item.node}
            </span>
          ))}
        </div>
      ) : null}
      {view.error ? (
        <p className="mt-1 line-clamp-2 break-words text-[11px] leading-relaxed text-danger">
          {view.error}
        </p>
      ) : view.preview ? (
        <p className="mt-1 line-clamp-2 break-words text-[11px] leading-relaxed text-foreground-muted">
          {view.preview}
        </p>
      ) : null}
    </div>
  );
}

function ExpandedOutput({
  body,
  error,
  id,
}: {
  body: string;
  error: boolean;
  id: string;
}) {
  const { t } = useTranslation('chat');
  const reduceMotion = useReduceMotion();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const ok = await copyText(body);
    if (!ok) {
      toast.error(t('tool.copyOutputFailed'));
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2_000);
  };
  return (
    <div id={id} className={cn(CHAT_PANEL_CLASS, 'mt-1')}>
      <div className="flex items-center gap-2 px-2.5 py-1.5">
        <ChatIconTile size="xs" tone={error ? 'danger' : 'neutral'}>
          <SquareTerminal aria-hidden className="size-3" strokeWidth={1.9} />
        </ChatIconTile>
        <span className="min-w-0 flex-1 text-[10.5px] font-semibold uppercase tracking-wider text-foreground-subtle">
          {error ? t('tool.outputFailed') : t('tool.output')}
        </span>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={t('tool.copyOutput')}
          className={cn(
            'ui-btn-capsule-hover flex size-7 shrink-0 items-center justify-center rounded-lg text-foreground-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
          )}
        >
          <Copy
            aria-hidden
            className={cn('size-3.5', copied && 'text-success', !reduceMotion && copied && 'animate-scale-in')}
          />
        </button>
      </div>
      <pre
        tabIndex={0}
        className="max-h-64 overflow-auto whitespace-pre-wrap break-words p-2.5 font-mono text-[11px] leading-relaxed text-foreground-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
      >
        {body}
      </pre>
    </div>
  );
}

function ToolImageThumb({ image, index }: { image: ToolImageRef; index: number }) {
  const { t } = useTranslation('chat');
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let disposed = false;
    void api
      .toolImagePreview(image.path)
      .then((value) => {
        if (!disposed) setSrc(value);
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
    };
  }, [image.path]);
  if (failed) {
    return (
      <span className="flex h-24 items-center justify-center rounded-xl bg-surface px-2 text-[10px] text-foreground-subtle">
        {t('tool.imageUnavailable')}
      </span>
    );
  }
  return src ? (
    <a
      href={src}
      target="_blank"
      rel="noreferrer"
      className="block overflow-hidden rounded-xl bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      aria-label={t('tool.openScreenshot', { index: index + 1 })}
    >
      <img
        src={src}
        alt={t('tool.screenshotAlt', { index: index + 1 })}
        className="max-h-48 w-full object-contain"
      />
    </a>
  ) : (
    <span className="flex h-24 items-center justify-center rounded-xl bg-surface">
      <Spinner size="sm" />
    </span>
  );
}

function ToolImages({ images }: { images: ToolImageRef[] }) {
  if (images.length === 0) return null;
  return (
    <div className="mt-1 grid gap-2 sm:grid-cols-2">
      {images.map((image, index) => (
        <ToolImageThumb key={`${image.path}-${index}`} image={image} index={index} />
      ))}
    </div>
  );
}

/**
 * Uma linha da timeline de execução do agente (WORKBENCH §5.2).
 *
 * A linha resume a tool (verbo + alvo + status + `+N −M`/`exit code`); o detalhe
 * sob demanda mostra o diff (com syntax highlight, via `DiffView`) ou a saída do
 * comando. Falhas abrem com a saída visível por padrão.
 */
export function ToolCallRow({
  tool,
  icon: Icon,
  parentConversationId,
  className,
}: ToolCallRowProps) {
  const { t } = useTranslation('chat');
  const reduceMotion = useReduceMotion();
  const layoutMode = useUiStore((state) => state.layoutMode);
  const detailsId = useId();
  const meta: CodeToolLabel = describeCodeTool(tool);
  const change = fileChangeOf(tool);
  const diff = change?.diff?.trim() ?? '';
  const body = resultBody(tool.result);
  const exitCode = parseExitCode(tool.result);
  const duration = durationMs(tool);
  const running = tool.status === 'running';
  const failed = tool.status === 'error' || (exitCode !== null && exitCode !== 0);
  const hasDetails = Boolean(diff) || Boolean(body) || (tool.images?.length ?? 0) > 0;
  const [expanded, setExpanded] = useState(
    () => hasDetails && (tool.status === 'error' || (exitCode !== null && exitCode !== 0)),
  );
  const liveSubagent = useChatStore(
    (state) => state.streaming?.subagents?.[tool.id] ?? null,
  );
  const subagentPresentation =
    tool.presentation?.kind === 'subagent' ? tool.presentation : null;
  const genuiSource =
    tool.presentation?.kind === 'genui' && typeof tool.presentation.source === 'string'
      ? tool.presentation.source
      : null;
  const connectLinkPresentation =
    tool.presentation?.kind === 'connect_link' ? tool.presentation : null;
  const subagentView = buildSubagentView(
    liveSubagent,
    subagentPresentation,
    tool,
    t('tool.subagentDefault'),
  );

  const openSubagentChat = () => {
    if (!subagentView?.conversationId) return;
    const target: CodeSubagentTab = {
      conversationId: subagentView.conversationId,
      taskCallId: liveSubagent?.taskCallId ?? tool.id,
      subagentType:
        liveSubagent?.subagentType ?? subagentPresentation?.subagentType ?? 'explore',
      description: subagentView.description,
      providerId: subagentView.providerId,
      modelId: subagentView.modelId,
      effort: subagentView.effort,
      prompt: liveSubagent?.prompt ?? taskPrompt(tool),
    };
    if (layoutMode === 'agent') {
      if (parentConversationId) {
        requestOpenAgentSubagent({ parentConversationId, target });
      }
      return;
    }

    const result = useUiStore.getState().openCodeSubagent(target);
    if (result === 'exists') {
      toast.info(t('tool.subagentAlreadyOpen'));
    }
  };

  const header = (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span className="text-[12px] font-semibold text-foreground">{meta.verb}</span>
      {meta.detail ? (
        <code
          title={meta.detail}
          className="min-w-0 max-w-full truncate font-mono text-[11.5px] text-foreground-muted"
        >
          {meta.detail}
        </code>
      ) : null}
      {change ? (
        <span className="shrink-0 rounded-full bg-surface-hover/60 px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
          <span className="text-success">+{change.added}</span>{' '}
          <span className="text-danger">−{change.removed}</span>
        </span>
      ) : null}
      {exitCode != null ? (
        <span
          className={cn(
            'shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums',
            exitCode === 0 ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger',
          )}
        >
          exit {exitCode}
        </span>
      ) : null}
      {duration != null && duration > 0 ? (
        <span className="shrink-0 text-[10.5px] tabular-nums text-foreground-subtle">
          {formatDuration(duration)}
        </span>
      ) : null}
      {running ? <Spinner size="xs" className="shrink-0 text-accent" /> : null}
      {failed ? (
        <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-danger" />
      ) : null}
      {hasDetails ? (
        <ChevronDown
          aria-hidden
          className={cn(
            'ml-auto size-3.5 shrink-0 text-foreground-subtle transition-transform duration-150',
            expanded && 'rotate-180',
          )}
        />
      ) : null}
    </div>
  );

  const capsuleBody = (
    <>
      <ChatIconTile
        size="xs"
        tone={failed ? 'danger' : running ? 'accent' : 'neutral'}
        className="mt-0.5 self-start"
      >
        <Icon aria-hidden className="size-3.5" strokeWidth={1.9} />
      </ChatIconTile>
      <div className="min-w-0 flex-1">{header}</div>
    </>
  );

  return (
    <li
      aria-label={meta.label}
      data-state={subagentView?.status}
      className={cn(
        'min-w-0',
        subagentView && 'ui-chat-subagent-card overflow-hidden rounded-2xl p-1.5',
        className,
      )}
    >
      {hasDetails ? (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={() => setExpanded((value) => !value)}
          data-live={running ? 'true' : undefined}
          data-tone={failed ? 'danger' : undefined}
          data-no-scale="true"
          className={cn(CHAT_CAPSULE_CLASS, 'px-2 py-1.5')}
        >
          {capsuleBody}
        </button>
      ) : (
        <div
          data-live={running ? 'true' : undefined}
          data-tone={failed ? 'danger' : undefined}
          className={cn(CHAT_CAPSULE_CLASS, 'px-2 py-1.5')}
        >
          {capsuleBody}
        </div>
      )}

      {subagentView ? (
        <div className="mt-1 min-w-0">
          <SubagentPanel view={subagentView} onOpenChat={openSubagentChat} />
        </div>
      ) : null}

      {genuiSource ? (
        <div className="ml-1 mt-1.5 min-w-0">
          <GenUIBlock source={genuiSource} />
        </div>
      ) : null}

      {connectLinkPresentation ? (
        <ToolPresentationCard
          presentation={connectLinkPresentation}
          className="ml-1 mt-1.5 min-w-0"
        />
      ) : null}

      {expanded && hasDetails ? (
        <div className={cn('mt-1.5', !subagentView && 'ml-1')}>
          <ToolImages images={tool.images ?? []} />
          {diff ? (
            <div id={detailsId} className="mt-1 overflow-hidden rounded-xl">
              <DiffView path={change?.path ?? meta.detail ?? 'diff'} diff={diff} />
            </div>
          ) : body ? (
            <ExpandedOutput id={detailsId} body={body} error={failed} />
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export default ToolCallRow;
