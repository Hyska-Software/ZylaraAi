import { FlaskConical } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { AgentIconTile } from '@/components/agents/AgentSurfaces';

/**
 * Permanent notice on the Plugins page: the plugin platform is still
 * experimental, so its surfaces and permissions may change between releases.
 */
export function PluginExperimentalNotice() {
  const { t } = useTranslation('plugins');
  return (
    <div
      role="note"
      aria-label={t('experimental.label')}
      className="ui-info-card flex items-start gap-3 rounded-2xl bg-surface/80 px-3.5 py-3"
    >
      <AgentIconTile icon={FlaskConical} tone="accent" size="md" />
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-semibold text-foreground">{t('experimental.label')}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-foreground-muted">
          {t('experimental.body')}
        </p>
      </div>
    </div>
  );
}
