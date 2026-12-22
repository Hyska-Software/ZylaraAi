/**
 * Indicador de cache de prompt em tempo real (docs/goals/prompt-cache/PLAN.md §7,
 * docs/research/cache-audit-ui.md §4).
 *
 * O backend é dono da verdade: `cache_stats` chega uma vez por request de wire e
 * `get_cache_stats` restaura o agregado ao reabrir a conversa. Este arquivo só
 * projeta esses fatos (`CacheConversationUi`) em UI — nunca recalcula hit% a
 * partir de estimativas locais. Quando o provedor não reporta cache, mostra `—`,
 * nunca `0%`.
 *
 * As três peças são reaproveitadas pelos dois layouts:
 * - `CacheHitChip`: chip cache-first do composer do Chat (com popover próprio);
 * - `CacheChipSegment`: segmento `Zap + %` do chip dentro do `ContextMeter` (Code);
 * - `CacheDiagnostics`: corpo do painel de diagnóstico (compartilhado pelos dois).
 */
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Zap } from 'lucide-react';
import { toast } from 'sonner';

import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui';
import { t as globalT } from '@/lib/i18n';
import { formatCacheHit } from '@/lib/cache';
import { useAppStore } from '@/lib/store';
import type { CacheConversationUi } from '@/lib/store/cacheStore';
import type { CacheBreakReason, CacheSample, CacheState, CacheStats } from '@/lib/types';
import { cn, copyText, formatCost, formatTokens, relativeTime } from '@/lib/utils';
import {
  cacheBreakLabel,
  cacheStateLabel,
  cacheStateTone,
  formatCacheTtl,
} from './cacheDiagnostics';
import { requestCacheDiagnostics } from './cacheDiagnosticsRequest';
import { ContextRow, ContextStatusPill } from './ContextMeterPrimitives';
import {
  CONTEXT_BAR_CLASS,
  CONTEXT_CACHE_TRIGGER_CLASS,
  CONTEXT_CTA_CLASS,
  CONTEXT_GHOST_BUTTON_CLASS,
  CONTEXT_KPI_GRID_CLASS,
  CONTEXT_KPI_LABEL_CLASS,
  CONTEXT_KPI_TILE_CLASS,
  CONTEXT_KPI_VALUE_CLASS,
  CONTEXT_NOTE_CLASS,
  CONTEXT_POPOVER_CLASS,
  CONTEXT_SECONDARY_LIST_CLASS,
  CONTEXT_SECTION_CLASS,
  CONTEXT_SECTION_TITLE_CLASS,
  CONTEXT_STATUS_ROW_CLASS,
} from './contextMeterStyles';

type CacheTone = 'success' | 'warning' | 'danger' | 'muted' | 'accent';

const TONE_CLASSES: Record<CacheTone, { icon: string; dot: string }> = {
  success: { icon: 'text-success', dot: 'bg-success' },
  warning: { icon: 'text-warning', dot: 'bg-warning' },
  danger: { icon: 'text-danger', dot: 'bg-danger' },
  muted: { icon: 'text-foreground-subtle', dot: 'bg-foreground-subtle' },
  accent: { icon: 'text-accent', dot: 'bg-accent' },
};

/** Frases de motivo da queda (textos de `cache-audit-ui.md` §4.5). */
function breakSentence(reason: CacheBreakReason | null): string {
  switch (reason) {
    case 'first_request':
      return globalT('agents:cache.breakSentence.firstRequest');
    case 'system_prompt':
      return globalT('agents:cache.breakSentence.systemPrompt');
    case 'tool_definitions':
      return globalT('agents:cache.breakSentence.toolDefinitions');
    case 'history_rewrite':
      return globalT('agents:cache.breakSentence.historyRewrite');
    case 'head_trim':
      return globalT('agents:cache.breakSentence.headTrim');
    case 'compaction':
      return globalT('agents:cache.breakSentence.compaction');
    case 'model_switch':
      return globalT('agents:cache.breakSentence.modelSwitch');
    case 'protocol_fallback':
      return globalT('agents:cache.breakSentence.protocolFallback');
    case 'attachments':
      return globalT('agents:cache.breakSentence.attachments');
    case 'config_change':
      return globalT('agents:cache.breakSentence.configChange');
    case 'plugin_config_changed':
      return globalT('agents:cache.breakSentence.pluginConfigChanged');
    case 'ttl_expired':
      return globalT('agents:cache.breakSentence.ttlExpired');
    case 'provider_policy':
      return globalT('agents:cache.breakSentence.providerPolicy');
    default:
      return globalT('agents:cache.breakSentence.unknown');
  }
}

