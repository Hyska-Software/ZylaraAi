// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  openPluginsDir: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  api: {
    openPluginsDir: mocks.openPluginsDir,
  },
}));

import { PluginsView } from '@/components/plugins/PluginsView';
import { usePluginStore } from '@/lib/plugins/store';
import { useUiStore } from '@/lib/store';

afterEach(() => cleanup());

describe('PluginsView — linha de chrome', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePluginStore.setState({
      snapshot: {
        plugins: [],
        safeMode: false,
        pluginsEnabled: true,
        allowTrusted: false,
        devMode: false,
        configFingerprint: '',
      },
      error: null,
      store: null,
      storeLoading: false,
      storeError: null,
      updates: [],
      updatesLoading: false,
      busyPluginId: null,
    });
    useUiStore.setState({ activeView: 'plugins', settingsOpen: false });
  });

  it('owns one non-empty chrome row with the page identity', () => {
    render(<PluginsView />);

    const chromeRows = document.querySelectorAll('[data-tauri-drag-region].h-10');
    expect(chromeRows).toHaveLength(1);
    expect(chromeRows[0].textContent).toContain('Plugins');
    expect(chromeRows[0].textContent).toContain('0 instalados');
    expect(screen.getByRole('heading', { level: 1, name: 'Plugins' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Buscar plugins' })).toBeTruthy();
  });
});
