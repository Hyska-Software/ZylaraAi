// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  emitTrustedEvent: vi.fn((_pluginId: string, _event: string, _detail: unknown) => true),
  emitPluginFrameEvent: vi.fn(),
}));

vi.mock('@/lib/plugins/trusted', () => ({
  emitTrustedEvent: mocks.emitTrustedEvent,
}));
vi.mock('@/lib/plugins/frame', () => ({
  emitPluginFrameEvent: mocks.emitPluginFrameEvent,
}));
vi.mock('@/lib/api', () => ({ api: {} }));

import {
  emitPluginModeChanged,
  startPluginEventBridge,
} from '@/lib/plugins/ui/events';
import { setPluginSnapshot } from '@/lib/plugins/registry';
import { useChatStore } from '@/lib/store/chatStore';
import { useUiStore } from '@/lib/store/uiStore';
import type { PluginRecord } from '@/lib/plugins/types';
import type { Conversation } from '@/lib/types';

const PLUGIN_ID = 'com.acme.events';

function plugin(): PluginRecord {
  return {
    id: PLUGIN_ID,
    name: 'Events',
    version: '1.0.0',
    apiVersion: 2,
    description: '',
    author: 'Acme',
    root: 'C:/plugins/events',
    enabled: true,
    active: true,
    trusted: false,
    source: 'file',
    signatureStatus: 'verified',
    publisherId: 'acme',
    publisherName: 'Acme',
    installedAt: 1,
    updatedAt: 1,
    autoUpdate: false,
    sizeBytes: 1,
    permissions: [
      {
        id: 'events:chat',
        granted: true,
        risk: 'medium',
        scoped: true,
        description: '',
        trustedOnly: false,
      },
    ],
    tools: [],
    promptChars: 0,
    prompt: '',
    skillRoots: [],
    locales: [],
    hasBackend: false,
    mainScript: null,
    manifest: {
      schemaVersion: 2,
      id: PLUGIN_ID,
      name: 'Events',
      version: '1.0.0',
      description: '',
      author: 'Acme',
      apiVersion: 2,
      engines: {},
      publisher: { id: 'acme', name: 'Acme' },
      permissions: ['events:chat'],
      contributes: {
        ui: {
          slots: [],
          views: [],
          nav: [],
          sidebarTabs: [],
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

function conversation(id: string, overrides: Partial<Conversation> = {}): Conversation {
  return {
    id,
    title: id,
    createdAt: 1,
    updatedAt: 1,
    pinned: false,
    providerId: 'p',
    modelId: 'm',
    messageCount: 0,
    ...overrides,
  } as Conversation;
}

beforeEach(() => {
  vi.clearAllMocks();
  setPluginSnapshot({
    plugins: [plugin()],
    safeMode: false,
    pluginsEnabled: true,
    allowTrusted: false,
    devMode: false,
    configFingerprint: 'test',
  });
  useChatStore.setState({
    activeId: null,
    conversations: [],
    messagesByConversation: {},
    streaming: null,
  });
  useUiStore.setState({ layoutMode: 'chat' });
});

describe('plugin events bridge', () => {
  it('emits mode/changed and wakes mode chips', () => {
    const stop = startPluginEventBridge();
    const received: unknown[] = [];
    const onMode = (event: Event) => received.push((event as CustomEvent).detail);
    window.addEventListener('zylara:plugin-mode-changed', onMode);
    try {
      emitPluginModeChanged('conv-1', 'com.acme.events:review', true);

      expect(mocks.emitTrustedEvent).toHaveBeenCalledWith(
        PLUGIN_ID,
        'mode/changed',
        { conversationId: 'conv-1', mode: 'com.acme.events:review', active: true },
      );
      expect(received).toEqual([
        { conversationId: 'conv-1', mode: 'com.acme.events:review', active: true },
      ]);
    } finally {
      window.removeEventListener('zylara:plugin-mode-changed', onMode);
      stop();
    }
  });

  it('forwards conversation/updated when the active conversation changes or updates', () => {
    useChatStore.setState({
      activeId: 'conv-1',
      conversations: [conversation('conv-1', { updatedAt: 1 })],
    });
    const stop = startPluginEventBridge();
    try {
      mocks.emitTrustedEvent.mockClear();
      useChatStore.setState({
        conversations: [conversation('conv-1', { updatedAt: 2 })],
      });
      expect(mocks.emitTrustedEvent).toHaveBeenCalledWith(
        PLUGIN_ID,
        'conversation/updated',
        { conversationId: 'conv-1' },
      );

      mocks.emitTrustedEvent.mockClear();
      useChatStore.setState({
        activeId: 'conv-2',
        conversations: [
          conversation('conv-1', { updatedAt: 2 }),
          conversation('conv-2', { updatedAt: 1 }),
        ],
      });
      const calls = mocks.emitTrustedEvent.mock.calls.map((call) => [call[1], call[2]]);
      expect(calls).toContainEqual(['conversation/selected', { conversationId: 'conv-2', layout: 'chat' }]);
      expect(calls).toContainEqual(['conversation/updated', { conversationId: 'conv-2' }]);
    } finally {
      stop();
    }
  });
});