/** Projeção de UI do store (campos ausentes degradam para `—`). */
interface CacheView {
  current: CacheStats | null;
  session: CacheStats | null;
  hit: number | null;
  state: CacheState | null;
  read: number;
  write: number;
  uncached: number;
  inputTotal: number;
  samples: number;
  ceiling: number | null;
  sessionHit: number | null;
  steadyHit: number | null;
  ttlSeconds: number | null;
  savingsUsd: number | null;
  breakReason: CacheBreakReason | null;
  breakLabel: string | null;
  previousHit: number | null;
  sample: CacheSample | null;
}

function cacheView(cache: CacheConversationUi | null | undefined): CacheView {
  const current = cache?.current ?? cache?.session ?? null;
  const session = cache?.session ?? null;
  const samples = cache?.samples ?? [];
  const sample = samples.length > 0 ? samples[samples.length - 1] : null;
  const previous = samples.length >= 2 ? samples[samples.length - 2] : null;
  const breakReason = current?.breakReason ?? null;
  return {
    current,
    session,
    hit: current?.hitPercent ?? null,
    state: current?.state ?? null,
    read: current?.cacheRead ?? 0,
    write: current?.cacheWrite ?? 0,
    uncached: current?.uncached ?? 0,
    inputTotal: current?.inputTotal ?? 0,
    samples: current?.samples ?? session?.samples ?? samples.length,
    ceiling: current?.ceilingPercent ?? null,
    sessionHit: session?.sessionHitPercent ?? current?.sessionHitPercent ?? null,
    steadyHit: session?.steadyHitPercent ?? current?.steadyHitPercent ?? null,
    ttlSeconds: current?.ttlSeconds ?? session?.ttlSeconds ?? null,
    savingsUsd: current?.savingsUsd ?? session?.savingsUsd ?? null,
    breakReason,
    breakLabel: cacheBreakLabel(breakReason) ?? cache?.lastBreak?.reason ?? null,
    previousHit: previous?.hitPercent ?? null,
    sample,
  };
}

/** Backend `degraded` significa que o prefixo caiu: tom de alerta, não de aquecimento. */
function toneFor(state: CacheState | null, hit: number | null): CacheTone {
  if (state === 'degraded') return 'danger';
  if (state == null) return hit == null ? 'muted' : 'accent';
  return cacheStateTone(state);
}

/**
 * Icon color token of the cache segment, shared by the `Zap` glyph and the cost
 * `$` glyph so both read with the same tone class.
 */
export function cacheIconTone(cache: CacheConversationUi | null | undefined): string {
  const view = cacheView(cache);
  return TONE_CLASSES[toneFor(view.state, view.hit)].icon;
}

/**
 * Nome acessível do gatilho. O `%` é sempre o reportado pelo provedor; sem
 * reporte o nome é honesto (`sem dados`) em vez de inventar `0%`.
 */
export function cacheAriaLabel(cache: CacheConversationUi | null | undefined): string {
  const view = cacheView(cache);
  if (view.hit != null) {
    return globalT('agents:cache.aria.hit', { hit: formatCacheHit(view.hit) });
  }
  if (cache == null) return globalT('agents:cache.aria.waiting');
  if (view.state === 'warming' || view.state === 'cold') return globalT('agents:cache.aria.warming');
  return globalT('agents:cache.aria.noData');
}

