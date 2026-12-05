// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Settings } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  saveSettings: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  api: {
    saveSettings: mocks.saveSettings,
  },
}));

import { InstructionsTab } from '@/components/settings/InstructionsTab';
import { useAppStore } from '@/lib/store';
import { setLanguage } from '@/lib/i18n';

function settings(overrides: Partial<Settings> = {}): Settings {
  return {
    theme: 'system',
    themeId: 'zylara',
    borderRadiusEnabled: true,
    chatExecutionAnimationEnabled: true,
    locale: 'pt-BR',
    defaultProvider: 'opencode-go',
    defaultModel: 'deepseek-v4.1-flash',
    reasoningDefault: 'max',
    systemPrompt: '',
    webSearchEnabled: true,
    fileCreationEnabled: true,
    genuiEnabled: true,
    sendKey: 'enter',
    showTokenUsage: true,
    reduceMotion: false,
    thinkingCollapsedByDefault: false,
    detailedAgentStepsEnabled: false,
    compactContextManager: false,
    fontScale: 1,
    includeAttachments: true,
    autoTitle: true,
    codeExecutionEnabled: false,
    codeTimeoutSecs: 120,
    codePythonPath: '',
    codeNodePath: '',
    skillsPanelEnabled: true,
    disabledSkills: [],
    ...overrides,
  };
}

function field(): HTMLTextAreaElement {
  return screen.getByRole('textbox', { name: 'Instruções do sistema' }) as HTMLTextAreaElement;
}

beforeEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  mocks.saveSettings.mockImplementation(async (next: Settings) => ({
    settings: next,
    keys: [],
  }));
  useAppStore.setState({ settings: settings() });
});

afterEach(async () => {
  cleanup();
  await setLanguage('pt-BR', { persist: false });
});

describe('InstructionsTab', () => {
  it('debounces the save and sends only the instructions patch', async () => {
    render(<InstructionsTab />);
    fireEvent.change(field(), { target: { value: 'Regra global para todos os layouts' } });

    expect(mocks.saveSettings).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ systemPrompt: 'Regra global para todos os layouts' }),
      );
    });
  });

  it('flushes a pending value when the dialog closes', async () => {
    const view = render(<InstructionsTab />);
    fireEvent.change(field(), { target: { value: 'Regra sem delay' } });

    view.unmount();
    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ systemPrompt: 'Regra sem delay' }),
      );
    });
  });

  it('clamps the text at 8000 characters', async () => {
    render(<InstructionsTab />);
    fireEvent.change(field(), { target: { value: 'x'.repeat(8100) } });

    expect(field().value).toHaveLength(8000);
    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ systemPrompt: 'x'.repeat(8000) }),
      );
    });
  });
});
