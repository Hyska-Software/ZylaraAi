import { useTranslation } from 'react-i18next';
import { propNumber, propString } from '@/lib/genui';
import { Badge } from '@/components/ui';
import { badgeTone, isLiveStatus } from '../genuiTone';
import type { GenUINodeProps } from './GenUILayout';
import { ExternalButton, SafeMediaImage, uiText } from './GenUIMedia';

/** Agent identity header with a child slot for `actions`/`choices`. */
export function GenUIAgentCard({ props, children }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const name = propString(props, 'name');
  if (!name) return null;
  const avatar = propString(props, 'avatar');
  const status = propString(props, 'status', 'idle');
  const tone = badgeTone(status);
  const queue = propNumber(props, 'queue');
  const role = propString(props, 'role');
  const model = propString(props, 'model');

  return (
    <section
      data-tone={tone}
      className="genui-card genui-reveal genui-pad genui-lift flex min-w-0 flex-col gap-2.5"
      aria-label={name}
    >
      <div className="flex min-w-0 items-start gap-3">
        {avatar ? (
          <span className="relative shrink-0">
            {isLiveStatus(status) ? (
              <span aria-hidden className="absolute -inset-1 rounded-full bg-accent/15 blur-[2px]" />
            ) : null}
            <SafeMediaImage
              src={avatar}
              alt={propString(props, 'alt') || name}
              aspect="square"
              className="relative size-11 shrink-0 rounded-full"
            />
          </span>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h4 className="min-w-0 truncate text-[13.5px] font-semibold text-foreground">{name}</h4>
            <Badge tone={tone} size="sm">
              {isLiveStatus(status) ? <span aria-hidden className="genui-live-dot" /> : null}
              {uiText(t(`agentStatus.${status}`, { defaultValue: status }))}
            </Badge>
          </div>
          {role ? <span className="text-[11.5px] text-foreground-muted">{role}</span> : null}
          {propString(props, 'description') ? (
            <p className="text-[11.5px] leading-relaxed text-foreground-muted">{propString(props, 'description')}</p>
          ) : null}
          <div className="genui-meta flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-foreground-subtle">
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