/** Descrição `aria-describedby` do chip (textos de `cache-audit-ui.md` §4.7). */
export function cacheStateSentence(cache: CacheConversationUi | null | undefined): string {
  const view = cacheView(cache);
  if (view.state === 'unsupported') return globalT('agents:cache.sentence.unsupported');
  if (view.state === 'provider_policy') return globalT('agents:cache.sentence.providerPolicy');
  if (view.state === 'warming') return globalT('agents:cache.sentence.warming');
  if (cache == null) return globalT('agents:cache.sentence.waiting');
  if (view.hit == null) return globalT('agents:cache.sentence.noData');
  if (view.state === 'degraded') {
    return globalT('agents:cache.sentence.degraded', { hit: formatCacheHit(view.hit) });
  }
  if (view.state === 'stable') {
    return globalT('agents:cache.sentence.stable', { hit: formatCacheHit(view.hit) });
  }
  if (view.state === 'cold') {
    return globalT('agents:cache.sentence.cold', { hit: formatCacheHit(view.hit) });
  }
  return globalT('agents:cache.sentence.default', { hit: formatCacheHit(view.hit) });
}

/** Nota honesta de estado (`role="status"`); `null` quando não há o que explicar. */
function cacheStatusNote(cache: CacheConversationUi | null | undefined): string | null {
  const view = cacheView(cache);
  switch (view.state) {
    case 'unsupported':
      return globalT('agents:cache.note.unsupported');
    case 'provider_policy':
      return globalT('agents:cache.note.providerPolicy');
    case 'cold':
      return globalT('agents:cache.note.cold');
    case 'warming':
      return globalT('agents:cache.note.warming');
    case 'degraded': {
      const from = view.previousHit;
      const to = view.hit;
      const range =
        from != null && to != null && from > to
          ? globalT('agents:cache.note.degradedRange', {
              from: Math.round(from),
              to: Math.round(to),
            })
          : '';
      return globalT('agents:cache.note.degraded', {
        range,
        reason: breakSentence(view.breakReason),
      });
    }
    default:
      if (view.hit == null) {
        return cache == null ? globalT('agents:cache.note.noSamples') : globalT('agents:cache.note.unsupported');
      }
      return null;
  }
}

/**
 * Segmento `divisor + Zap + cache%` do gatilho do `ContextMeter` (Code).
 * Larguras fixas para o número não deslocar o anel de contexto.
 */
export function CacheChipSegment({
  cache,
}: {
  cache: CacheConversationUi | null | undefined;
}) {
  const view = cacheView(cache);
  const iconTone = cacheIconTone(cache);
  return (
    <>
      <span aria-hidden className="h-3 w-px shrink-0 bg-border" />
      <span
        aria-hidden
        className="flex w-11 shrink-0 items-center justify-end gap-0.5 tabular-nums"
      >
        <Zap className={cn('size-3 shrink-0', iconTone)} strokeWidth={2} />
        <span className={cn(view.hit == null && 'text-foreground-subtle')}>
          {formatCacheHit(view.hit)}
        </span>
      </span>
    </>
  );
}

export interface CacheDiagnosticsProps {
  cache: CacheConversationUi | null;
  className?: string;
}

/**
 * Corpo do painel "Cache de prompt": hit do último request, teto, barra
 * lido/gravado/novo, acumulado da sessão, estado, última quebra, TTL, economia,
 * nº de amostras e "Copiar usage bruto". Sem ícones: o popover do medidor não
 * deve ganhar SVGs (teste de a11y existente) — o estado usa ponto + texto.
 * `Settings.compactContextManager` keeps only the measured tokens of the last
 * request plus the state and the diagnostics link; every number stays reachable
 * in the full diagnostics dialog.
 */
