import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ close: vi.fn() }),
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: vi.fn(async () => null),
}));

import { setLanguage } from '@/lib/i18n';
import { InstallerApp } from './InstallerApp';
import type { InstallerApi, InstallerContext } from './types';

function context(overrides: Partial<InstallerContext> = {}): InstallerContext {
  return {
    mode: 'install',
    version: '0.1.0',
    arch: 'x86_64',
    isAdmin: false,
    defaultPathUser: 'C:\\Users\\ana\\AppData\\Local\\Programs\\Zylara',
    defaultPathMachine: 'C:\\Program Files\\Zylara',
    existing: null,
    conflicting: null,
    appRunning: false,
    webview2Installed: true,
    freeBytes: 1_000_000_000,
    requiredBytes: 25_000_000,
    installedBytes: 24_000_000,
    logPath: 'C:\\Temp\\zylara-setup.log',
    dataPaths: ['C:\\Users\\ana\\AppData\\Roaming\\app.zylara.chat'],
    canElevate: true,
    pendingOptions: null,
    ...overrides,
  };
}

function api(value: InstallerContext): InstallerApi {
  return {
    context: vi.fn(async () => value),
    setLanguage: vi.fn(async () => undefined),
    start: vi.fn(async () => undefined),
    uninstall: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined),
    closeApp: vi.fn(async () => undefined),
    relaunchElevated: vi.fn(async () => undefined),
    finish: vi.fn(async () => undefined),
    openFolder: vi.fn(async () => undefined),
    openLog: vi.fn(async () => undefined),
  };
}

describe('InstallerApp', () => {
  it('walks from welcome to the confirmation screen', async () => {
    const user = userEvent.setup();
    render(<InstallerApp api={api(context())} />);

    expect(await screen.findByText('Instale o Zylara')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /continuar/i }));

    expect(await screen.findByText('Para quem vamos instalar?')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: /todos os usuários/i }));
    await user.click(screen.getByRole('button', { name: /continuar/i }));

    expect(await screen.findByText('Onde instalar?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /continuar/i }));

    expect(await screen.findByText('Ajuste os detalhes')).toBeTruthy();
    expect(screen.getByText(/Program Files/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /instalar zylara/i })).toBeTruthy();
  });

  it('walks the uninstaller from the intro to the confirmation with data preserved', async () => {
    await setLanguage('en', { persist: false });
    const user = userEvent.setup();
    const uninstall = context({
      mode: 'uninstall',
      existing: {
        scope: 'user',
        path: 'C:\\Users\\ana\\AppData\\Local\\Programs\\Zylara',
        version: '0.0.9',
      },
    });
    render(<InstallerApp api={api(uninstall)} />);

    // Intro: says what is kept and what is removed, then continues.
    expect(await screen.findByRole('heading', { name: 'Uninstall Zylara' })).toBeTruthy();
    expect(screen.getByText('Kept by default')).toBeTruthy();
    expect(screen.getByText('Always removed')).toBeTruthy();
    expect(screen.getByText(/app\.zylara\.chat/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^continue$/i }));

    // Confirmation: data deletion is opt-in.
    expect(await screen.findByText('Remove Zylara?')).toBeTruthy();
    expect(
      screen.getByRole('checkbox', { name: /also remove my data/i }).getAttribute('aria-checked'),
    ).toBe('false');
    expect(screen.getByRole('button', { name: /^remove zylara$/i })).toBeTruthy();
  });

  it('renders in English and switches language from the header', async () => {
    await setLanguage('en', { persist: false });
    const user = userEvent.setup();
    const installerApi = api(context());
    render(<InstallerApp api={installerApi} />);

    expect(await screen.findByText('Install Zylara')).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');
    expect(installerApi.setLanguage).toHaveBeenCalledWith('en');

    expect(screen.getByRole('option', { name: 'English' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Português (Brasil)' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Español' })).toBeTruthy();
    expect(screen.getByRole('option', { name: '简体中文' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Français' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Русский' })).toBeTruthy();

    const languageSelect = screen.getByRole('combobox', { name: 'Language' });
    await user.selectOptions(languageSelect, 'es');

    expect(await screen.findByText('Instala Zylara')).toBeTruthy();
    expect(document.documentElement.lang).toBe('es');
    expect(installerApi.setLanguage).toHaveBeenCalledWith('es');

    await user.selectOptions(languageSelect, 'zh-CN');

    expect(await screen.findByRole('heading', { name: '安装 Zylara' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(installerApi.setLanguage).toHaveBeenCalledWith('zh-CN');

    await user.selectOptions(languageSelect, 'fr');

    expect(await screen.findByRole('heading', { name: 'Installer Zylara' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('fr');
    expect(installerApi.setLanguage).toHaveBeenCalledWith('fr');

    await user.selectOptions(languageSelect, 'ru');

    expect(await screen.findByRole('heading', { name: 'Установить Zylara' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('ru');
    expect(installerApi.setLanguage).toHaveBeenCalledWith('ru');
  });

  afterEach(async () => {
    cleanup();
    await setLanguage('pt-BR', { persist: false });
  });
});
