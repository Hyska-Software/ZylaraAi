/**
 * Divisor de rodada automática do objetivo (`docs/goals/code-goals/PLAN.md`
 * §10.5).
 *
 * A rodada do objetivo é um turno normal, mas a mensagem de abertura não é do
 * usuário: o transcript mostra um divisor compacto (linha + `Target`) em vez de
 * uma bolha, sem editar/regenerar. Enquanto a rodada roda, o divisor ganha um
 * spinner; depois, mostra o horário relativo em que começou.
 */
import { useTranslation } from 'react-i18next';
import { Target } from 'lucide-react';

import { cn, relativeTime } from '@/lib/utils';
import { TranscriptDivider } from './ChatPrimitives';

export interface GoalRoundDividerProps {
  /** Timestamp de criação da mensagem de abertura da rodada. */
  createdAt: number;
  /** Rodada em andamento (turno `goal_round` desta conversa). */
  streaming?: boolean;
  className?: string;
}

/** Linha divisória acessível que marca uma rodada automática no transcript. */
export function GoalRoundDivider({
  createdAt,
  streaming = false,
  className,
}: GoalRoundDividerProps) {
  const { t } = useTranslation('chat');
  const when = relativeTime(createdAt);
  const label = streaming
    ? t('goalRound.label')
    : t('goalRound.labelWithTime', { when });

  return (
    <TranscriptDivider
      icon={Target}
      tone="accent"
      busy={streaming}
      ariaLabel={label}
      className={cn('my-3', className)}
    >
      <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-foreground-muted">
        <span className="truncate">{t('goalRound.text')}</span>
        <span aria-hidden className="shrink-0 text-foreground-subtle">
          ·
        </span>
        <span className="shrink-0 tabular-nums text-foreground-subtle">{when}</span>
      </span>
    </TranscriptDivider>
  );
}
