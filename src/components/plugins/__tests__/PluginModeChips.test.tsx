// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  pluginModesState: vi.fn(),
  setPluginMode: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  api: {
    pluginModesState: mocks.pluginModesState,
    setPluginMode: mocks.setPluginMode,
  },
}));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), info: vi.fn(), success: vi.fn() }),
}));

import { PluginModeChips } from '@/components/composer/PluginModeChips';
import { usePluginStore } from '@/lib/plugins/store';
import type { PluginModesView } from '@/lib/plugins/types';

let state: PluginModesView = { on: [], off: [] };

beforeEach(() => {
  vi.clearAllMocks();
  state = { on: [], off: [] };
  mocks.pluginModesState.mockImplementation(async () => ({ ...state }));
  mocks.setPluginMode.mockImplementation(async (_conversationId, key, active) => {
    state = active ? { on: [key], off: [] } : { on: [], off: [key] };
    return { ...state };
  });
  usePluginStore.setState({
    snapshot: {
      plugins: [],
      safeMode: false,
      pluginsEnabled: true,
      allowTrusted: false,
      devMode: false,
      configFingerprint: 'test',
      modes: [
        {
          key: 'com.acme.review:review',
          pluginId: 'com.acme.review',
          pluginName: 'Review',
          id: 'review',
          title: 'Revisar',
          description: 'Revisa o diff',
          icon: 'ListChecks',
          profiles: ['chat', 'code'],
          toolsAdd: [],
          toolsRemove: [],
          writesBlocked: false,
          defaultOn: false,
        },
      ],
    },
  });
});

afterEach(() => cleanup());

describe('PluginModeChips', () => {
  it('dispatches zylara:plugin-mode-changed after toggling a plugin mode', async () => {
    render(<PluginModeChips conversationId="conv-1" profile="chat" />);
    const button = await screen.findByRole('button', {
      name: /Alternar o modo Revisar/i,
    });
    const events: unknown[] = [];
    const onChanged = (event: Event) => events.push((event as CustomEvent).detail);
    window.addEventListener('zylara:plugin-mode-changed', onChanged);
    try {
      await act(async () => {
        button.click();
      });
      await waitFor(() =>
        expect(mocks.setPluginMode).toHaveBeenCalledWith(
          'conv-1',
          'com.acme.review:review',
          true,
        ),
      );
      expect(events).toContainEqual({
        conversationId: 'conv-1',
        mode: 'com.acme.review:review',
        active: true,
      });
    } finally {
      window.removeEventListener('zylara:plugin-mode-changed', onChanged);
    }
  });
});
