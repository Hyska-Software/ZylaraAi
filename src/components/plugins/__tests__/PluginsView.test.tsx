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
    expect(screen.getByRole('searchbox', { name: 'Buscar plugins' })).toBeTruthy();
    const pageContent = document.querySelector('[data-page-content]');
    expect(pageContent?.className).toContain('w-full');
    expect(pageContent?.className).toContain('min-w-0');
    expect(pageContent?.className).not.toContain('max-w-');
  });

  it('uses the provided back action and label in the chrome row', () => {
    const onBack = vi.fn();
    render(<PluginsView onBack={onBack} backLabel="Voltar à sessão" />);

    const back = screen.getByRole('button', { name: /voltar à sessão/i });
    expect(back).toBeTruthy();
    back.click();
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('keeps the tab strip separated from the plugin cards', () => {
    render(<PluginsView />);

    expect(screen.getByRole('tablist').className).toContain('mb-4');
  });
});
