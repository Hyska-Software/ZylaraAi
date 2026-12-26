import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, MousePointerClick, Zap, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';

import { AgentConfirmDialog } from '@/components/agents/AgentConfirmDialog';
import { Badge, Spinner } from '@/components/ui';
import type { ComputerMode } from '@/lib/types';
import { cn } from '@/lib/utils';

const MODES: Array<{
  id: ComputerMode;
  icon: LucideIcon;
  titleKey: string;
  descriptionKey: string;
}> = [
  { id: 'observe', icon: Eye, titleKey: 'screen.computerMode.modes.observe.title', descriptionKey: 'screen.computerMode.modes.observe.description' },
  { id: 'ask', icon: MousePointerClick, titleKey: 'screen.computerMode.modes.ask.title', descriptionKey: 'screen.computerMode.modes.ask.description' },
  { id: 'auto', icon: Zap, titleKey: 'screen.computerMode.modes.auto.title', descriptionKey: 'screen.computerMode.modes.auto.description' },
];

interface Props {
  mode: ComputerMode;
  explicit: boolean;
  /** Conversation and basic computer capability are available. */
  available: boolean;
  /** The agent can perform input actions (computerUse or browserUse). */
  canInteract: boolean;
  disabledReason?: string | null;
  autoDisabledReason?: string | null;
  onModeChange: (mode: ComputerMode) => Promise<void>;
}

/**
 * Per-conversation computer policy selector. `auto` always asks for explicit
 * confirmation; the backend still enforces deny rules, app/host policy,
 * sensitive-window guards, pause/takeover and limits in that mode.
 */
export function ComputerModeControl({
  mode,
  explicit,
  available,
  canInteract,
  disabledReason = null,
  autoDisabledReason = null,
  onModeChange,
}: Props) {
  const { t } = useTranslation('agents');
  const [busyMode, setBusyMode] = useState<ComputerMode | null>(null);
  const [pendingAuto, setPendingAuto] = useState(false);

  const apply = async (next: ComputerMode) => {
    setBusyMode(next);
    try {
      await onModeChange(next);
      toast.success(
        t('screen.computerMode.saved', {
          mode: t(`screen.computerMode.modes.${next}.title` as never),
        }),
      );
    } catch (error) {
      toast.error(t('screen.computerMode.saveError'), { description: String(error) });
    } finally {
      setBusyMode(null);
    }
  };

  return (
    <section
      aria-labelledby="agent-computer-mode-title"
      className="ui-card overflow-hidden rounded-2xl bg-surface"
    >
      <header className="flex flex-wrap items-start gap-2 px-3 pb-2 pt-3">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3
              id="agent-computer-mode-title"
              className="min-w-0 text-[13px] font-semibold tracking-tight text-foreground"
            >
              {t('screen.computerMode.title')}
            </h3>
            <Badge tone={explicit ? 'accent' : 'neutral'}>
              {explicit ? t('screen.computerMode.explicit') : t('screen.computerMode.inherited')}
            </Badge>
          </div>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-foreground-muted">
            {t('screen.computerMode.description')}
          </p>
        </div>
      </header>

      <div className="px-2.5 pb-2.5">
        <div
          role="radiogroup"
          aria-labelledby="agent-computer-mode-title"
          className="flex flex-col gap-1.5"
        >
          {MODES.map((entry) => {
            const Icon = entry.icon;
            const selected = entry.id === mode;
            const optionDisabledReason =
              disabledReason
              ?? (!available
                ? t('screen.computerMode.disabled.unavailable')
                : entry.id !== 'observe' && !canInteract
                  ? t('screen.computerMode.disabled.noCapability')
                  : entry.id === 'auto' && autoDisabledReason
                    ? autoDisabledReason
                    : null);
            const disabled = Boolean(optionDisabledReason) || busyMode !== null || pendingAuto;
            return (
              <button
                key={entry.id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={t(entry.titleKey as never)}
                disabled={disabled}
                onClick={() => {
                  if (entry.id === mode) return;
                  if (entry.id === 'auto') {
                    setPendingAuto(true);
                    return;
                  }
                  void apply(entry.id);
                }}
                className={cn(
                  'group flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40',
                  selected
                    ? 'bg-accent-soft/55 ring-1 ring-inset ring-accent/20'
                    : 'bg-surface/60 hover:bg-surface-hover/70 active:bg-surface-active/70',
                  disabled && 'cursor-not-allowed opacity-60',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg',
                    selected ? 'bg-accent text-accent-foreground' : 'bg-surface-raised text-foreground-muted',
                  )}
                >
                  <Icon aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[12.5px] font-medium leading-snug text-foreground">
                    {t(entry.titleKey as never)}
                    {busyMode === entry.id ? (
                      <Spinner size="sm" className="text-accent" />
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-relaxed text-foreground-muted">
                    {disabledReason ?? (optionDisabledReason && optionDisabledReason !== disabledReason
                      ? optionDisabledReason
                      : t(entry.descriptionKey as never))}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-1 flex size-4 shrink-0 items-center justify-center rounded-full ring-1 ring-inset',
                    selected ? 'bg-accent ring-accent/30' : 'ring-border-strong',
                  )}
                >
                  {selected ? <span className="size-1.5 rounded-full bg-accent-foreground" /> : null}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <AgentConfirmDialog
        open={pendingAuto}
        title={t('screen.computerMode.confirmTitle')}
        description={t('screen.computerMode.confirmDescription')}
        confirmLabel={t('screen.computerMode.confirmLabel')}
        cancelLabel={t('common:actions.cancel')}
        onConfirm={() => {
          setPendingAuto(false);
          void apply('auto');
        }}
        onOpenChange={(open) => {
          if (!open) setPendingAuto(false);
        }}
      />
    </section>
  );
}
