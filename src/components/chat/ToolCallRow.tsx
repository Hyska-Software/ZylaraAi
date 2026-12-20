import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  Copy,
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
import { useChatStore, useUiStore, type CodeSubagentTab } from '@/lib/store';
import { api } from '@/lib/api';
import type { ToolCallRecord, ToolImageRef } from '@/lib/types';
import { cn, copyText, formatDuration } from '@/lib/utils';
import { chatInteraction } from './interactionMotion';
import { ChatIconTile, TypingDots } from './ChatPrimitives';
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
      <div className="flex items-center gap-2 border-b border-border/70 px-2.5 py-1.5">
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
            'flex size-7 shrink-0 items-center justify-center rounded-lg text-foreground-subtle transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
            chatInteraction(reduceMotion, '', { press: true }),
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
        className="max-h-64 overflow-auto whitespace-pre-wrap break-words bg-background/50 p-2.5 font-mono text-[11px] leading-relaxed text-foreground-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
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
      <span className="flex h-24 items-center justify-center rounded-xl bg-surface px-2 text-[10px] text-foreground-subtle ring-1 ring-inset ring-border/70">
        {t('tool.imageUnavailable')}
      </span>
    );
  }
  return src ? (
    <a
      href={src}
      target="_blank"
      rel="noreferrer"
      className="block overflow-hidden rounded-xl bg-background ring-1 ring-inset ring-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      aria-label={t('tool.openScreenshot', { index: index + 1 })}
    >
      <img
        src={src}
        alt={t('tool.screenshotAlt', { index: index + 1 })}
        className="max-h-48 w-full object-contain"
      />
    </a>
  ) : (
    <span className="flex h-24 items-center justify-center rounded-xl bg-surface ring-1 ring-inset ring-border/70">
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
  const subagentConversationId =
    liveSubagent?.conversationId ?? subagentPresentation?.conversationId ?? null;

  const openSubagentChat = () => {
    if (!subagentConversationId) return;
    const target: CodeSubagentTab = {
      conversationId: subagentConversationId,
      taskCallId: liveSubagent?.taskCallId ?? tool.id,
      subagentType:
        liveSubagent?.subagentType ?? subagentPresentation?.subagentType ?? 'explore',
      description:
        liveSubagent?.description ?? subagentPresentation?.description ?? t('tool.subagentDefault'),
      providerId: liveSubagent?.providerId ?? subagentPresentation?.providerId ?? null,
      modelId: liveSubagent?.modelId ?? subagentPresentation?.modelId ?? null,
      effort: liveSubagent?.effort ?? subagentPresentation?.effort ?? null,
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
        <span className="shrink-0 rounded-full bg-surface-hover/60 px-1.5 py-0.5 font-mono text-[10px] tabular-nums ring-1 ring-inset ring-border/60">
          <span className="text-success">+{change.added}</span>{' '}
          <span className="text-danger">−{change.removed}</span>
        </span>
      ) : null}
      {exitCode != null ? (
        <span
          className={cn(
            'shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums ring-1 ring-inset',
            exitCode === 0
              ? 'bg-success-soft text-success ring-success/25'
              : 'bg-danger-soft text-danger ring-danger/25',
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
      {running ? <TypingDots className="shrink-0" /> : null}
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
    <li aria-label={meta.label} className={cn('min-w-0', className)}>
      {hasDetails ? (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={() => setExpanded((value) => !value)}
          data-live={running ? 'true' : undefined}
          data-tone={failed ? 'danger' : undefined}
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

      {liveSubagent || subagentConversationId ? (
        <div className="ui-chat-panel ml-1 mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl px-2.5 py-2 text-[11px] text-foreground-muted">
          {liveSubagent ? (
            <>
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset',
                  liveSubagent.status === 'running'
                    ? 'bg-accent-soft text-accent ring-accent/25'
                    : liveSubagent.status === 'error'
                      ? 'bg-danger-soft text-danger ring-danger/25'
                      : 'bg-success-soft text-success ring-success/25',
                )}
              >
                {liveSubagent.status === 'running'
                  ? t('tool.statusLive')
                  : liveSubagent.status === 'done'
                    ? t('tool.statusDone')
                    : liveSubagent.status === 'error'
                      ? t('tool.statusError')
                      : t('tool.statusCancelled')}
              </span>
              <span className="tabular-nums">{t('tool.steps', { count: liveSubagent.steps })}</span>
              {liveSubagent.usage?.totalTokens != null ? (
                <span className="tabular-nums">
                  {t('tool.tokens', { tokens: liveSubagent.usage.totalTokens })}
                </span>
              ) : null}
              {liveSubagent.effort ? (
                <span>{t('tool.effort', { effort: liveSubagent.effort })}</span>
              ) : null}
              <code className="min-w-0 truncate font-mono text-[10.5px] text-foreground-subtle">
                {liveSubagent.providerId}/{liveSubagent.modelId}
              </code>
              {liveSubagent.error ? (
                <span className="min-w-0 truncate text-danger">{liveSubagent.error}</span>
              ) : liveSubagent.text.trim() ? (
                <span className="min-w-0 max-w-[420px] truncate text-foreground-subtle">
                  {liveSubagent.text.trim().slice(-140)}
                </span>
              ) : null}
            </>
          ) : null}
          {subagentConversationId ? (
            <button
              type="button"
              onClick={openSubagentChat}
              className="ui-chat-source-chip ml-auto h-7 shrink-0 rounded-full px-2.5 text-[11px] font-semibold text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              {t('tool.openChat')}
            </button>
          ) : null}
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
        <div className="ml-1 mt-1.5">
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
