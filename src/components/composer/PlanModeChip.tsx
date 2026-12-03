/**
 * Badge (pill) do modo Plano dentro do campo de mensagem do composer.
 *
 * Pedido de produto: quando o modo Plano está ativo, ele aparece como um pill
 * accent no campo — no mesmo lugar/estilo do chip `/goal` — com o ícone e o
 * rótulo escrito "Plano" (na versão anterior era somente o ícone). O clique
 * cancela uma intenção pendente ou desativa o modo já confirmado pelo backend.
 *
 * O componente lê o estado efetivo do `codeStore` (intenção pendente primeiro,
 * snapshot autoritativo depois). A linha de chips que o hospeda (ao lado do
 * chip `/goal`) fica no `Composer`.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ListChecks } from 'lucide-react';

import { Tooltip } from '@/components/ui';
import { effectivePlanMode, useCodeStore } from '@/lib/store';
import { cn } from '@/lib/utils';

export interface PlanModeChipProps {
  conversationId: string;
  className?: string;
}

/**
 * Pill accent com ícone `ListChecks` + rótulo "Plano": visível apenas com
 * `planMode` ativo; clicar (em qualquer parte) desativa pelo `codeStore`.
 */
export function PlanModeChip({ conversationId, className }: PlanModeChipProps) {
  const { t } = useTranslation('composer');
  const planMode = useCodeStore((state) =>
    effectivePlanMode(state.byConversation[conversationId]),
  );
  const staged = useCodeStore(
    (state) => state.byConversation[conversationId]?.pendingPlanMode ?? null,
  );
  const [busy, setBusy] = useState(false);

  if (!planMode) return null;

  const deactivate = async () => {
    if (busy) return;
    const store = useCodeStore.getState();
    // Cancelling a staged toggle never reaches the backend; a committed mode
    // is released immediately so the running turn can continue.
    if (store.byConversation[conversationId]?.pendingPlanMode != null) {
      store.stagePlanMode(conversationId, null);
      return;
    }
    setBusy(true);
    try {
      await store.setPlanMode(conversationId, false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Tooltip content={t(staged === true ? 'planMode.pendingTooltip' : 'planMode.tooltip')} side="top">
      <button
        type="button"
        aria-label={t('planMode.disable')}
        aria-pressed={true}
        disabled={busy}
        onClick={() => void deactivate()}
        className={cn(
          'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-accent-soft px-2.5',
          'text-[12px] font-medium text-foreground',
          'transition-colors duration-150 hover:bg-accent-soft/80',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
          'disabled:pointer-events-none disabled:opacity-60',
          className,
        )}
      >
        <ListChecks aria-hidden className="size-3.5 shrink-0 text-accent" strokeWidth={1.75} />
        <span>{t('planMode.label')}</span>
      </button>
    </Tooltip>
  );
}
