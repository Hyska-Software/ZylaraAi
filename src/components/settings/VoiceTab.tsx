/**
 * Configurações → Voz: idioma do ditado (Automático + 20 idiomas mais falados),
 * modelos locais (baixar/remover/selecionar) e status do microfone. Todo o
 * processamento é local; a rede só é usada no download dos modelos.
 */
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Mic } from 'lucide-react';
import { toast } from 'sonner';

import {
  Button,
  ProgressBar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui';
import { useAppStore, useAudioStore } from '@/lib/store';
import { cn } from '@/lib/utils';

import { SettingRow, SettingsSection } from './shared';

function modelCopyKey(modelId: string): 'base' | 'small' {
  return modelId === 'small-q5_1' ? 'small' : 'base';
}

function formatMegabytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export function VoiceTab() {
  const { t } = useTranslation('settings');
  const language = useAppStore((state) => state.settings.audioDictationLanguage ?? 'auto');
  const selectedModel = useAppStore(
    (state) => state.settings.audioDictationModel ?? 'base-q5_1',
  );
  const saveSettings = useAppStore((state) => state.saveSettings);
  const status = useAudioStore((state) => state.status);
  const loading = useAudioStore((state) => state.loading);
  const error = useAudioStore((state) => state.error);
  const download = useAudioStore((state) => state.download);

  useEffect(() => {
    void useAudioStore.getState().refresh();
  }, []);

  const languages = status?.languages ?? [];
  const models = status?.models ?? [];
  const vadInstalled = status?.vadInstalled ?? false;
  const hasLanguageOption =
    language === 'auto' || languages.some((entry) => entry.code === language);
  const languageDescription =
    languages.length === 0 && loading
      ? t('voice.language.loading')
      : t('voice.language.description');

  const handleDownload = async (modelId: string) => {
    const ok = await useAudioStore.getState().startDownload(modelId);
    if (ok) toast.success(t('voice.toasts.downloaded'));
  };

  const handleRemove = async (modelId: string) => {
    const ok = await useAudioStore.getState().removeModel(modelId);
    if (ok) {
      toast.success(t('voice.toasts.removed'));
    } else {
      toast.error(t('voice.toasts.removeFailed'), {
        description: useAudioStore.getState().error ?? undefined,
      });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <SettingsSection
        title={t('voice.language.title')}
        description={t('voice.language.description')}
      >
        <SettingRow
          label={t('voice.language.label')}
          description={languageDescription}
        >
          <Select
            value={language}
            onValueChange={(value) => void saveSettings({ audioDictationLanguage: value })}
          >
            <SelectTrigger aria-label={t('voice.language.aria')} className="w-auto min-w-[13rem]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">{t('voice.language.auto')}</SelectItem>
              {!hasLanguageOption ? <SelectItem value={language}>{language}</SelectItem> : null}
              {languages.map((entry) => (
                <SelectItem key={entry.code} value={entry.code}>
                  {entry.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
      </SettingsSection>

      <SettingsSection
        title={t('voice.models.title')}
        description={t('voice.models.description')}
      >
        {error ? (
          <div className="flex flex-wrap items-center justify-between gap-2 py-2">
            <p role="alert" className="text-xs leading-relaxed text-danger">
              {error}
            </p>
            {!status ? (
              <Button
                size="sm"
                variant="secondary"
                loading={loading}
                onClick={() => void useAudioStore.getState().refresh()}
              >
                {t('voice.models.retry')}
              </Button>
            ) : null}
          </div>
        ) : null}

        {models.length === 0 && loading ? (
          <p className="py-2 text-xs text-foreground-muted">{t('voice.models.loading')}</p>
        ) : null}

        {models.map((model) => {
          const copy = modelCopyKey(model.id);
          const modelName = t(`voice.models.${copy}.name`);
          const needsDownload = !model.installed || !vadInstalled;
          const selected = selectedModel === model.id;
          const activeDownload = download?.modelId === model.id ? download : null;
          const percent = Math.round(activeDownload?.percent ?? 0);
          return (
            <div key={model.id} className="flex flex-col gap-2 py-3 first:pt-2 last:pb-2">
              <div className="flex flex-wrap items-start gap-3">
                <input
                  type="radio"
                  name="audio-dictation-model"
                  className="mt-1 size-4 shrink-0 accent-accent"
                  checked={selected}
                  onChange={() => void saveSettings({ audioDictationModel: model.id })}
                  aria-label={t('voice.models.selectAria', { model: modelName })}
                />
                <div className="min-w-0 flex-1 basis-56">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[13px] font-medium text-foreground">
                      {modelName}
                    </span>
                    <span
                      className={cn(
                        'text-[11px] font-medium',
                        model.installed ? 'text-success' : 'text-foreground-subtle',
                      )}
                    >
                      {model.installed
                        ? t('voice.models.installed')
                        : t('voice.models.notInstalled')}
                    </span>
                    {selected ? (
                      <span className="text-[11px] font-medium text-accent">
                        {t('voice.models.selected')}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-foreground-muted">
                    {t(`voice.models.${copy}.description`)}
                  </p>
                  <p className="mt-1 text-[11px] text-foreground-subtle">
                    {t('voice.models.size', { size: formatMegabytes(model.sizeBytes) })}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                  {model.installed ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={download !== null}
                      onClick={() => void handleRemove(model.id)}
                    >
                      {t('voice.models.remove')}
                    </Button>
                  ) : null}
                  {needsDownload ? (
                    <Button
                      size="sm"
                      variant={model.installed ? 'secondary' : 'primary'}
                      loading={activeDownload !== null}
                      disabled={download !== null && activeDownload === null}
                      onClick={() => void handleDownload(model.id)}
                    >
                      {model.installed
                        ? t('voice.models.downloadAgain')
                        : t('voice.models.download')}
                    </Button>
                  ) : null}
                </div>
              </div>

              {activeDownload ? (
                <div className="ml-7 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-foreground-muted">
                    <span>
                      {activeDownload.phase === 'verifying'
                        ? t('voice.models.verifying')
                        : t('voice.models.downloading', { percent })}
                    </span>
                    {activeDownload.phase !== 'verifying' ? (
                      <span className="tabular-nums">{percent}%</span>
                    ) : null}
                  </div>
                  <ProgressBar
                    value={activeDownload.phase === 'verifying' ? null : activeDownload.percent}
                    size="sm"
                    tone="accent"
                    label={
                      activeDownload.phase === 'verifying'
                        ? t('voice.models.verifying')
                        : t('voice.models.downloading', { percent })
                    }
                  />
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void useAudioStore.getState().cancelDownload()}
                    >
                      {t('voice.models.cancelDownload')}
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </SettingsSection>

      <SettingsSection
        title={t('voice.device.title')}
        description={t('voice.device.description')}
      >
        <SettingRow label={t('voice.device.label')}>
          <span
            className={cn(
              'inline-flex max-w-full items-center gap-1.5 text-xs font-medium',
              status?.inputAvailable ? 'text-success' : 'text-warning',
            )}
          >
            <Mic aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
            <span className="truncate">
              {status
                ? status.inputAvailable
                  ? (status.inputDevice ?? t('voice.device.available'))
                  : t('voice.device.unavailable')
                : loading
                  ? t('voice.device.loading')
                  : '—'}
            </span>
          </span>
        </SettingRow>
      </SettingsSection>
    </div>
  );
}
