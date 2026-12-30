// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Settings } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  saveSettings: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  api: {
    saveSettings: mocks.saveSettings,
  },
}));

// Imported after the mock above.
import { GeneralTab } from '@/components/settings/GeneralTab';
import { chooseSelectOption } from '@/components/ui/select.testing';
import { useAppStore, useUiStore } from '@/lib/store';
import { i18n, setLanguage } from '@/lib/i18n';

afterEach(async () => {
  cleanup();
  await setLanguage('pt-BR', { persist: false });
});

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
    agentStepViewerEnabled: false,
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

function thinkingSwitch(): HTMLButtonElement {
  return screen.getByRole('switch', {
    name: 'Raciocínio recolhido por padrão',
  }) as HTMLButtonElement;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.saveSettings.mockImplementation(async (next: Settings) => ({
    settings: next,
    keys: [],
  }));
  useAppStore.setState({ settings: settings() });
  useUiStore.setState({
    theme: 'light',
    settingsOpen: true,
    enabledLayouts: { chat: true, code: true, agent: true },
  });
});

describe('GeneralTab — raciocínio recolhido por padrão', () => {
  it('mostra o switch desmarcado por padrão na seção Comportamento', () => {
    render(<GeneralTab />);

    expect(screen.getByText('Comportamento')).toBeTruthy();
    expect(screen.getByText('Raciocínio recolhido por padrão')).toBeTruthy();
    expect(
      screen.getByText(/O bloco de raciocínio e passos do agente começa fechado/),
    ).toBeTruthy();
    expect(thinkingSwitch().getAttribute('aria-checked')).toBe('false');
  });

  it('salva thinkingCollapsedByDefault: true ao ligar o switch', async () => {
    render(<GeneralTab />);

    fireEvent.click(thinkingSwitch());

    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ thinkingCollapsedByDefault: true }),
      );
    });
    expect(useAppStore.getState().settings.thinkingCollapsedByDefault).toBe(true);
  });

  it('com o setting ativo aparece marcado e clicar salva false', async () => {
    useAppStore.setState({
      settings: settings({ thinkingCollapsedByDefault: true }),
    });

    render(<GeneralTab />);

    expect(thinkingSwitch().getAttribute('aria-checked')).toBe('true');

    fireEvent.click(thinkingSwitch());

    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ thinkingCollapsedByDefault: false }),
      );
    });
    expect(useAppStore.getState().settings.thinkingCollapsedByDefault).toBe(false);
  });
});

describe('GeneralTab — passos detalhados no Chat', () => {
  function detailedStepsSwitch(): HTMLButtonElement {
    return screen.getByRole('switch', {
      name: 'Passos detalhados no Chat',
    }) as HTMLButtonElement;
  }

  it('is off by default and scopes the copy to Chat', () => {
    render(<GeneralTab />);

    expect(screen.getByText('Passos detalhados no Chat')).toBeTruthy();
    expect(
      screen.getByText(/linha do tempo expandida com detalhes por chamada no Chat/),
    ).toBeTruthy();
    expect(detailedStepsSwitch().getAttribute('aria-checked')).toBe('false');
  });

  it('saves detailedAgentStepsEnabled when toggled without enabling the Agents viewer', async () => {
    render(<GeneralTab />);

    fireEvent.click(detailedStepsSwitch());

    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ detailedAgentStepsEnabled: true }),
      );
    });
    expect(useAppStore.getState().settings.detailedAgentStepsEnabled).toBe(true);
    expect(useAppStore.getState().settings.agentStepViewerEnabled).toBe(false);
  });

  it('shows checked when enabled and saves false when turned off', async () => {
    useAppStore.setState({
      settings: settings({ detailedAgentStepsEnabled: true }),
    });

    render(<GeneralTab />);
    expect(detailedStepsSwitch().getAttribute('aria-checked')).toBe('true');

    fireEvent.click(detailedStepsSwitch());

    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ detailedAgentStepsEnabled: false }),
      );
    });
  });
});