export function CacheDiagnostics({ cache, className }: CacheDiagnosticsProps) {
  const { t } = useTranslation('agents');
  const compact = useAppStore((state) => state.settings.compactContextManager === true);
  const view = cacheView(cache);
  const toneKey = toneFor(view.state, view.hit);
  const tone = TONE_CLASSES[toneKey];
  const note = cacheStatusNote(cache);
  const hitLabel =
    view.hit != null
      ? t('cache.hitPercent', { percent: Math.round(view.hit) })
      : t('cache.noData');
  const measured =
    view.inputTotal > 0 || view.read > 0 || view.write > 0 || view.uncached > 0;
  const total = view.inputTotal > 0 ? view.inputTotal : view.read + view.write + view.uncached;
  const segments =
    total > 0
      ? [
          { key: 'read', value: view.read, className: 'bg-success' },
          { key: 'write', value: view.write, className: 'bg-accent' },
          { key: 'uncached', value: view.uncached, className: 'bg-context-system' },
        ]
          .filter((segment) => segment.value > 0)
          .map((segment) => ({ ...segment, width: (segment.value / total) * 100 }))
      : [];
  const sessionLabel =
    view.sessionHit != null
      ? t('cache.sessionHit', {
          percent: Math.round(view.sessionHit),
          count: view.samples,
        })
      : '—';
  const rawUsage = view.sample?.rawUsage;
  const hasRawUsage = rawUsage !== undefined && rawUsage !== null;

  const copyRawUsage = async () => {
    if (!hasRawUsage) return;
    const ok = await copyText(JSON.stringify(rawUsage, null, 2));
    if (ok) toast.success(t('cache.rawCopied'));
    else toast.error(t('cache.rawCopyError'));
  };

  return (
    <section className={cn(CONTEXT_SECTION_CLASS, 'flex flex-col gap-2 p-2.5', className)}>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <p className={CONTEXT_SECTION_TITLE_CLASS}>{t('cache.title')}</p>
        <ContextStatusPill tone={toneKey}>{hitLabel}</ContextStatusPill>
      </div>

      <div
        role="progressbar"
        aria-label={t('cache.progressAria')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={view.hit != null ? Math.round(view.hit) : undefined}
        aria-valuetext={
          view.hit != null
            ? t('cache.progressValue', { percent: Math.round(view.hit) })
            : t('cache.progressNoData')
        }
        title={t('cache.progressTitle')}
        className={cn(CONTEXT_BAR_CLASS, 'h-2')}
      >
        {segments.map((segment) => (
          <div
            key={segment.key}
            aria-hidden
            className={cn(
              'h-full transition-[width] duration-300 ease-out motion-reduce:transition-none',
              segment.className,
            )}
            style={{ width: `${segment.width.toFixed(1)}%` }}
          />
        ))}
      </div>

      <dl className={CONTEXT_KPI_GRID_CLASS}>
        <div className={CONTEXT_KPI_TILE_CLASS}>
          <dt className={CONTEXT_KPI_LABEL_CLASS}>{t('cache.rows.read')}</dt>
          <dd className={CONTEXT_KPI_VALUE_CLASS}>{measured ? formatTokens(view.read) : '—'}</dd>
        </div>
        <div className={CONTEXT_KPI_TILE_CLASS}>
          <dt className={CONTEXT_KPI_LABEL_CLASS}>{t('cache.rows.write')}</dt>
          <dd className={CONTEXT_KPI_VALUE_CLASS}>
            {view.write > 0 ? formatTokens(view.write) : '—'}
          </dd>
        </div>
        <div className={CONTEXT_KPI_TILE_CLASS}>
          <dt className={CONTEXT_KPI_LABEL_CLASS}>{t('cache.rows.uncached')}</dt>
          <dd className={CONTEXT_KPI_VALUE_CLASS}>
            {measured ? formatTokens(view.uncached) : '—'}
          </dd>
        </div>
      </dl>

      {compact ? null : (
        <div className={CONTEXT_SECONDARY_LIST_CLASS}>
          <ContextRow label={t('cache.rows.session')} value={sessionLabel} />
          <ContextRow
            label={t('cache.rows.steady')}
            value={view.steadyHit != null ? formatCacheHit(view.steadyHit) : '—'}
          />
          <ContextRow
            label={t('cache.rows.ceiling')}
            value={view.ceiling != null ? formatCacheHit(view.ceiling) : '—'}
            title={t('cache.rows.ceilingTitle')}
          />
        </div>
      )}

      <div className={CONTEXT_STATUS_ROW_CLASS}>
        <span className="min-w-0 truncate text-foreground-muted">{t('cache.rows.state')}</span>
        <span className="flex shrink-0 items-center gap-1.5 font-medium text-foreground">
          <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', tone.dot)} />
          {cacheStateLabel(view.state)}
        </span>
      </div>

      {compact ? null : (
        <>
          <ContextRow
            label={t('cache.rows.lastSample')}
            value={
              view.sample
                ? t('cache.sampleValue', {
                    step: view.sample.step,
                    time: relativeTime(view.sample.at),
                  })
                : '—'
            }
          />
          {view.breakLabel ? (
            <ContextRow label={t('cache.rows.lastBreak')} value={view.breakLabel} />
          ) : null}
          <ContextRow label={t('cache.rows.ttl')} value={formatCacheTtl(view.ttlSeconds)} />
          {view.savingsUsd != null ? (
            <ContextRow label={t('cache.rows.savings')} value={formatCost(view.savingsUsd)} />
          ) : null}
        </>
      )}

      {compact || !note ? null : (
        <p role="status" className={cn(CONTEXT_NOTE_CLASS, 'text-foreground-muted')}>
          {note}
        </p>
      )}

      {compact ? null : <p className={CONTEXT_NOTE_CLASS}>{t('cache.formula')}</p>}

      <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2">
        {compact ? null : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={cn(CONTEXT_NOTE_CLASS, 'tabular-nums')}>
              {t('cache.samples', { count: view.samples })}
            </span>
            {hasRawUsage ? (
              <button
                type="button"
                onClick={() => void copyRawUsage()}
                className={CONTEXT_GHOST_BUTTON_CLASS}
              >
                {t('cache.copyRaw')}
              </button>
            ) : null}
          </div>
        )}
        <PopoverClose asChild>
          <button
            type="button"
            onClick={() => window.setTimeout(requestCacheDiagnostics, 0)}
            className={CONTEXT_CTA_CLASS}
          >
            {t('cache.fullDiagnostics')}
          </button>
        </PopoverClose>
      </div>
    </section>
  );
}

