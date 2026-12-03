import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Sparkles, Users } from 'lucide-react';
import { toast } from 'sonner';

import { AgentAvatar } from './AgentAvatar';
import { AgentDialogBody } from './AgentDialogBody';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui';
import { AGENT_TEMPLATES, localizedAgentTemplate } from '@/lib/agentTemplates';
import { createChannelFromTemplate } from '@/lib/channelTemplateApply';
import {
  CHANNEL_TEMPLATES,
  localizedChannelTemplate,
  type ChannelTemplate,
} from '@/lib/channelTemplates';
import type { AgentChannel } from '@/lib/types';

/** Gallery of ready-made teams: one pick creates the personas and the channel. */
export function AgentChannelTemplateDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (channel: AgentChannel) => void;
}) {
  const { t } = useTranslation('agents');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setBusyId(null);
    setError(null);
  }, [open]);

  const pick = async (template: ChannelTemplate) => {
    if (busyId) return;
    setBusyId(template.id);
    setError(null);
    try {
      const channel = await createChannelFromTemplate(template);
      toast.success(t('channelTemplatesDialog.created'), { description: channel.name });
      onCreated(channel);
      onOpenChange(false);
    } catch (caught) {
      const message = String(caught);
      setError(message);
      toast.error(t('channelTemplatesDialog.createError'), { description: message });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader className="pb-4 pr-12">
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-accent" />
            {t('channelTemplatesDialog.title')}
          </DialogTitle>
          <DialogDescription>{t('channelTemplatesDialog.description')}</DialogDescription>
        </DialogHeader>
        <AgentDialogBody className="space-y-4">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {CHANNEL_TEMPLATES.map((template) => {
              const localized = localizedChannelTemplate(template);
              const busy = busyId === template.id;
              return (
                <button
                  key={template.id}
                  type="button"
                  disabled={busyId !== null}
                  aria-label={t('channelTemplatesDialog.pickAria', { name: localized.name })}
                  onClick={() => void pick(template)}
                  className="flex min-h-44 flex-col rounded-xl bg-surface p-3.5 text-left transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-60"
                >
                  <span className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                    <Users className="size-4 shrink-0 text-accent" />
                    <span className="min-w-0 truncate">{localized.name}</span>
                    {busy ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : null}
                  </span>
                  <span className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-foreground-muted">
                    {localized.description}
                  </span>
                  <span className="mt-3 flex flex-wrap items-center gap-1.5">
                    {template.members.map((member) => {
                      const role = AGENT_TEMPLATES.find((entry) => entry.id === member.role);
                      if (!role) return null;
                      const memberText = localizedAgentTemplate(role);
                      return (
                        <span
                          key={member.role}
                          title={memberText.name}
                          className="flex items-center gap-1 rounded-lg bg-surface-hover px-1.5 py-1 text-[10px] text-foreground-muted"
                        >
                          <AgentAvatar avatar={role.avatar} size="sm" />
                          <span className="max-w-20 truncate">{memberText.name}</span>
                          {member.leader ? (
                            <Badge size="sm">{t('channelTemplatesDialog.leader')}</Badge>
                          ) : null}
                        </span>
                      );
                    })}
                  </span>
                  <span className="mt-auto pt-3 text-[11px] text-accent">
                    {busy
                      ? t('channelTemplatesDialog.creating')
                      : t('channelTemplatesDialog.use')}
                  </span>
                </button>
              );
            })}
          </div>
          {error ? (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger">
              {error}
            </p>
          ) : null}
        </AgentDialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busyId !== null}>
            {t('common:actions.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
