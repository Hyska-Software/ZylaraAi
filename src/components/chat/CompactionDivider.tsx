/**
 * Divisor de compactação de contexto no transcript (docs/DESIGN.md §6,
 * docs/goals/code-harness/HARNESS.md §10.3).
 *
 * Três estados visuais:
 * - `active`: compactação em andamento (spinner + dica, `aria-busy`);
 * - `done`: divisor persistente com métricas e método, separando o histórico
 *   anterior da resposta gerada com o contexto compactado;
 * - `failed`: aviso não bloqueante (o turno continua com o histórico bruto).
 *
 * A colocação das marcas é pura (`placeCompactionMarks`) e testável: marcas
 * novas usam `afterMessageId`; eventos legados sem âncora caem para a contagem
 * de mensagens cobertas quando ela cabe no transcript.
 */
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Minimize2, TriangleAlert } from 'lucide-react';

import { Badge, Spinner } from '@/components/ui';
import type { ChatMessage, CompactionMark, CompactionMethod } from '@/lib/types';
import { cn, formatTokens } from '@/lib/utils';

export type CompactionDividerState = 'active' | 'done' | 'failed';

export interface CompactionDividerProps {
  state: CompactionDividerState;
  /** Marca persistida; obrigatória no estado `done`. */
  mark?: CompactionMark;
  /** Detalhe da falha (estado `failed`). */
  message?: string | null;
  className?: string;
}

function markSequence(id: string): number {
  const match = /^compaction-(\d+)$/.exec(id);
  return match ? Number(match[1]) : 0;
}

function compareMarks(a: CompactionMark, b: CompactionMark): number {
  return (
    a.createdAt - b.createdAt ||
    markSequence(a.id) - markSequence(b.id) ||
    a.id.localeCompare(b.id)
  );
}

/**
 * Mapeia cada marca concluída para o id da mensagem após a qual ela deve ser
 * renderizada. Âncoras ausentes (mensagem editada/removida) são ignoradas em
 * vez de deslocar o divisor para o lugar errado.
 */
export function placeCompactionMarks(
  messages: readonly ChatMessage[],
  marks: readonly CompactionMark[] | null | undefined,
): Map<string, CompactionMark[]> {
  const placements = new Map<string, CompactionMark[]>();
  if (!marks?.length || messages.length === 0) return placements;

  const indexById = new Map<string, number>();
  messages.forEach((message, index) => indexById.set(message.id, index));
  const ordered = [...marks].sort(compareMarks);
  const seen = new Set<string>();

  for (const mark of ordered) {
    if (!mark.id || seen.has(mark.id)) continue;
    if (!Number.isFinite(mark.messages) || mark.messages <= 0) continue;
    seen.add(mark.id);

    let index = -1;
    if (mark.afterMessageId) {
      const anchored = indexById.get(mark.afterMessageId);
      if (anchored === undefined) continue;
      index = anchored;
    } else if (mark.messages <= messages.length) {
      // Compatibilidade com eventos antigos: depois das N mensagens cobertas.
      index = mark.messages - 1;
    } else {
      continue;
    }

    const anchorId = messages[index].id;
    const bucket = placements.get(anchorId);
    if (bucket) bucket.push(mark);
    else placements.set(anchorId, [mark]);
  }

  return placements;
}

function methodLabel(method: CompactionMethod | undefined, t: TFunction<'chat'>): string | null {
  if (!method) return null;
  return method === 'local'
    ? t('compaction.method.local')
    : t('compaction.method.provider');
}

/**
 * Linha divisória acessível do transcript. O texto visível carrega a
 * informação (nunca só cor); o rótulo ARIA inclui o resumo completo.
 */
