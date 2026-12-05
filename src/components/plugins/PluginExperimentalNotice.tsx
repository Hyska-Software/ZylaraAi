import { FlaskConical } from 'lucide-react';
import { useTranslation } from 'react-i18next';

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
      className="flex items-start gap-2 rounded-lg bg-accent-soft/40 px-4 py-3 text-[11px] text-accent"
    >
      <FlaskConical aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{t('experimental.label')}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-accent/90">
          {t('experimental.body')}
        </p>
      </div>
    </div>
  );
}
