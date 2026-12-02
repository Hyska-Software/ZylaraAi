import { useTranslation } from 'react-i18next';
import { propNumber, propString } from '@/lib/genui';
import { Badge } from '@/components/ui';
import type { GenUINodeProps } from './GenUILayout';
import { ExternalButton, SafeMediaImage, uiText } from './GenUIMedia';

const STATUS_TONE = {
  idle: 'neutral',
  running: 'success',
  waiting: 'warning',
  error: 'danger',
  offline: 'outline',
} as const;

/** Agent identity header with a child slot for `actions`/`choices`. */
export function GenUIAgentCard({ props, children }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const name = propString(props, 'name');
  if (!name) return null;
  const avatar = propString(props, 'avatar');
  const status = propString(props, 'status', 'idle');
  const tone = STATUS_TONE[status as keyof typeof STATUS_TONE] ?? 'neutral';
  const queue = propNumber(props, 'queue');
  const role = propString(props, 'role');
  const model = propString(props, 'model');

  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface-raised p-3" aria-label={name}>
      <div className="flex min-w-0 items-start gap-3">
        {avatar ? (
          <SafeMediaImage src={avatar} alt={propString(props, 'alt') || name} aspect="square" className="size-11 shrink-0 rounded-full" />
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h4 className="min-w-0 truncate text-[13.5px] font-semibold text-foreground">{name}</h4>
            <Badge tone={tone} size="sm">{uiText(t(`agentStatus.${status}`, { defaultValue: status }))}</Badge>
          </div>
          {role ? <span className="text-[11.5px] text-foreground-muted">{role}</span> : null}
          {propString(props, 'description') ? (
            <p className="text-[11.5px] leading-relaxed text-foreground-muted">{propString(props, 'description')}</p>
          ) : null}
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-foreground-subtle">
            {model ? <span>{t('agentCard.model', { model })}</span> : null}
            {queue !== undefined ? <span className="tabular-nums">{t('agentCard.queue', { count: queue })}</span> : null}
          </div>
          {propString(props, 'href') ? (
            <ExternalButton
              href={propString(props, 'href')}
              label={t('agentCard.open')}
              ariaLabel={t('media.openAria', { label: name })}
              className="px-0"
            />
          ) : null}
        </div>
      </div>
      {children ? <div className="flex min-w-0 flex-col gap-2">{children}</div> : null}
    </section>
  );
}
