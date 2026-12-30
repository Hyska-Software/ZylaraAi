/**
 * Compact ZylaraAI card shown in Settings → Providers. Account, credits,
 * API-key provisioning, quota and usage live in the dedicated "ZylaraAI" tab;
 * this card summarizes state and offers a shortcut + connection test.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { BrandMark } from '@/components/chat/BrandMark';
import { formatCredits } from '@/lib/zylaraAi';
import { useAppStore } from '@/lib/store/appStore';
import { useZylaraAiStore } from '@/lib/store/zylaraAiStore';
import { Badge, Button, Spinner } from '@/components/ui';

export interface ZylaraAiProviderCardProps {
  /** Opens Settings → ZylaraAI. */
  onOpenZylaraAi?: () => void;
}

export function ZylaraAiProviderCard({ onOpenZylaraAi }: ZylaraAiProviderCardProps) {
  const { t, i18n } = useTranslation('settings');
  const locale = i18n.language?.toLowerCase().startsWith('pt')
    ? 'pt-BR'
    : i18n.language?.toLowerCase().startsWith('es')
      ? 'es'
      : i18n.language?.toLowerCase().startsWith('zh')
        ? 'zh-CN'
        : i18n.language?.toLowerCase().startsWith('fr')
          ? 'fr'
          : i18n.language?.toLowerCase().startsWith('ru')
            ? 'ru'
            : 'en-US';
  const status = useZylaraAiStore((state) => state.status);
  const statusLoading = useZylaraAiStore((state) => state.statusLoading);
  const overview = useZylaraAiStore((state) => state.overview);
  const error = useZylaraAiStore((state) => state.error);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    void useZylaraAiStore.getState().init();
  }, []);

  const signedIn = status?.state === 'signed-in';
  const keyConfigured = Boolean(status?.apiKeyConfigured);

  const testConnection = async () => {
    setTesting(true);
    try {
      const result = await useAppStore.getState().validateProvider('zylara-ai');
      if (result.ok) {
        toast.success(t('zylaraAi.providerCard.testOk', { models: result.models ?? 0 }));
      } else {
        toast.error(result.message || t('zylaraAi.providerCard.testFail'));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-[13px] leading-relaxed text-foreground-muted">
          {t('zylaraAi.providerCard.description')}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {statusLoading && !status ? (
            <Spinner size="sm" />
          ) : (
            <>
              <Badge tone={signedIn ? 'success' : 'neutral'}>
                {t('zylaraAi.providerCard.account')}:{' '}
                {signedIn
                  ? t('zylaraAi.providerCard.connected')
                  : t('zylaraAi.providerCard.notConnected')}
              </Badge>
              <Badge tone={keyConfigured ? 'success' : 'warning'}>
                {t('zylaraAi.providerCard.apiKey')}:{' '}
                {keyConfigured
                  ? t('zylaraAi.providerCard.configured')
                  : t('zylaraAi.providerCard.missing')}
              </Badge>
            </>
          )}
        </div>
        {overview ? (
          <p className="mt-3 text-[13px] text-foreground-muted">
            {t('zylaraAi.providerCard.balance')}:{' '}
            <span className="font-semibold text-foreground">
              {formatCredits(overview.credits.balanceMicroCredits, locale)}{' '}
              {t('zylaraAi.credits.unit')}
            </span>
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-2 text-xs leading-relaxed text-danger">
            {error}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          onClick={onOpenZylaraAi}
          disabled={!onOpenZylaraAi}
          leftIcon={<BrandMark size={16} />}
          rightIcon={<ExternalLink className="size-3.5" />}
        >
          {t('zylaraAi.providerCard.open')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void testConnection()}
          loading={testing}
          leftIcon={<RefreshCw className="size-3.5" strokeWidth={1.75} />}
        >
          {testing ? t('zylaraAi.providerCard.testing') : t('zylaraAi.providerCard.test')}
        </Button>
      </div>

      <p className="text-[11px] leading-relaxed text-foreground-subtle">
        {t('zylaraAi.providerCard.hint')}
      </p>
    </div>
  );
}

export default ZylaraAiProviderCard;
