/** Per-layout plugin design controls (presets, variants, conflicts, toggles). */
import { useTranslation } from 'react-i18next';

import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui';
import { pluginComponentSpec } from '@/lib/plugins/contract';
import { usePluginUi } from '@/lib/plugins/ui/registry';
import { usePluginUiPrefs, variantKey } from '@/lib/plugins/ui/prefs';
import { useUiStore } from '@/lib/store/uiStore';
import type { LayoutId } from '@/lib/plugins/ui/types';

const LAYOUTS: LayoutId[] = ['chat', 'code', 'agent'];

const LAYOUT_LABEL_KEYS: Record<LayoutId, string> = {
  chat: 'design.layout.chat',
  code: 'design.layout.code',
  agent: 'design.layout.agents',
};

export function DesignTab() {
  const { t } = useTranslation('settings');
  const layout = useUiStore((state) => state.layoutMode);
  const ui = usePluginUi();
  const prefs = usePluginUiPrefs();

  const presetOptions = [
    { key: 'host', label: t('design.hostDefault') },
    ...ui.presets
      .filter((entry) => entry.layouts.includes(layout))
      .map((entry) => ({ key: entry.key, label: entry.title })),
  ];
  const componentIds = Array.from(
    new Set(
      ui.replacements
        .filter((entry) => entry.layouts.includes(layout))
        .map((entry) => entry.component),
    ),
  );
  const modifications: Array<{
    key: string;
    label: string;
    kind: 'slot' | 'component' | 'dock' | 'nav';
  }> = [
    ...ui.slots.map((entry) => ({
      key: entry.key,
      label: t('design.modification.slot', { name: entry.slot }),
      kind: 'slot' as const,
    })),
    ...ui.replacements.map((entry) => ({
      key: entry.key,
      label: t('design.modification.component', { name: entry.component }),
      kind: 'component' as const,
    })),
    ...ui.panelTabs.map((entry) => ({
      key: entry.key,
      label: t('design.modification.dock', { name: entry.title }),
      kind: 'dock' as const,
    })),
    ...ui.nav.map((entry) => ({
      key: entry.key,
      label: t('design.modification.nav', { name: entry.title }),
      kind: 'nav' as const,
    })),
  ];

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <h2 className="text-[14px] font-semibold text-foreground">{t('design.title')}</h2>
        <p className="text-[12px] leading-relaxed text-foreground-muted">{t('design.description')}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {LAYOUTS.map((entry) => (
            <Button
              key={entry}
              size="sm"
              variant={layout === entry ? 'primary' : 'secondary'}
              onClick={() => useUiStore.getState().setLayoutMode(entry)}
            >
              {t(LAYOUT_LABEL_KEYS[entry])}
            </Button>
          ))}
          <Button
            size="sm"
            variant={prefs.enabled ? 'secondary' : 'primary'}
            onClick={() => prefs.setEnabled(!prefs.enabled)}
          >
            {prefs.enabled ? t('design.disable') : t('design.enable')}
          </Button>
        </div>
        {!prefs.enabled ? (
          <p className="rounded-xl bg-warning-soft/30 px-3 py-2 text-[11.5px] leading-relaxed text-warning">
            {t('design.paused')}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-[13px] font-medium text-foreground">{t('design.presets')}</h3>
        <div className="flex flex-wrap gap-1.5">
          {presetOptions.map((option) => (
            <Button
              key={option.key}
              size="sm"
              variant={(prefs.presets[layout] ?? 'host') === option.key ? 'primary' : 'secondary'}
              onClick={() => prefs.setPreset(layout, option.key === 'host' ? null : option.key)}
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-[13px] font-medium text-foreground">{t('design.variants')}</h3>
        {componentIds.length === 0 ? (
          <p className="text-[12px] text-foreground-subtle">{t('design.empty')}</p>
        ) : (
          componentIds.map((component) => {
            const spec = pluginComponentSpec(component);
            const selected = prefs.variants[variantKey(component, layout)] ?? '';
            return (
              <label key={component} className="flex items-center justify-between gap-3 text-[12px]">
                <span className="text-foreground-muted">{spec?.title ?? component}</span>
                <Select
                  value={selected}
                  onValueChange={(value) => prefs.setVariant(component, layout, value || null)}
                >
                  <SelectTrigger size="sm" className="w-auto">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">{t('design.default')}</SelectItem>
                    {spec?.variants.map((variant) => (
                      <SelectItem key={variant} value={`builtin:${variant}`}>
                        {variant}
                      </SelectItem>
                    ))}
                    {ui.variants
                      .filter(
                        (entry) =>
                          entry.component === component && entry.layouts.includes(layout),
                      )
                      .map((entry) => (
                        <SelectItem key={entry.key} value={`${entry.pluginId}:${entry.variantId}`}>
                          {entry.title}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </label>
            );
          })
        )}
      </div>

      {componentIds.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-[13px] font-medium text-foreground">{t('design.conflicts')}</h3>
          {componentIds.map((component) => {
            const claimants = ui.replacements.filter(
              (entry) => entry.component === component && entry.layouts.includes(layout),
            );
            if (claimants.length < 2) return null;
            return (
              <label key={component} className="flex items-center justify-between gap-3 text-[12px]">
                <span className="text-foreground-muted">{component}</span>
                <Select
                  value={prefs.winners[component] ?? ''}
                  onValueChange={(value) => prefs.setWinner(component, value || null)}
                >
                  <SelectTrigger size="sm" className="w-auto">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">{t('design.default')}</SelectItem>
                    {claimants.map((entry) => (
                      <SelectItem key={entry.key} value={entry.key}>
                        {entry.plugin.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            );
          })}
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-[13px] font-medium text-foreground">{t('design.modifications')}</h3>
          {!prefs.enabled ? (
            <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning">
              {t('design.pausedBadge')}
            </span>
          ) : null}
        </div>
        {modifications.length === 0 ? (
          <p className="text-[12px] text-foreground-subtle">{t('design.empty')}</p>
        ) : (
          modifications.map((entry) => {
            const disabled =
              entry.kind === 'nav'
                ? prefs.navHidden[layout].includes(entry.key)
                : prefs.disabled.includes(entry.key);
            return (
              <label key={entry.key} className="flex items-center gap-2 text-[12px]">
                <input
                  type="checkbox"
                  checked={!disabled}
                  onChange={(event) => {
                    const nextDisabled = !event.target.checked;
                    if (entry.kind === 'nav') {
                      const hidden = new Set(prefs.navHidden[layout]);
                      if (nextDisabled) hidden.add(entry.key);
                      else hidden.delete(entry.key);
                      prefs.setNavHidden(layout, [...hidden]);
                      return;
                    }
                    prefs.setDisabled(entry.key, nextDisabled);
                    if (
                      entry.kind === 'dock' &&
                      nextDisabled &&
                      useUiStore.getState().pluginDockTab[layout] === entry.key
                    ) {
                      useUiStore.getState().closePluginDockTab(layout);
                    }
                  }}
                />
                <span className="text-foreground-muted">{entry.label}</span>
              </label>
            );
          })
        )}
        <div className="flex gap-1.5 pt-1">
          <Button size="sm" variant="secondary" onClick={() => prefs.resetLayout(layout)}>
            {t('design.resetLayout')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => prefs.resetAll()}>
            {t('design.resetAll')}
          </Button>
        </div>
      </div>
    </section>
  );
}