export interface CacheHitChipProps {
  cache: CacheConversationUi | null;
  className?: string;
}

/**
 * Chip cache-first do composer do Chat: `Zap + cache NN%` (ou `—`) que abre o
 * painel de diagnóstico. Quando o provedor reporta cache, o número é o do
 * último request de wire; antes da primeira amostra o chip mostra `—` e a nota
 * explica que o dado só existe depois do primeiro passo.
 */
export function CacheHitChip({ cache, className }: CacheHitChipProps) {
  const { t } = useTranslation('agents');
  const descriptionId = useId();
  const view = cacheView(cache);
  const tone = TONE_CLASSES[toneFor(view.state, view.hit)];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={cacheAriaLabel(cache)}
          aria-describedby={descriptionId}
          className={cn(CONTEXT_CACHE_TRIGGER_CLASS, className)}
        >
          <Zap aria-hidden className={cn('size-3 shrink-0', tone.icon)} strokeWidth={2} />
          <span aria-hidden className="text-foreground-subtle">
            {t('cache.chipLabel')}
          </span>
          <span className={cn('tabular-nums', view.hit == null && 'text-foreground-subtle')}>
            {formatCacheHit(view.hit)}
          </span>
          <span id={descriptionId} className="sr-only">
            {cacheStateSentence(cache)}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        aria-label={t('cache.popoverAria')}
        className={CONTEXT_POPOVER_CLASS}
      >
        <div className="p-3.5">
          <CacheDiagnostics cache={cache} />
        </div>
      </PopoverContent>
    </Popover>
  );
}
