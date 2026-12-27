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

import { Badge } from '@/components/ui';
import type { ChatMessage, CompactionMark, CompactionMethod } from '@/lib/types';
import { cn, formatTokens } from '@/lib/utils';
import { TranscriptDivider } from './ChatPrimitives';

export type CompactionDividerState = 'active' | 'done' | 'failed';

export interface CompactionDividerProps {
  state: CompactionDividerState;
  /** Marca persistida; obrigatória no estado `done`. */
  mark?: CompactionMark;
  /** Detalhe da falha (estado `failed`). */
  message?: string | null;
  /**
   * Há um turno em andamento (a compactação pode continuar com o histórico
   * completo). Sem turno ativo, a falha só avisa que nada foi alterado.
   */
  turnActive?: boolean;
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
  turnActive = true,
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
      <TranscriptDivider
        icon={Minimize2}
        tone="accent"
        variant="block"
        tileSize="sm"
        ariaLabel={ariaLabel}
        title={ariaLabel}
        className={cn('my-4', className)}
        capsuleClassName="items-start px-3.5 py-2.5"
      >
        <div className="flex min-w-0 flex-col items-start gap-1 text-left">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="text-[11.5px] font-semibold tracking-tight text-foreground">
              {t('compaction.done')}
            </span>
            {method ? (
              <Badge tone="accent" size="sm">
                {method}
              </Badge>
            ) : null}
          </div>
          <p className="max-w-full text-[11px] leading-snug tabular-nums text-foreground-subtle">
            {summary}
          </p>
          {fallback ? (
            <p className="max-w-full text-[10.5px] leading-snug text-warning">{fallback}</p>
          ) : null}
        </div>
      </TranscriptDivider>
    );
  }

  if (state === 'active') {
    const ariaLabel = t('compaction.activeAria');
    return (
      <TranscriptDivider
        icon={Minimize2}
        tone="accent"
        busy
        tileSize="sm"
        role="status"
        ariaLive="polite"
        ariaBusy
        ariaLabel={ariaLabel}
        title={ariaLabel}
        className={cn('my-4', className)}
        capsuleClassName="px-3 py-2"
      >
        <div className="min-w-0 text-left">
          <p className="text-[11.5px] font-medium leading-snug text-accent">
            {t('compaction.active')}
          </p>
          <p className="text-[10.5px] leading-snug text-foreground-muted">
            {t('compaction.activeHint')}
          </p>
        </div>
      </TranscriptDivider>
    );
  }

  const failureMessage = message?.trim() || null;
  const ariaLabel = failureMessage
    ? t('compaction.failedAria', { message: failureMessage })
    : t('compaction.failed');
  return (
    <TranscriptDivider
      icon={TriangleAlert}
      tone="warning"
      variant="block"
      tileSize="sm"
      role="status"
      ariaLive="polite"
      ariaLabel={ariaLabel}
      title={failureMessage ?? ariaLabel}
      className={cn('my-4', className)}
      capsuleClassName="items-start px-3.5 py-2.5"
    >
      <div className="flex min-w-0 flex-col items-start gap-0.5 text-left">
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
          {turnActive ? t('compaction.failedHint') : t('compaction.failedHintIdle')}
        </p>
      </div>
    </TranscriptDivider>
  );
}
