/**
 * Dismissible banner for turn failures that need an explicit next action
 * (T4.4a / PLAN §1.5):
 *
 * - plan limit hit → "Limite de uso atingido" + **Gerenciar uso** (external);
 * - plan not eligible → explanation, no retry;
 * - missing/expired credential → **Abrir Provedores** (same CTA as D9);
 * - ZylaraAI insufficient credits → **Comprar créditos** (site billing);
 * - ZylaraAI monthly quota → **Ajustar cota** (Settings → ZylaraAI).
 *
 * Unrelated turn errors are not rendered here (they stay on the message error
 * card/toast). The banner never invents quota numbers.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CreditCard, ExternalLink, Gauge, KeyRound, ShieldAlert, TriangleAlert, X } from 'lucide-react';
import { Button, IconButton } from '@/components/ui';
import { ChatIconTile } from './ChatPrimitives';
import { openExternalUrl } from './external';
import {
  AUTH_REQUIRED_BODY,
  AUTH_REQUIRED_TITLE,
  CHATGPT_USAGE_URL,
  CREDITS_BODY,
  CREDITS_TITLE,
  PLAN_LIMIT_TITLE,
  PLAN_NOT_ELIGIBLE_BODY,
  PLAN_NOT_ELIGIBLE_TITLE,
  QUOTA_BODY,
  QUOTA_TITLE,
  creditsBillingUrl,
  planLimitDescription,
  turnErrorKind,
} from './turnError';

export interface TurnErrorBannerProps {
  /** `TurnEvent::Error.code` (raw `subscription_sharing_*` or neutral app code). */
  code?: string | null;
  /** Actionable hint sent by the backend (body copy addressed to the user). */
  hint?: string | null;
  /** Whether the active provider is signed in with ChatGPT plan usage. */
  planProvider?: boolean;
  /** Usage/billing dashboard URL; falls back to the ChatGPT dashboard. */
  usageUrl?: string | null;
  /** Exact ZylaraAI billing URL (`/billing`), when known. */
  billingUrl?: string | null;
  /** Opens Settings → Provedores. */
  onOpenProviders: () => void;
  /** Opens Settings → ZylaraAI (quota editor). */
  onOpenZylara?: () => void;
}

export function TurnErrorBanner({
  code,
  hint,
  planProvider = false,
  usageUrl,
  billingUrl,
  onOpenProviders,
  onOpenZylara,
}: TurnErrorBannerProps) {
  const { t } = useTranslation('chat');
  const kind = turnErrorKind(code, { planProvider });
  const signature = `${kind ?? ''}|${code ?? ''}|${hint ?? ''}`;
  const [dismissed, setDismissed] = useState<string | null>(null);

  if (!kind || dismissed === signature) return null;

  const isPlanLimit = kind === 'plan-limit';
  const isPlanNotEligible = kind === 'plan-not-eligible';
  const isCredits = kind === 'credits';
  const isQuota = kind === 'quota';
  const Icon = isPlanLimit
    ? TriangleAlert
    : isPlanNotEligible
      ? ShieldAlert
      : isCredits
        ? CreditCard
        : isQuota
          ? Gauge
          : KeyRound;
  const title = t(
    isPlanLimit
      ? PLAN_LIMIT_TITLE
      : isPlanNotEligible
        ? PLAN_NOT_ELIGIBLE_TITLE
        : isCredits
          ? CREDITS_TITLE
          : isQuota
            ? QUOTA_TITLE
            : AUTH_REQUIRED_TITLE,
  );
  const body = isPlanLimit
    ? planLimitDescription(hint)
    : hint?.trim() ||
      t(
        isPlanNotEligible
          ? PLAN_NOT_ELIGIBLE_BODY
          : isCredits
            ? CREDITS_BODY
            : isQuota
              ? QUOTA_BODY
              : AUTH_REQUIRED_BODY,
      );
  const target = usageUrl?.trim() || CHATGPT_USAGE_URL;
  const creditsTarget = creditsBillingUrl(usageUrl, billingUrl) || CHATGPT_USAGE_URL;
  const tone = kind === 'auth-required' ? 'danger' : 'warning';

  return (
    <div
      role="alert"
      data-tone={tone}
      className="ui-chat-alert mb-2 flex flex-wrap items-start gap-3 rounded-2xl p-3"
    >
      <ChatIconTile tone={tone} size="md">
        <Icon aria-hidden className="size-4" strokeWidth={2} />
      </ChatIconTile>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold tracking-tight text-foreground">{title}</p>
        <p className="mt-0.5 text-[12px] leading-relaxed text-foreground-muted">{body}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1">
        {isPlanLimit ? (
          <Button
            variant="primary"
            size="sm"
            leftIcon={<ExternalLink className="size-4" strokeWidth={1.75} />}
            onClick={() => void openExternalUrl(target)}
          >
            {t('turnError.planLimit.manageUsage')}
          </Button>
        ) : isCredits ? (
          <Button
            variant="primary"
            size="sm"
            leftIcon={<CreditCard className="size-4" strokeWidth={1.75} />}
            onClick={() => void openExternalUrl(creditsTarget)}
          >
            {t('turnError.credits.buy')}
          </Button>
        ) : isQuota ? (
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Gauge className="size-4" strokeWidth={1.75} />}
            onClick={() => (onOpenZylara ? onOpenZylara() : onOpenProviders())}
          >
            {t('turnError.quota.adjust')}
          </Button>
        ) : (
          <Button variant="secondary" size="sm" onClick={onOpenProviders}>
            {t('turnError.openProviders')}
          </Button>
        )}
        <IconButton
          label={t('turnError.dismiss')}
          size="sm"
          variant="ghost"
          className="rounded-full"
          onClick={() => setDismissed(signature)}
        >
          <X className="size-4" strokeWidth={1.75} />
        </IconButton>
      </div>
    </div>
  );
}