describe('GeneralTab — mostrador de passos do agente', () => {
  function agentStepViewerSwitch(): HTMLButtonElement {
    return screen.getByRole('switch', {
      name: 'Mostrador de passos do agente',
    }) as HTMLButtonElement;
  }

  it('is off by default even when the legacy Chat detailed steps are on', () => {
    useAppStore.setState({
      settings: settings({ detailedAgentStepsEnabled: true }),
    });
    render(<GeneralTab />);

    expect(screen.getByText('Mostrador de passos do agente')).toBeTruthy();
    expect(
      screen.getByText(/mostra apenas a animação de trabalho e atualizações curtas de progresso/),
    ).toBeTruthy();
    expect(agentStepViewerSwitch().getAttribute('aria-checked')).toBe('false');
  });

  it('saves agentStepViewerEnabled when toggled', async () => {
    render(<GeneralTab />);

    fireEvent.click(agentStepViewerSwitch());

    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ agentStepViewerEnabled: true }),
      );
    });
    expect(useAppStore.getState().settings.agentStepViewerEnabled).toBe(true);
    expect(useAppStore.getState().settings.detailedAgentStepsEnabled).toBe(false);
  });

  it('shows checked when enabled and saves false when turned off', async () => {
    useAppStore.setState({
      settings: settings({ agentStepViewerEnabled: true }),
    });

    render(<GeneralTab />);
    expect(agentStepViewerSwitch().getAttribute('aria-checked')).toBe('true');

    fireEvent.click(agentStepViewerSwitch());

    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ agentStepViewerEnabled: false }),
      );
    });
  });
});

describe('GeneralTab — formato em bolhas do Agente', () => {
  function agentBubbleSwitch(): HTMLButtonElement {
    return screen.getByRole('switch', {
      name: 'Mensagens do agente em bolhas',
    }) as HTMLButtonElement;
  }

  it('is on by default and saves false when turned off', async () => {
    render(<GeneralTab />);

    expect(screen.getByText('Mensagens do agente em bolhas')).toBeTruthy();
    expect(screen.getByText(/bolhas compactas, com Markdown, cartões e anexos/)).toBeTruthy();
    expect(agentBubbleSwitch().getAttribute('aria-checked')).toBe('true');

    fireEvent.click(agentBubbleSwitch());

    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ agentBubbleMessagesEnabled: false }),
      );
    });
    expect(useAppStore.getState().settings.agentBubbleMessagesEnabled).toBe(false);
  });

  it('shows off when disabled and saves true when turned back on', async () => {
    useAppStore.setState({
      settings: settings({ agentBubbleMessagesEnabled: false }),
    });

    render(<GeneralTab />);
    expect(agentBubbleSwitch().getAttribute('aria-checked')).toBe('false');

    fireEvent.click(agentBubbleSwitch());

    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ agentBubbleMessagesEnabled: true }),
      );
    });
  });
});

describe('GeneralTab — gerenciador de contexto compacto', () => {
  function compactSwitch(): HTMLButtonElement {
    return screen.getByRole('switch', {
      name: 'Gerenciador de contexto compacto',
    }) as HTMLButtonElement;
  }

  it('vem desligado e explica que só o painel muda (custo igual)', () => {
    render(<GeneralTab />);

    expect(screen.getByText('Gerenciador de contexto compacto')).toBeTruthy();
    expect(screen.getByText(/Mostra apenas as informações essenciais no painel de contexto/)).toBeTruthy();
    expect(screen.getByText(/O custo da sessão não muda/)).toBeTruthy();
    expect(compactSwitch().getAttribute('aria-checked')).toBe('false');
  });

  it('salva compactContextManager quando ligado', async () => {
    render(<GeneralTab />);

    fireEvent.click(compactSwitch());

    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ compactContextManager: true }),
      );
    });
    expect(useAppStore.getState().settings.compactContextManager).toBe(true);
  });

  it('com o setting ativo aparece marcado e clicar salva false', async () => {
    useAppStore.setState({ settings: settings({ compactContextManager: true }) });

    render(<GeneralTab />);
    expect(compactSwitch().getAttribute('aria-checked')).toBe('true');

    fireEvent.click(compactSwitch());

    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ compactContextManager: false }),
      );
    });
  });
});

