import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bot } from 'lucide-react';
import { SubagentChatView } from '@/components/agent/SubagentChatView';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui';
import { api } from '@/lib/api';
import type { Conversation } from '@/lib/types';
import type { CodeSubagentTab } from '@/lib/store';
import { subagentDescription, subagentTypeLabel } from './agentUtils';

export function AgentSubagentsDialog({ conversationId }: { conversationId: string }) {
  const { t } = useTranslation('agents');
  const [open, setOpen] = useState(false);
  const [children, setChildren] = useState<Conversation[]>([]);
  const [target, setTarget] = useState<CodeSubagentTab | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void api.listSubagentConversations(conversationId).then((items) => {
      if (active) { setChildren(items); setError(false); }
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [open, conversationId]);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => { setTarget(null); setOpen(true); }}>
        <Bot aria-hidden className="mr-1 size-4" /> {t('tasks.subagents')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[75vh] max-w-4xl flex-col overflow-hidden">
          <DialogHeader><DialogTitle>{t('tasks.subagents')}</DialogTitle></DialogHeader>
          {target ? (
            <div className="min-h-0 flex-1">
              <Button size="sm" variant="ghost" onClick={() => setTarget(null)}>{t('channel.back')}</Button>
              <SubagentChatView target={target} />
            </div>
          ) : error ? <p role="alert">{t('tasks.subagentsError')}</p> : children.length === 0 ? (
            <p className="text-sm text-foreground-muted">{t('subagent.empty')}</p>
          ) : (
            <ul className="space-y-1 overflow-y-auto">
              {children.map((child) => (
                <li key={child.id}>
                  <Button variant="ghost" className="w-full justify-start" onClick={() => setTarget({
                    conversationId: child.id, taskCallId: child.subagentTaskCallId ?? '',
                    subagentType: child.subagentType ?? 'general',
                    description: subagentDescription(child.title), providerId: child.providerId, modelId: child.modelId,
                  })}>
                    {subagentTypeLabel(child.subagentType ?? 'general')} · {subagentDescription(child.title)}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
