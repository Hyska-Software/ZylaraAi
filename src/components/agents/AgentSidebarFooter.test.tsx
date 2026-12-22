// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

import { AgentSidebarFooter } from './sidebar/AgentSidebarFooter';
import { setPluginSnapshot } from '@/lib/plugins/registry';
import { usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { useUiStore } from '@/lib/store/uiStore';
import type { PluginRecord } from '@/lib/plugins/types';

const TAB_KEY = 'com.acme.notes:sidebar:notes';

function record(): PluginRecord {
  return {
    id: 'com.acme.notes',
    name: 'Acme Notes',
    version: '1.0.0',
    apiVersion: 2,
    description: '',
    author: '',
    homepage: null,
    icon: null,
    publisherId: 'acme',
    publisherName: 'Acme',
    keyId: null,
    keyFingerprint: null,
    enabled: true,
    active: true,
    trusted: false,
    source: 'user',
    signatureStatus: 'unsigned',
    autoUpdate: false,
    previousVersion: null,
    disabledReason: null,
    sizeBytes: 0,
    hasBackend: false,
    mainScript: null,
    permissions: [
      {
        id: 'ui.sidebar',
        granted: true,
        risk: 'low',
        scoped: false,
        description: '',
        trustedOnly: false,
      },
    ],
    tools: [],
    prompt: '',
    promptChars: 0,
    skillRoots: [],
    locales: [],
    manifest: {
      schemaVersion: 2,
      id: 'com.acme.notes',
      name: 'Acme Notes',
      version: '1.0.0',
      description: '',
      author: '',
      apiVersion: 2,
      engines: {},
      publisher: { id: 'acme', name: 'Acme' },
      permissions: ['ui.sidebar'],
      contributes: {
        ui: {
          slots: [],
          views: [],
          nav: [],
          sidebarTabs: [
            {
              id: 'notes',
              title: 'Notes',
              icon: 'Library',
              sidebars: ['agent'],
              entry: 'ui/tab.html',
              order: 10,
            },
          ],
          panels: [],
          commands: [],
          settingsTabs: [],
          themes: [],
          variants: [],
          presets: [],
          css: [],
          genui: { components: [] },
        },
        promptSections: [],
        skills: [],
        locales: [],
        providers: [],
        artifactViewers: [],
      },
      runtime: { ui: 'sandbox' },
      trusted: false,
    },
  } as unknown as PluginRecord;
}

beforeEach(() => {
  cleanup();
  usePluginUiPrefs.setState({ enabled: true, disabled: [] });
  useUiStore.setState({
    layoutMode: 'agent',
    pluginSidebarTab: { chat: null, code: null, agent: TAB_KEY },
    pluginSidebarTabOrder: { chat: [], code: [], agent: [] },
  });
  setPluginSnapshot({
    plugins: [record()],
    safeMode: false,
    pluginsEnabled: true,
    allowTrusted: false,
    devMode: false,
    configFingerprint: 'test',
  });
});

describe('AgentSidebarFooter — plugin sidebar tabs', () => {
  it('uses the inset Clesson strip and ui-info-card host for Agents plugin tabs', async () => {
    const { container } = render(
      <AgentSidebarFooter
        entries={[]}
        pluginPages={null}
        activeAgentId={null}
        activeChannelId={null}
        agentView="team"
        compactRailEnabled={false}
        onSelectEntry={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );

    const tab = screen.getByRole('tab', { name: 'Notes' });
    const track = tab.closest('[role="tablist"]');
    expect(track?.className).toContain('bg-surface-hover/55');
    expect(track?.className).toContain('rounded-2xl');

    await waitFor(() => expect(container.querySelector('iframe')).toBeTruthy());
    const host = container.querySelector('.ui-info-card');
    expect(host).not.toBeNull();
    expect(host?.className).toContain('rounded-2xl');
  });
});