describe('GeneralTab — layouts visíveis', () => {
  it('mostra os três layouts habilitados por padrão na seção Layouts', () => {
    render(<GeneralTab />);

    expect(screen.getByText('Layouts')).toBeTruthy();
    for (const name of ['Layout Chat', 'Layout Code', 'Layout Agentes']) {
      const control = screen.getByRole('switch', { name });
      expect(control.getAttribute('aria-checked')).toBe('true');
      expect((control as HTMLButtonElement).disabled).toBe(false);
    }
  });

  it('desabilita um layout sem salvar settings no backend', () => {
    render(<GeneralTab />);

    fireEvent.click(screen.getByRole('switch', { name: 'Layout Code' }));

    expect(useUiStore.getState().enabledLayouts.code).toBe(false);
    expect(mocks.saveSettings).not.toHaveBeenCalled();
  });

  it('não permite desligar o último layout ativo', () => {
    useUiStore.setState({ enabledLayouts: { chat: true, code: false, agent: false } });

    render(<GeneralTab />);

    expect((screen.getByRole('switch', { name: 'Layout Chat' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      (screen.getByRole('switch', { name: 'Layout Code' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });
});


describe('GeneralTab — interface language', () => {
  it('offers the six languages and persists the chosen locale', async () => {
    const user = userEvent.setup();
    render(<GeneralTab />);

    const select = screen.getByRole('combobox', { name: 'Idioma da interface' });
    expect(select.textContent).toContain('Português (Brasil)');

    await user.click(select);
    expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
      'English',
      'Português (Brasil)',
      'Español',
      '简体中文',
      'Français',
      'Русский',
    ]);
    await user.keyboard('{Escape}');

    await chooseSelectOption(user, select, 'Español');
    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ locale: 'es' }),
      );
    });
    expect(i18n.language).toBe('es');
    expect(document.documentElement.lang).toBe('es');

    await chooseSelectOption(user, select, '简体中文');
    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ locale: 'zh-CN' }),
      );
    });
    expect(i18n.language).toBe('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');

    await chooseSelectOption(user, select, 'Français');
    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ locale: 'fr' }),
      );
    });
    expect(i18n.language).toBe('fr');
    expect(document.documentElement.lang).toBe('fr');

    await chooseSelectOption(user, select, 'Русский');
    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ locale: 'ru' }),
      );
    });
    expect(i18n.language).toBe('ru');
    expect(document.documentElement.lang).toBe('ru');
  });
});

describe('GeneralTab — bandeja do sistema', () => {
  it('comes enabled and saves closeToTray when turned off', async () => {
    useAppStore.setState({ settings: settings({ closeToTray: true }) });

    render(<GeneralTab />);

    const control = screen.getByRole('switch', {
      name: 'Continuar em segundo plano na bandeja do sistema ao fechar a janela',
    });
    expect(control.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(control);

    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ closeToTray: false }),
      );
    });
    expect(useAppStore.getState().settings.closeToTray).toBe(false);
  });
});

describe('GeneralTab — divisão de responsabilidades', () => {
  it('não repete o seletor de tema nem a compactação, agora em Temas e Modelo', () => {
    render(<GeneralTab />);

    expect(screen.queryByRole('radiogroup', { name: 'Tema da interface' })).toBeNull();
    expect(screen.queryByText('Contexto')).toBeNull();
    expect(
      screen.queryByRole('slider', { name: 'Limite da compactação automática' }),
    ).toBeNull();
  });
});

describe('GeneralTab — text size baseline', () => {
  function textSizeSlider(): HTMLInputElement {
    return screen.getByRole('slider', {
      name: 'Tamanho da fonte',
    }) as HTMLInputElement;
  }

  it('shows 100% for the new 0.95 baseline', () => {
    useAppStore.setState({ settings: settings({ fontScale: 0.95 }) });

    render(<GeneralTab />);

    expect(textSizeSlider().value).toBe('100');
    expect(screen.getByText('100% do tamanho padrão — afeta toda a interface.')).toBeTruthy();
    expect(screen.getByText('100%')).toBeTruthy();
  });

  it('saves the rebased scale when the percentage changes', async () => {
    useAppStore.setState({ settings: settings({ fontScale: 0.95 }) });

    render(<GeneralTab />);
    fireEvent.change(textSizeSlider(), { target: { value: '105' } });

    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ fontScale: 0.9975 }),
      );
    });
  });
});

describe('GeneralTab — classic layout', () => {
  function classicSwitch(): HTMLButtonElement {
    return screen.getByRole('switch', {
      name: 'Layout clássico sem a barra compacta de ícones',
    }) as HTMLButtonElement;
  }

  it('is off by default and saves legacyLayoutEnabled when activated', async () => {
    render(<GeneralTab />);

    expect(screen.getByText('Layout clássico')).toBeTruthy();
    expect(classicSwitch().getAttribute('aria-checked')).toBe('false');

    fireEvent.click(classicSwitch());

    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ legacyLayoutEnabled: true }),
      );
    });
    expect(useAppStore.getState().settings.legacyLayoutEnabled).toBe(true);
  });

  it('shows enabled and saves false when deactivated', async () => {
    useAppStore.setState({ settings: settings({ legacyLayoutEnabled: true }) });

    render(<GeneralTab />);

    expect(classicSwitch().getAttribute('aria-checked')).toBe('true');

    fireEvent.click(classicSwitch());

    await waitFor(() => {
      expect(mocks.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ legacyLayoutEnabled: false }),
      );
    });
    expect(useAppStore.getState().settings.legacyLayoutEnabled).toBe(false);
  });
});
