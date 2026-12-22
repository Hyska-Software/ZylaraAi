/**
 * Badge (pill) do modo Plugin Creator dentro do campo de mensagem do composer.
 *
 * O modo é persistido na sessão Code (`creator/mode`) e habilita o prompt de
 * criação de plugins + a tool `validate_plugin`. O clique desativa o modo; o
 * estado vem do `codeStore` (otimista, com rollback no erro).
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Blocks } from 'lucide-react';

import { Tooltip } from '@/components/ui';
import { useCodeStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { COMPOSER_CHIP_ACTIVE_CLASS, COMPOSER_CHIP_CLASS } from './composerStyles';

export interface CreatorModeChipProps {
  conversationId: string;
  className?: string;
}

export function CreatorModeChip({ conversationId, className }: CreatorModeChipProps) {
  const { t } = useTranslation('composer');
  const creatorMode = useCodeStore(
    (state) => state.byConversation[conversationId]?.creatorMode ?? false,
  );
  const [pending, setPending] = useState(false);

  if (!creatorMode) return null;

  const deactivate = async () => {
    if (pending) return;
    setPending(true);
    try {
      await useCodeStore.getState().setCreatorMode(conversationId, false);
    } finally {
      setPending(false);
    }
  };

  return (
    <Tooltip content={t('creatorMode.tooltip')} side="top">
      <button
        type="button"
        aria-label={t('creatorMode.disable')}
        aria-pressed={true}
        disabled={pending}
        onClick={() => void deactivate()}
        className={cn(COMPOSER_CHIP_CLASS, COMPOSER_CHIP_ACTIVE_CLASS, className)}
      >
        <Blocks aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
        <span>{t('creatorMode.label')}</span>
      </button>
    </Tooltip>
  );
}
