// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { PluginDockTabHost } from '@/components/plugins/ui/PluginDockTabHost';
import { EMPTY_PREFS, usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { setPluginUiState } from '@/lib/plugins/ui/registry';
import { useUiStore } from '@/lib/store/uiStore';

function emptyUi() {
  return {
    slots: [],
    replacements: [],
    wraps: [],
    pages: [],
    panelTabs: [],
    nav: [],
    settingsTabs: [],
    artifactViewers: [],
    variants: [],
    presets: [],
    css: [],
    genui: [],
  };
}

beforeEach(() => {
  cleanup();
  usePluginUiPrefs.setState({ ...EMPTY_PREFS });
  setPluginUiState(emptyUi());
  useUiStore.setState({
    layoutMode: 'chat',
    pluginDockTab: { chat: null, code: null, agent: null },
    pluginDockClosed: { chat: false, code: false, agent: false },
  });
});

describe('PluginDockTabHost auto-heal', () => {
  it('clears a stale dock key when its contribution disappeared', () => {
    useUiStore.setState({
      pluginDockTab: { chat: 'com.acme.gone:panel:gone', code: null, agent: null },
    });
    const { container } = render(
      <PluginDockTabHost layout="chat" tabKey="com.acme.gone:panel:gone" />,
    );
    expect(container.childElementCount).toBe(0);
    expect(useUiStore.getState().pluginDockTab.chat).toBeNull();
  });

  it('does not clear a different active dock tab', () => {
    useUiStore.setState({
      pluginDockTab: { chat: 'com.acme.other:panel:other', code: null, agent: null },
    });
    render(<PluginDockTabHost layout="chat" tabKey="com.acme.gone:panel:gone" />);
    expect(useUiStore.getState().pluginDockTab.chat).toBe(
      'com.acme.other:panel:other',
    );
  });

  it('auto-heals when a mounted tab becomes unavailable', () => {
    const key = 'com.acme.gone:panel:gone';
    setPluginUiState({
      ...emptyUi(),
      panelTabs: [
        {
          key,
          plugin: {
            id: 'com.acme.gone',
            name: 'Gone',
            version: '1.0.0',
            updatedAt: 1,
          } as never,
          pluginId: 'com.acme.gone',
          source: 'manifest',
          order: 100,
          priority: 100,
          layouts: ['chat'],
          tabId: 'gone',
          title: 'Gone',
          titleKey: null,
          icon: null,
          entry: null,
          component: () => null,
          takeover: false,
        },
      ],
    });
    useUiStore.setState({
      pluginDockTab: { chat: key, code: null, agent: null },
    });
    render(<PluginDockTabHost layout="chat" tabKey={key} />);
    expect(useUiStore.getState().pluginDockTab.chat).toBe(key);

    act(() => setPluginUiState(emptyUi()));
    expect(useUiStore.getState().pluginDockTab.chat).toBeNull();
  });

  it('preserves the selected dock key when the global plugin UI switch is turned off', () => {
    const key = 'com.acme.kept:panel:kept';
    setPluginUiState({
      ...emptyUi(),
      panelTabs: [
        {
          key,
          plugin: {
            id: 'com.acme.kept',
            name: 'Kept',
            version: '1.0.0',
            updatedAt: 1,
          } as never,
          pluginId: 'com.acme.kept',
          source: 'manifest',
          order: 100,
          priority: 100,
          layouts: ['chat'],
          tabId: 'kept',
          title: 'Kept',
          titleKey: null,
          icon: null,
          entry: null,
          component: () => null,
          takeover: false,
        },
      ],
    });
    useUiStore.setState({
      pluginDockTab: { chat: key, code: null, agent: null },
    });
    render(<PluginDockTabHost layout="chat" tabKey={key} />);

    act(() => usePluginUiPrefs.setState({ enabled: false }));
    expect(useUiStore.getState().pluginDockTab.chat).toBe(key);
    act(() => usePluginUiPrefs.setState({ enabled: true }));
    expect(useUiStore.getState().pluginDockTab.chat).toBe(key);
  });
});