export function CompactionDivider({
  state,
  mark,
  message,
  className,
}: CompactionDividerProps) {
  const { t } = useTranslation('chat');

  if (state === 'done') {
    if (!mark) return null;
    const messagesText = t('compaction.messages', { count: mark.messages });
    const tokensText =
      mark.tokensFreed > 0
        ? t('compaction.tokensFreed', { tokens: formatTokens(mark.tokensFreed) })
        : null;
    const summary = [messagesText, tokensText].filter(Boolean).join(' · ');
    const method = methodLabel(mark.method, t);
    const fallback = mark.fallbackFrom ? t('compaction.fallback') : null;
    const detail = [summary, method, fallback].filter(Boolean).join(' · ');
    const ariaLabel = t('compaction.ariaDone', { summary: detail });

    return (
      <div
        role="separator"
        aria-label={ariaLabel}
        title={ariaLabel}
        className={cn('my-4 flex min-w-0 items-center gap-3', className)}
      >
        <span aria-hidden className="h-px min-w-4 flex-1 bg-border" />
        <div className="flex min-w-0 max-w-full flex-col items-center gap-1 rounded-2xl bg-surface-raised px-3 py-2 text-center shadow-sm ring-1 ring-inset ring-border">
          <div className="flex min-w-0 flex-wrap items-center justify-center gap-1.5">
            <span
              aria-hidden
              className="flex size-5 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent"
            >
              <Minimize2 className="size-3.5" strokeWidth={1.9} />
            </span>
            <span className="text-[11.5px] font-semibold tracking-tight text-foreground">
              {t('compaction.done')}
            </span>
            {method ? (
              <Badge tone="accent" size="sm">
                {method}
              </Badge>
            ) : null}
          </div>
          <p className="max-w-full text-[11px] leading-snug text-foreground-subtle tabular-nums">
            {summary}
          </p>
          {fallback ? (
            <p className="max-w-full text-[10.5px] leading-snug text-warning">{fallback}</p>
          ) : null}
        </div>
        <span aria-hidden className="h-px min-w-4 flex-1 bg-border" />
      </div>
    );
  }

  if (state === 'active') {
    const ariaLabel = t('compaction.activeAria');
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label={ariaLabel}
        title={ariaLabel}
        className={cn('my-4 flex min-w-0 items-center gap-3', className)}
      >
        <span aria-hidden className="h-px min-w-4 flex-1 bg-border" />
        <div className="flex min-w-0 max-w-full items-center gap-2 rounded-2xl bg-accent-soft px-3 py-2 ring-1 ring-inset ring-accent/20">
          <Spinner size="xs" className="text-accent" />
          <div className="min-w-0 text-left">
            <p className="text-[11.5px] font-medium leading-snug text-accent">
              {t('compaction.active')}
            </p>
            <p className="text-[10.5px] leading-snug text-foreground-muted">
              {t('compaction.activeHint')}
            </p>
          </div>
        </div>
        <span aria-hidden className="h-px min-w-4 flex-1 bg-border" />
      </div>
    );
  }

  const failureMessage = message?.trim() || null;
  const ariaLabel = failureMessage
    ? t('compaction.failedAria', { message: failureMessage })
    : t('compaction.failed');
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={ariaLabel}
      title={failureMessage ?? ariaLabel}
      className={cn('my-4 flex min-w-0 items-center gap-3', className)}
    >
      <span aria-hidden className="h-px min-w-4 flex-1 bg-border" />
      <div className="flex min-w-0 max-w-full items-start gap-2 rounded-2xl bg-warning-soft px-3 py-2 text-left ring-1 ring-inset ring-warning/25">
        <span
          aria-hidden
          className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md text-warning"
        >
          <TriangleAlert className="size-3.5" strokeWidth={1.9} />
        </span>
        <div className="min-w-0">
          <p className="text-[11.5px] font-semibold leading-snug text-warning">
            {t('compaction.failed')}
          </p>
          {failureMessage ? (
            <p
              className="max-w-full truncate text-[10.5px] leading-snug text-foreground-muted"
              title={failureMessage}
            >
              {failureMessage}
            </p>
          ) : null}
          <p className="text-[10.5px] leading-snug text-foreground-muted">
            {t('compaction.failedHint')}
          </p>
        </div>
      </div>
      <span aria-hidden className="h-px min-w-4 flex-1 bg-border" />
    </div>
  );
}
