/**
 * Modal with every ZylaraAI model. The switch on each row controls whether the
 * model shows up in the model picker (`zylaraAiDisabledModels` preference); the
 * current conversation model stays available regardless.
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, Search } from 'lucide-react';
import { formatContextWindow, formatPrice } from '@/lib/catalog';
import type { ModelInfo } from '@/lib/types';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Switch,
} from '@/components/ui';

export interface ZylaraModelsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  models: ModelInfo[];
  disabledModels: readonly string[];
  refreshing: boolean;
  onToggle: (modelId: string, active: boolean) => void;
  onEnableAll: () => void;
  onRefresh: () => void;
}

export function ZylaraModelsDialog({
  open,
  onOpenChange,
  models,
  disabledModels,
  refreshing,
  onToggle,
  onEnableAll,
  onRefresh,
}: ZylaraModelsDialogProps) {
  const { t } = useTranslation('settings');
  const [query, setQuery] = useState('');
  const disabledSet = useMemo(() => new Set(disabledModels), [disabledModels]);
  const activeModelCount = models.filter((model) => !disabledSet.has(model.id)).length;

  const needle = query.trim().toLocaleLowerCase();
  const filtered = useMemo(() => {
    if (!needle) return models;
    return models.filter((model) =>
      [model.name, model.id, model.family].some((value) =>
        value.toLocaleLowerCase().includes(needle),
      ),
    );
  }, [models, needle]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery('');
        onOpenChange(next);
      }}
    >
      <DialogContent size="lg" className="p-0">
        <DialogHeader className="gap-1 pr-12">
          <DialogTitle>{t('zylaraAi.models.dialogTitle')}</DialogTitle>
          <DialogDescription>{t('zylaraAi.models.dialogDescription')}</DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2 px-6">
          <div className="relative flex-1">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-foreground-subtle"
            />
            <Input
              className="pl-9"
              aria-label={t('zylaraAi.models.search')}
              placeholder={t('zylaraAi.models.searchPlaceholder')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <Button
            variant="outline"
            onClick={onRefresh}
            loading={refreshing}
            leftIcon={<RefreshCw aria-hidden className="size-3.5" />}
          >
            {refreshing ? t('zylaraAi.models.refreshing') : t('zylaraAi.models.refresh')}
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-3">
          {models.length === 0 ? (
            <div className="rounded-xl bg-surface px-3 py-3">
              <p className="text-[13px] font-medium text-foreground">
                {t('zylaraAi.models.empty')}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-foreground-muted">
                {t('zylaraAi.models.emptyHint')}
              </p>
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-6 text-center text-xs text-foreground-muted">
              {t('zylaraAi.models.noResults', { query: query.trim() })}
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {filtered.map((model) => {
                const active = !disabledSet.has(model.id);
                const switchId = `zylara-model-${model.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
                return (
                  <li key={model.id} className="flex items-start gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-foreground">
                        {model.name}
                        <Badge tone={active ? 'accent' : 'neutral'}>
                          {active ? t('zylaraAi.models.active') : t('zylaraAi.models.inactive')}
                        </Badge>
                      </p>
                      <p className="mt-0.5 break-all font-mono text-[11px] text-foreground-muted">
                        {model.id}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-foreground-subtle">
                        <span>{formatContextWindow(model.contextWindow)}</span>
                        <span>·</span>
                        <span>{formatPrice(model.cost ?? null)}</span>
                        {model.protocols.length > 0 ? (
                          <>
                            <span>·</span>
                            <span>{model.protocols.join(' / ')}</span>
                          </>
                        ) : null}
                      </p>
                    </div>
                    <Switch
                      id={switchId}
                      checked={active}
                      onCheckedChange={(checked) => onToggle(model.id, checked)}
                      aria-label={t('zylaraAi.models.toggleAria', { name: model.name })}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <DialogFooter>
          <p className="mr-auto text-xs text-foreground-muted">
            {t('zylaraAi.models.activeCount', {
              active: activeModelCount,
              total: models.length,
            })}
          </p>
          <Button variant="ghost" onClick={onEnableAll} disabled={disabledModels.length === 0}>
            {t('zylaraAi.models.enableAll')}
          </Button>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common:actions.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default ZylaraModelsDialog;
