// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('@/lib/api', () => ({
  api: {
    openDataDir: vi.fn(),
    resetAppData: vi.fn(),
    getCodeEnvironment: vi.fn().mockResolvedValue(null),
    getAudioDictationStatus: vi.fn().mockResolvedValue({
      models: [],
      vadInstalled: false,
      languages: [{ code: 'pt', label: 'Português' }],
      inputDevice: null,
      inputAvailable: false,
    }),
  },
}));

import { SettingsDialog } from './SettingsDialog';
import { useUiStore } from '@/lib/store';

function tab(name: string): HTMLElement {
  return screen.getByRole('tab', { name });
}

beforeEach(() => {
  useUiStore.setState({ settingsOpen: true, settingsTab: 'data' });
});

afterEach(() => {
  cleanup();
});

describe('SettingsDialog — aba controlada pelo uiStore (deep-link da paleta)', () => {
  it('renders a larger dialog clamped to the window', () => {
    render(<SettingsDialog />);

    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('w-[min(1120px,calc(100vw-2rem))]');
    expect(dialog.className).toContain('h-[min(780px,calc(100dvh-2rem))]');
  });

  it('opens on the tab requested by the store', () => {
    render(<SettingsDialog />);

    expect(tab('Dados').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('Pasta de dados')).not.toBeNull();
  });

  it('follows external tab changes (paleta abrindo em Configurações › Ferramentas)', () => {
    render(<SettingsDialog />);

    act(() => {
      useUiStore.getState().setSettingsTab('tools');
    });

    expect(tab('Ferramentas').getAttribute('aria-selected')).toBe('true');
  });

  it('writes the selected tab back to the store', async () => {
    const user = userEvent.setup();
    render(<SettingsDialog />);

    await user.click(tab('Sobre'));

    expect(useUiStore.getState().settingsTab).toBe('about');
  });

  it('opens the Agentes tab with the agent settings sections', async () => {
    const user = userEvent.setup();
    render(<SettingsDialog />);

    await user.click(tab('Agentes'));

    expect(useUiStore.getState().settingsTab).toBe('agents');
    expect(await screen.findByText('Desktop privado (computer use)')).not.toBeNull();
  });

  it('opens the Terminal tab with the terminal appearance sections', async () => {
    const user = userEvent.setup();
    render(<SettingsDialog />);

    await user.click(tab('Terminal'));

    expect(useUiStore.getState().settingsTab).toBe('terminal');
    expect(await screen.findByText('Aparência do terminal')).not.toBeNull();
  });

  it('opens the Editor tab with the file viewer settings', async () => {
    const user = userEvent.setup();
    render(<SettingsDialog />);

    await user.click(tab('Editor'));

    expect(useUiStore.getState().settingsTab).toBe('editor');
    expect(await screen.findByText('Visualizador de arquivos')).not.toBeNull();
  });

  it('opens the Experimental tab with the opt-in switches', async () => {
    const user = userEvent.setup();
    render(<SettingsDialog />);

    await user.click(tab('Experimental'));

    expect(useUiStore.getState().settingsTab).toBe('experimental');
    expect(await screen.findByText('Recursos experimentais')).not.toBeNull();
  });

  it('groups the rail into four labeled sets', () => {
    render(<SettingsDialog />);

    for (const label of [
      'Aparência e idioma',
      'Assistente e agentes',
      'Extensões',
      'Sistema e dados',
    ]) {
      expect(screen.getByText(label)).not.toBeNull();
    }
  });

  it('opens the Voice tab with the dictation language and local models', async () => {
    const user = userEvent.setup();
    render(<SettingsDialog />);

    await user.click(tab('Voz'));

    expect(useUiStore.getState().settingsTab).toBe('voice');
    expect(await screen.findByText('Idioma do ditado')).not.toBeNull();
    expect(screen.getByText('Modelos de voz')).not.toBeNull();
  });

  it('opens the Updates tab with the update controls', async () => {
    const user = userEvent.setup();
    render(<SettingsDialog />);

    await user.click(tab('Atualizações'));

    expect(useUiStore.getState().settingsTab).toBe('updates');
    expect(await screen.findByText('Versão atual')).not.toBeNull();
  });

  it('applies the Clesson sidebar rail recipe to the settings rail', () => {
    render(<SettingsDialog />);

    const tablist = screen.getByRole('tablist');
    expect(tablist.closest('.ui-sidebar')).not.toBeNull();
    expect(tablist.className).toContain('px-3');

    const activeTab = tab('Dados');
    expect(activeTab.className).toContain('ui-sidebar-row');
    expect(activeTab.className).toContain('ui-nav-active');
    expect(activeTab.querySelector('svg')?.getAttribute('class')).toContain('ui-sidebar-nav-icon');

    const inactiveTab = tab('Sobre');
    expect(inactiveTab.className).toContain('ui-sidebar-row');
    expect(inactiveTab.className).not.toContain('ui-nav-active');

    const groupLabel = screen.getByText('Aparência e idioma');
    expect(groupLabel.className).toContain('text-[11px]');
    expect(groupLabel.className).not.toContain('uppercase');

    const footer = document.querySelector('.ui-sidebar-footer');
    expect(footer).not.toBeNull();
    expect(footer?.querySelector('button')).not.toBeNull();
    expect(footer?.className).not.toContain('border-t');
  });

  it('uses the app logo on the ZylaraAI settings tab', () => {
    render(<SettingsDialog />);

    const zylaraTab = tab('ZylaraAI');
    expect(zylaraTab.querySelector('img')?.getAttribute('src')).toBe('/brand/zylara-mark.svg');
  });
});
