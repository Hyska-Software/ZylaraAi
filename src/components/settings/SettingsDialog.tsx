import { Fragment, useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useUiStore } from '@/lib/store';
import {
  isSettingsTabId,
  SETTINGS_TABS,
  SETTINGS_TAB_GROUPS,
} from '@/lib/settingsTabs';
import { pluginIcon } from '@/lib/plugins/icons';
import { pluginLabel, usePluginRegistry } from '@/lib/plugins/registry';
import { usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { PluginSettingsTabPanel } from '@/components/plugins/PluginHosts';
import { Slot } from '@/components/plugins/ui/Slot';
import { ComponentSlot } from '@/components/plugins/ui/Slot';
import type { PluginComponent } from '@/lib/plugins/ui/types';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  ScrollArea,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { AboutTab } from './AboutTab';
import { AppsTab } from './AppsTab';
import { AgentsTab } from './AgentsTab';
import { DataTab } from './DataTab';
import { EditorTab } from './EditorTab';
import { ExperimentalTab } from './ExperimentalTab';
import { GeneralTab } from './GeneralTab';
import { InstructionsTab } from './InstructionsTab';
import { McpTab } from './McpTab';
import { ModelTab } from './ModelTab';
import { PluginsTab } from './PluginsTab';
import { ProvidersTab } from './ProvidersTab';
import { SETTINGS_TAB_ICONS } from './tabIcons';
import { TerminalTab } from './TerminalTab';
import { ThemesTab } from './ThemesTab';
import { DesignTab } from './DesignTab';
import { ToolsTab } from './ToolsTab';
import { ZylaraAiTab } from '@/components/zylara/ZylaraAiTab';
import { UpdatesTab } from './UpdatesTab';
import { VoiceTab } from './VoiceTab';

/**
 * Settings dialog (DESIGN §9): up to 1120×780, clamped to the window,
 * with vertical tabs on the left and a scrollable content column on the
 * right. Every change is saved automatically.
 *
 * The active tab lives in `useUiStore` so the command palette can open the
 * dialog straight on "Configurações › Ferramentas" (docs/COMMAND_PALETTE.md).
 */
type SettingsTabs = ReturnType<typeof usePluginRegistry>['settingsTabs'];

/** Host settings rail. A trusted plugin can replace it and still receive the
 * host tab list through `pluginTabs`. */
function SettingsRail({ pluginTabs }: { pluginTabs: SettingsTabs }) {
  const { t } = useTranslation('settings');
  return (
    <TabsList variant="sidebar" className="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
      <Slot name="settings.rail.before" />
      {SETTINGS_TAB_GROUPS.map((group) => (
        <Fragment key={group.id}>
          <div
            role="presentation"
            className="px-2.5 pb-1 pt-3 text-[11px] font-semibold tracking-[0.01em] text-foreground-subtle"
          >
            {t(group.labelKey)}
          </div>
          {group.tabs.map(({ id, labelKey }) => {
            const Icon = SETTINGS_TAB_ICONS[id];
            return (
              <TabsTrigger key={id} value={id} variant="sidebar">
                <Icon aria-hidden className="ui-sidebar-nav-icon size-4" strokeWidth={1.75} />
                {t(labelKey)}
              </TabsTrigger>
            );
          })}
          {group.id === 'extensions'
            ? pluginTabs.map((entry) => {
                const Icon = pluginIcon(entry.tab.icon);
                return (
                  <TabsTrigger
                    key={`plugin:${entry.key}`}
                    value={`plugin:${entry.key}`}
                    variant="sidebar"
                  >
                    <Icon aria-hidden className="ui-sidebar-nav-icon size-4" strokeWidth={1.75} />
                    {pluginLabel(entry.plugin, entry.tab.titleKey, entry.tab.title)}
                  </TabsTrigger>
                );
              })
            : null}
        </Fragment>
      ))}
      <Slot name="settings.rail.after" />
    </TabsList>
  );
}

/** Host settings page body. A trusted plugin can replace it and still receive
 * the host tab contents as `children`. */
function SettingsPageFallback({
  children,
}: {
  tab?: string;
  children?: ReactNode;
}) {
  return <div className="px-8 py-6">{children}</div>;
}

export function SettingsDialog() {
  const { t } = useTranslation('settings');
  const { t: common } = useTranslation('common');
  const open = useUiStore((state) => state.settingsOpen);
  const setOpen = useUiStore((state) => state.setSettingsOpen);
  const tab = useUiStore((state) => state.settingsTab);
  const setTab = useUiStore((state) => state.setSettingsTab);
  const registry = usePluginRegistry();
  const pluginUiEnabled = usePluginUiPrefs((state) => state.enabled);
  const pluginTabs = pluginUiEnabled ? registry.settingsTabs : [];
  const active = SETTINGS_TABS.find((entry) => entry.id === tab);
  const activePluginTab = pluginTabs.find(
    (entry) => `plugin:${entry.key}` === tab,
  );
  const headerLabel = active
    ? t(active.labelKey)
    : activePluginTab
      ? pluginLabel(activePluginTab.plugin, activePluginTab.tab.titleKey, activePluginTab.tab.title)
      : t('tabs.general');

  useEffect(() => {
    if (!open || active || activePluginTab) return;
    setTab('general');
  }, [open, active, activePluginTab, setTab]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        showClose={false}
        className="h-[min(780px,calc(100dvh-2rem))] w-[min(1120px,calc(100vw-2rem))] max-w-none gap-0 p-0"
        aria-describedby={undefined}
      >
        <Tabs
          value={tab}
          onValueChange={(value) => {
            if (isSettingsTabId(value)) setTab(value);
          }}
          orientation="vertical"
          className="flex min-h-0 flex-1"
        >
          <div className="ui-sidebar flex w-56 shrink-0 flex-col bg-surface">
            <div className="px-4 pb-3 pt-5">
              <DialogTitle className="text-[15px]">{t('dialog.title')}</DialogTitle>
              <DialogDescription className="mt-0.5 text-[11px]">
                {t('dialog.description')}
              </DialogDescription>
            </div>
            <ComponentSlot
              name="settings.rail"
              fallback={SettingsRail as unknown as PluginComponent}
              props={{ pluginTabs: pluginTabs as SettingsTabs }}
            />
            <div className="ui-sidebar-footer shrink-0 p-2">
              <Button variant="ghost" size="sm" className="w-full justify-center" onClick={() => setOpen(false)}>
                {common('actions.close')}
              </Button>
            </div>
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-8 py-4">
              <span className="text-[13px] font-semibold tracking-tight text-foreground">
                {headerLabel}
              </span>
              <span className="text-[11px] text-foreground-subtle">{t('dialog.autoSave')}</span>
              <Slot name="settings.page.header" />
            </div>
            <div className="min-h-0 flex-1">
              <ScrollArea className="h-full" type="auto">
                <ComponentSlot
                  name="settings.page"
                  fallback={SettingsPageFallback}
                  props={{
                    tab,
                    children: (
                      <>
                  <TabsContent value="general">
                    <GeneralTab />
                  </TabsContent>
                  <TabsContent value="themes">
                    <ThemesTab />
                  </TabsContent>
                  <TabsContent value="terminal">
                    <TerminalTab />
                  </TabsContent>
                  <TabsContent value="editor">
                    <EditorTab />
                  </TabsContent>
                  <TabsContent value="providers">
                    <ProvidersTab />
                  </TabsContent>
                  <TabsContent value="zylara-ai">
                    <ZylaraAiTab />
                  </TabsContent>
                  <TabsContent value="apps">
                    <AppsTab />
                  </TabsContent>
                  <TabsContent value="model">
                    <ModelTab />
                  </TabsContent>
                  <TabsContent value="voice">
                    <VoiceTab />
                  </TabsContent>
                  <TabsContent value="instructions">
                    <InstructionsTab />
                  </TabsContent>
                  <TabsContent value="tools">
                    <ToolsTab />
                  </TabsContent>
                  <TabsContent value="mcp">
                    <McpTab />
                  </TabsContent>
                  <TabsContent value="agents">
                    <AgentsTab />
                  </TabsContent>
                  <TabsContent value="plugins">
                    <PluginsTab />
                  </TabsContent>
                  <TabsContent value="design">
                    <DesignTab />
                  </TabsContent>
                  <TabsContent value="data">
                    <DataTab />
                  </TabsContent>
                  <TabsContent value="updates">
                    <UpdatesTab />
                  </TabsContent>
                  <TabsContent value="experimental">
                    <ExperimentalTab />
                  </TabsContent>
                  <TabsContent value="about">
                    <AboutTab />
                  </TabsContent>
                  {pluginTabs.map((entry) => (
                    <TabsContent key={`plugin:${entry.key}`} value={`plugin:${entry.key}`}>
                      <PluginSettingsTabPanel tabKey={entry.key} />
                    </TabsContent>
                  ))}
                      </>
                    ),
                  }}
                />
              </ScrollArea>
            </div>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

export default SettingsDialog;
