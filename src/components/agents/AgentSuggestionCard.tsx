import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Lightbulb, X } from 'lucide-react';
import { toast } from 'sonner';

import { Badge, Button } from '@/components/ui';
import { api } from '@/lib/api';
import { useAgentSuggestionStore } from '@/lib/store';
import type { AgentSuggestion } from '@/lib/types';

/** Suggestions never mutate state until the user explicitly accepts. */
export function AgentSuggestionCard({ suggestion }: { suggestion: AgentSuggestion }) {
  const { t } = useTranslation('agents');
  const [busy, setBusy] = useState(false);
  const resolve = useAgentSuggestionStore((state) => state.resolve);

  const accept = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api.acceptAgentSuggestion(suggestion.id);
      resolve(suggestion.conversationId, suggestion.id, 'accepted');
      window.dispatchEvent(new CustomEvent<string>('zylara:suggest', { detail: suggestion.prompt }));
      toast.success(t('suggestion.accepted'));
    } catch (error) {
      toast.error(t('suggestion.error'), { description: String(error) });
    } finally {
      setBusy(false);
    }
  };

  const dismiss = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api.dismissAgentSuggestion(suggestion.id);
      resolve(suggestion.conversationId, suggestion.id, 'dismissed');
    } catch (error) {
      toast.error(t('suggestion.error'), { description: String(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="flex items-start gap-3 rounded-xl bg-accent-soft/40 p-3">
      <Lightbulb aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-medium text-foreground">{suggestion.title}</p>
        {suggestion.description ? (
          <p className="mt-0.5 text-[11px] text-foreground-muted">{suggestion.description}</p>
        ) : null}
        <Badge tone="accent">{suggestion.kind}</Badge>
      </div>
      <div className="flex shrink-0 gap-1.5">
        <Button size="sm" onClick={() => void accept()} disabled={busy}>
          <Check className="mr-1 size-3.5" />
          {t('suggestion.accept')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void dismiss()} disabled={busy}>
          <X className="mr-1 size-3.5" />
          {t('suggestion.dismiss')}
        </Button>
      </div>
    </article>
  );
}
