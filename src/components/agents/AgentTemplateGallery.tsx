import { useTranslation } from 'react-i18next';
import { Bot } from 'lucide-react';

import { AgentAvatar } from './AgentAvatar';
import {
  AGENT_TEMPLATES,
  localizedAgentTemplate,
  pluginAgentTemplates,
  type AgentTemplate,
} from '@/lib/agentTemplates';
import { usePluginStore } from '@/lib/plugins/store';
import { Badge } from '@/components/ui';
import { cn } from '@/lib/utils';

/**
 * Gallery shared by the templates dialog and the editor tab. Picking a card
 * only reports the choice: the caller decides between creating an agent and
 * filling the form that is already open.
 */
export function AgentTemplateGallery({
  onPick,
  selectedId = null,
}: {
  onPick: (template: AgentTemplate) => void | Promise<void>;
  selectedId?: string | null;
}) {
  const { t } = useTranslation('agents');
  const pluginTemplates = usePluginStore((state) => state.snapshot.agentTemplates) ?? [];
  const templates = [
    ...pluginAgentTemplates(pluginTemplates),
    ...AGENT_TEMPLATES,
  ];
  return (
    <div className="grid gap-2 md:grid-cols-2">
      {templates.map((template) => {
        const localized = localizedAgentTemplate(template);
        const selected = selectedId === template.id;
        return (
          <button
            key={template.id}
            type="button"
            aria-pressed={selected}
            onClick={() => void onPick(template)}
            className={cn(
              'group flex min-h-32 flex-col rounded-lg bg-surface p-3 text-left transition-colors hover:bg-surface-hover/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
              selected && 'bg-accent-soft/40 ring-2 ring-accent/40',
            )}
          >
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="flex size-8 items-center justify-center rounded-md bg-surface-hover text-[17px]"
              >
                <AgentAvatar avatar={template.avatar} size="sm" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold text-foreground">
                  {localized.name}
                </span>
                <span className="block truncate text-[11px] text-foreground-muted">
                  {t('templatesDialog.roleWithDepartment', {
                    role: localized.role,
                    department: localized.department,
                  })}
                </span>
                {localized.plugin ? (
                  <Badge size="sm" className="mt-1">
                    {t('templatesDialog.fromPlugin', { name: localized.plugin.name })}
                  </Badge>
                ) : null}
              </span>
            </span>
            <span className="mt-2 line-clamp-2 text-[12px] leading-relaxed text-foreground-muted">
              {localized.description}
            </span>
            <span className="mt-auto flex items-center gap-1 pt-2 text-[10px] text-accent">
              <Bot className="size-3" />
              {t('templatesDialog.use')}
            </span>
          </button>
        );
      })}
    </div>
  );
}
