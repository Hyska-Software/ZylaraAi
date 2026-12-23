/**
 * A plugin-owned content tab inside a layout sidebar.
 *
 * The tab strip lives in the host sidebar (chat, code or agent); the body is
 * either a trusted React component or a sandboxed `entry` iframe. The host keeps
 * its own navigation; plugin tabs are an additive region.
 */
import { useMemo, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';

import {
  IconButton,
  SortableList,
  sortableDropClassHorizontal,
  type SortableListApi,
} from '@/components/ui';
import { useChatStore } from '@/lib/store/chatStore';
import { useUiStore, type LayoutMode } from '@/lib/store/uiStore';
import { pluginLabel } from '@/lib/plugins/registry';
import { pluginIcon as iconForPlugin } from '@/lib/plugins/icons';
import { sortStableByOrder } from '@/lib/utils';
import { runPluginHostAction } from '@/lib/plugins/ui/hostActions';
import { PluginFrame } from '@/lib/plugins/frame';
import { usePluginUi } from '@/lib/plugins/ui/registry';
import { usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { PluginBoundary } from './PluginBoundary';

export interface PluginSidebarTabHostProps {
  layout: LayoutMode;
  className?: string;
  /** `inset` matches the Clesson sidebars (Chat/Code/Agents); default keeps a plain frame for standalone hosts. */
  appearance?: 'default' | 'inset';
}

/** Body of the active plugin sidebar tab (nothing when none is open). */
export function PluginSidebarTabHost({
  layout,
  className,
  appearance = 'default',
}: PluginSidebarTabHostProps) {
  const { t } = useTranslation('plugins');
  const ui = usePluginUi();
  const prefs = usePluginUiPrefs();
  const conversationId = useChatStore((state) => state.activeId);
  const activeKey = useUiStore((state) => state.pluginSidebarTab[layout] ?? null);
  const tab = (ui.sidebarTabs ?? []).find(
    (entry) => entry.key === activeKey && entry.sidebars.includes(layout),
  );
  const stale = Boolean(activeKey && (!tab || prefs.disabled.includes(activeKey)));

  useEffect(() => {
    if (!activeKey || !stale) return;
    // The selected tab can disappear (plugin disabled/uninstalled, permission
    // revoked) or be disabled by the user; clear only then. The global UI switch
    // merely hides the tab so its selection survives turning UI back on.
    useUiStore.getState().setPluginSidebarTab(layout, null);
  }, [activeKey, layout, stale]);

  if (!tab || stale || !prefs.enabled) return null;
  const title = pluginLabel(tab.plugin, tab.titleKey, tab.title);
  const TabComponent = tab.component;
  const context = {
    layout,
    pluginId: tab.pluginId,
    panelId: tab.id,
    conversationId,
  };
  const containerClass =
    className ??
    (appearance === 'inset'
      ? 'ui-info-card flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-surface-raised'
      : 'flex min-h-0 flex-1 flex-col bg-surface-raised');
  return (
    <div className={containerClass}>
      <div className="flex min-h-9 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3 py-1.5">
        <p className="truncate text-[12px] font-semibold tracking-tight text-foreground">{title}</p>
        <IconButton
          label={t('host.close')}
          size="sm"
          className="size-6 rounded-md"
          onClick={() => useUiStore.getState().setPluginSidebarTab(layout, null)}
        >
          <X aria-hidden="true" className="size-3.5" />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1">
        {TabComponent ? (
          <PluginBoundary plugin={tab.plugin}>
            <TabComponent
              key={`${tab.plugin.id}:${tab.plugin.version}:${tab.plugin.updatedAt}`}
              plugin={tab.plugin}
              layout={layout}
              conversationId={conversationId}
              tab={tab.id}
            />
          </PluginBoundary>
        ) : tab.entry ? (
          <PluginFrame
            key={`${tab.pluginId}:${tab.entry}:${layout}:${tab.plugin.version}:${tab.plugin.updatedAt}`}
            plugin={tab.plugin}
            entry={tab.entry}
            kind="panel"
            title={title}
            context={context}
            className="h-full min-h-0"
            maxHeight={100_000}
            minHeight={200}
            onHostAction={(action, params) => runPluginHostAction(tab.plugin, action, params)}
          />
        ) : null}
      </div>
    </div>
  );
}

/** Strip of plugin tab buttons for a sidebar. */
export function PluginSidebarTabStrip({
  layout,
  appearance = 'default',
}: {
  layout: LayoutMode;
  appearance?: 'default' | 'inset';
}) {
  const inset = appearance === 'inset';
  const { t } = useTranslation('plugins');
  const ui = usePluginUi();
  const prefs = usePluginUiPrefs();
  const activeKey = useUiStore((state) => state.pluginSidebarTab[layout] ?? null);
  const tabOrder = useUiStore((state) => state.pluginSidebarTabOrder[layout]);
  const setTabOrder = useUiStore((state) => state.setPluginSidebarTabOrder);
  const tabs = useMemo(
    () =>
      (ui.sidebarTabs ?? []).filter(
        (entry) => entry.sidebars.includes(layout) && !prefs.disabled.includes(entry.key),
      ),
    [ui.sidebarTabs, prefs.disabled, layout],
  );
  const orderedTabs = useMemo(
    () =>
      sortStableByOrder(
        tabs.map((entry) => entry.key),
        tabOrder,
      ).flatMap((key) => {
        const entry = tabs.find((candidate) => candidate.key === key);
        return entry ? [entry] : [];
      }),
    [tabs, tabOrder],
  );
  if (!prefs.enabled || orderedTabs.length === 0) return null;
  return (
    <SortableList
      ids={orderedTabs.map((entry) => entry.key)}
      label={t('host.sidebarTabs')}
      itemLabel={(key) => {
        const entry = orderedTabs.find((candidate) => candidate.key === key);
        return entry ? pluginLabel(entry.plugin, entry.titleKey, entry.title) : key;
      }}
      orientation="horizontal"
      disabled={orderedTabs.length < 2}
      onReorder={(ids) => setTabOrder(layout, ids)}
    >
      {(sortable: SortableListApi) => (
        <div
          ref={sortable.containerRef}
          role="tablist"
          aria-label={t('host.sidebarTabs')}
          className={
            inset
              ? 'scrollbar-none flex items-center gap-0.5 overflow-x-auto rounded-2xl bg-surface-hover/55 p-1'
              : 'scrollbar-none flex items-center gap-1 overflow-x-auto px-2 pb-1'
          }
        >
          {orderedTabs.map((tab) => {
            const active = tab.key === activeKey;
            const Icon = iconForPlugin(tab.icon);
            const title = pluginLabel(tab.plugin, tab.titleKey, tab.title);
            const itemProps = sortable.itemProps(tab.key);
            return (
              <div
                key={tab.key}
                role="presentation"
                {...sortable.dropProps(tab.key)}
                className={sortableDropClassHorizontal}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  title={title}
                  aria-label={title}
                  {...itemProps}
                  onClick={() =>
                    useUiStore.getState().setPluginSidebarTab(layout, active ? null : tab.key)
                  }
                  className={
                    inset
                      ? active
                        ? 'inline-flex items-center gap-1.5 rounded-xl bg-accent-soft px-2 py-1 text-[11.5px] font-medium text-accent ring-1 ring-inset ring-accent/20'
                        : 'inline-flex items-center gap-1.5 rounded-xl px-2 py-1 text-[11.5px] font-medium text-foreground-muted transition-colors duration-150 hover:bg-surface-hover hover:text-foreground'
                      : active
                        ? 'inline-flex items-center gap-1.5 rounded-lg bg-accent-soft px-2 py-1 text-[12px] font-medium text-foreground'
                        : 'inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] text-foreground-muted transition-colors hover:bg-surface-hover hover:text-foreground'
                  }
                >
                  <Icon aria-hidden className="size-3.5" strokeWidth={1.75} />
                  <span className="max-w-[9rem] truncate">{title}</span>
                  {tab.badge ? (
                    <span className="rounded-full bg-surface-active px-1.5 text-[10px] text-foreground-muted">
                      {tab.badge}
                    </span>
                  ) : null}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </SortableList>
  );
}
