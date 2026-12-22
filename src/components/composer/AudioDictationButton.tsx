/**
 * Botão de microfone do composer + popover de preparação do modelo local.
 *
 * - Sem modelo/VAD instalado, o clique abre o popover para baixar (uma vez)
 *   com progresso, cancelamento e atalho para Configurações → Voz.
 * - Com modelo pronto, o clique inicia o ditado; durante a escuta o botão fica
 *   ativo e um novo clique para (finaliza a fala). O texto entra no rascunho
 *   pelo `Composer`.
 * - Enquanto o turno está em streaming o botão fica desabilitado.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Mic } from 'lucide-react';
import { toast } from 'sonner';

import { Button, Popover, PopoverAnchor, PopoverContent, ProgressBar, Spinner } from '@/components/ui';
import { audioModelById, audioModelReady, useAudioStore } from '@/lib/store';
import { cn } from '@/lib/utils';

import {
  COMPOSER_TOOL_ACTIVE_CLASS,
  COMPOSER_TOOL_CLASS,
  COMPOSER_TOOL_ICON_CLASS,
} from './composerStyles';
import { formatMegabytes } from './dictationDraft';
import type { DictationPhase } from './useAudioDictation';

export interface AudioDictationButtonProps {
  phase: DictationPhase;
  /** Modelo escolhido nas configurações (id do catálogo do backend). */
  modelId: string;
  /** Nome localizado do modelo (ex.: "Base"), usado no popover. */
  modelLabel: string;
  /** Desabilitado durante streaming de resposta. */
  disabled?: boolean;
  onStart: () => void;
  onStop: () => void;
  onOpenSettings: () => void;
}

export function AudioDictationButton({
  phase,
  modelId,
  modelLabel,
  disabled = false,
  onStart,
  onStop,
  onOpenSettings,
}: AudioDictationButtonProps) {
  const { t } = useTranslation('composer');
  const status = useAudioStore((state) => state.status);
  const error = useAudioStore((state) => state.error);
  const download = useAudioStore((state) => state.download);
  const [checking, setChecking] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);

  // Sair de idle (início vindo de qualquer lugar) fecha o popover de setup.
  useEffect(() => {
    if (phase !== 'idle') setSetupOpen(false);
  }, [phase]);

  const busy = checking || phase === 'starting' || phase === 'stopping';
  const listening = phase === 'listening';
  const label = listening
    ? t('audio.actions.stop')
    : phase === 'starting'
      ? t('audio.actions.starting')
      : phase === 'stopping'
        ? t('audio.actions.stopping')
        : t('audio.actions.start');

  const handleClick = async () => {
    if (disabled || busy) return;
    if (listening) {
      onStop();
      return;
    }
    if (phase !== 'idle') return;

    let current = useAudioStore.getState().status;
    if (!current) {
      setChecking(true);
      await useAudioStore.getState().refresh();
      setChecking(false);
      current = useAudioStore.getState().status;
    }
    if (!current) {
      toast.error(t('audio.toasts.statusErrorTitle'), {
        description: useAudioStore.getState().error ?? t('audio.toasts.errorTitle'),
      });
      return;
    }
    if (!audioModelReady(current, modelId)) {
      setSetupOpen(true);
      return;
    }
    onStart();
  };

  const handleDownload = async () => {
    const ok = await useAudioStore.getState().startDownload(modelId);
    if (ok) {
      setSetupOpen(false);
      toast.success(t('audio.setup.readyToast'));
    }
  };

  const model = audioModelById(status, modelId);
  const downloadThisModel = download?.modelId === modelId;
  const progressPercent = downloadThisModel ? Math.round(download?.percent ?? 0) : 0;

  return (
    <Popover open={setupOpen} onOpenChange={setSetupOpen}>
      <PopoverAnchor asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={listening ? true : undefined}
          aria-busy={busy || undefined}
          disabled={disabled || busy}
          onClick={() => void handleClick()}
          className={cn(
            COMPOSER_TOOL_CLASS,
            COMPOSER_TOOL_ICON_CLASS,
            listening && COMPOSER_TOOL_ACTIVE_CLASS,
            disabled && 'cursor-not-allowed',
          )}
        >
          {busy ? (
            <Spinner size="sm" />
          ) : (
            <Mic aria-hidden className="size-4" strokeWidth={1.75} />
          )}
        </button>
      </PopoverAnchor>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        collisionPadding={12}
        aria-label={t('audio.setup.title')}
        className="w-[min(22rem,calc(100vw-2rem))] p-3"
      >
        <div className="flex flex-col gap-2.5">
          <div className="flex items-start gap-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <Mic aria-hidden className="size-4" strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-foreground">
                {t('audio.setup.title')}
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-foreground-muted">
                {t('audio.setup.description', { model: modelLabel })}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-active/60 px-2.5 py-2 text-[11px] text-foreground-muted">
            <span className="font-semibold text-foreground">{modelLabel}</span>
            {model ? (
              <span>{t('audio.setup.size', { size: formatMegabytes(model.sizeBytes) })}</span>
            ) : null}
          </div>

          {error ? (
            <p role="alert" className="text-[11px] leading-relaxed text-danger">
              {error}
            </p>
          ) : null}

          {download ? (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] text-foreground-muted">
                <span>
                  {download.phase === 'verifying'
                    ? t('audio.setup.verifying')
                    : downloadThisModel
                      ? t('audio.setup.downloading', { percent: progressPercent })
                      : t('audio.setup.otherDownload')}
                </span>
                {downloadThisModel && download.phase !== 'verifying' ? (
                  <span className="tabular-nums">{progressPercent}%</span>
                ) : null}
              </div>
              <ProgressBar
                value={downloadThisModel && download.phase !== 'verifying' ? download.percent : null}
                size="sm"
                tone="accent"
                label={
                  download.phase === 'verifying'
                    ? t('audio.setup.verifying')
                    : t('audio.setup.downloading', { percent: progressPercent })
                }
              />
              <div className="flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void useAudioStore.getState().cancelDownload()}
                >
                  {t('audio.actions.cancelDownload')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSetupOpen(false);
                  onOpenSettings();
                }}
              >
                {t('audio.actions.openSettings')}
              </Button>
              <Button variant="primary" size="sm" onClick={() => void handleDownload()}>
                {t('audio.actions.download')}
              </Button>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
