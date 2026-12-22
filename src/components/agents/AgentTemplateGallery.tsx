import { useTranslation } from 'react-i18next';
import { ArrowUpRight, Bot } from 'lucide-react';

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
      {templates.map((template, index) => {
        const localized = localizedAgentTemplate(template);
        const selected = selectedId === template.id;
        return (
          <button
            key={template.id}
            type="button"
            aria-pressed={selected}
            onClick={() => void onPick(template)}
            style={{ animationDelay: `${Math.min(index * 30, 240)}ms` }}
            className={cn(
              'ui-card agent-reveal agent-lift group relative flex min-h-32 flex-col overflow-hidden rounded-2xl p-3.5 text-left transition-colors hover:bg-surface-hover/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
              selected ? 'bg-accent-soft/30' : 'bg-surface',
            )}
          >
            {selected ? (
              <span
                aria-hidden="true"
                data-selected-rail="true"
                className="pointer-events-none absolute inset-y-3 left-0 w-0.5 rounded-full bg-accent"
              />
            ) : null}
            <span className="flex items-center gap-2.5">
              <AgentAvatar avatar={template.avatar} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-foreground transition-colors group-hover:text-accent">
                  {localized.name}
                </span>
                <span className="block truncate text-[11px] text-foreground-muted">
                  {t('templatesDialog.roleWithDepartment', {
                    role: localized.role,
                    department: localized.department,
                  })}
                </span>
                {localized.plugin ? (
                  <Badge size="sm" tone="neutral" className="mt-1">
                    {t('templatesDialog.fromPlugin', { name: localized.plugin.name })}
                  </Badge>
                ) : null}
              </span>
            </span>
            <span className="mt-2 line-clamp-2 text-[12px] leading-relaxed text-foreground-muted">
              {localized.description}
            </span>
            <span className="mt-auto flex items-center gap-1.5 pt-2 text-[11px] font-medium text-accent">
              <Bot className="size-3.5" aria-hidden="true" strokeWidth={1.75} />
              <span>{t('templatesDialog.use')}</span>
              <ArrowUpRight
                aria-hidden="true"
                className="ml-auto size-3.5 text-foreground-subtle transition-all duration-200 ease-out-soft group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent"
              />
            </span>
          </button>
        );
      })}
    </div>
  );
}
