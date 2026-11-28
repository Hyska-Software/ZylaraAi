import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DownloadedUpdate, UpdateInfo, UpdateStatus } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  updateStatus: vi.fn(),
  checkForUpdate: vi.fn(),
  getUpdateNotes: vi.fn(),
  downloadUpdate: vi.fn(),
  cancelUpdateDownload: vi.fn(),
  installUpdate: vi.fn(),
  revealUpdate: vi.fn(),
  setUpdatePreferences: vi.fn(),
  skipUpdateVersion: vi.fn(),
  markUpdateNotified: vi.fn(),
  snoozeUpdateReminder: vi.fn(),
  acknowledgeUpdateResult: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('sonner', () => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
}));

// Imported after the mocks above.
import { toast } from 'sonner';
import { initialUpdateState, useAppStore, useUpdateStore } from '@/lib/store';
import { UpdateDialog } from './UpdateDialog';

function releaseInfo(overrides: Partial<UpdateInfo> = {}): UpdateInfo {
  return {
    currentVersion: '0.1.0',
    latestVersion: '0.2.0',
    available: true,
    releaseName: 'Zylara v0.2.0',
    releasedAt: '2026-11-01T12:00:00Z',
    htmlUrl: 'https://github.com/Hyska-Software/ZylaraAi/releases/tag/v0.2.0',
    asset: {
      name: 'Zylara-Setup-0.2.0-windows-x64.exe',
      size: 100,
      sha256: 'a'.repeat(64),
      downloadUrl:
        'https://github.com/Hyska-Software/ZylaraAi/releases/download/v0.2.0/Zylara-Setup-0.2.0-windows-x64.exe',
      platformLabel: 'Windows x64',
      kind: 'setup',
    },
    checkedAt: 1,
    stale: false,
    ...overrides,
  };
}

function status(overrides: Partial<UpdateStatus> = {}): UpdateStatus {
  return {
    currentVersion: '0.1.0',
    preferences: {
      autoCheck: true,
      lastCheckAt: null,
      skippedVersion: null,
      notifiedVersion: '0.2.0',
    },
    info: releaseInfo(),
    download: null,
    managed: { mode: 'manual', supported: false, reason: null },
    ...overrides,
  };
}

const downloaded: DownloadedUpdate = {
  version: '0.2.0',
  path: 'C:\\Users\\ana\\AppData\\Roaming\\app.zylara.chat\\updates\\0.2.0\\setup.exe',
  size: 100,
  sha256: 'a'.repeat(64),
};

function seed(overrides: Partial<ReturnType<typeof initialUpdateState>> = {}) {
  useAppStore.setState({ ready: true });
  useUpdateStore.setState({
    ...initialUpdateState(),
    hydrated: true,
    info: releaseInfo(),
    phase: 'available',
    modalOpen: true,
    ...overrides,
  });
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  seed();
  mocks.getUpdateNotes.mockResolvedValue({
    notes: '## Novidades\n- Correções e melhorias',
    releasedAt: '2026-11-01T12:00:00Z',
    htmlUrl: releaseInfo().htmlUrl,
  });
  mocks.downloadUpdate.mockResolvedValue({ cancelled: false, download: null });
  mocks.installUpdate.mockResolvedValue(undefined);
  mocks.snoozeUpdateReminder.mockResolvedValue(status());
  mocks.skipUpdateVersion.mockResolvedValue(status({ info: null }));
});

describe('UpdateDialog', () => {
  it('stays closed until a notice is pending', () => {
    seed({ modalOpen: false });
    render(<UpdateDialog />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the release notes and the three explicit choices', async () => {
    render(<UpdateDialog />);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Atualização disponível — v0.2.0')).toBeTruthy();
    expect(await screen.findByText(/Correções e melhorias/)).toBeTruthy();
    expect(mocks.getUpdateNotes).toHaveBeenCalledWith('0.2.0');
    expect(screen.getByRole('button', { name: 'Baixar e instalar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Lembrar depois' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ignorar esta versão' })).toBeTruthy();
  });

  it('downloads from the primary action', async () => {
    render(<UpdateDialog />);
    await userEvent.click(screen.getByRole('button', { name: 'Baixar e instalar' }));
    expect(mocks.downloadUpdate).toHaveBeenCalledWith('0.2.0', expect.any(Function));
  });

  it('offers install once the verified download is ready', async () => {
    seed({ phase: 'ready', downloaded });
    render(<UpdateDialog />);
    await userEvent.click(screen.getByRole('button', { name: 'Instalar agora' }));
    expect(mocks.installUpdate).toHaveBeenCalledWith('0.2.0');
  });

  it('snoozes the notice and closes the modal', async () => {
    render(<UpdateDialog />);
    await userEvent.click(screen.getByRole('button', { name: 'Lembrar depois' }));
    expect(mocks.snoozeUpdateReminder).toHaveBeenCalledWith('0.2.0');
    expect(useUpdateStore.getState().modalOpen).toBe(false);
    expect(toast.info).toHaveBeenCalled();
  });

  it('skips the version and closes the modal', async () => {
    render(<UpdateDialog />);
    await userEvent.click(screen.getByRole('button', { name: 'Ignorar esta versão' }));
    expect(mocks.skipUpdateVersion).toHaveBeenCalledWith('0.2.0');
    expect(useUpdateStore.getState().modalOpen).toBe(false);
  });

  it('disables remind and skip while installing', () => {
    seed({ phase: 'installing' });
    render(<UpdateDialog />);
    expect(screen.getByRole('button', { name: 'Lembrar depois' }).hasAttribute('disabled')).toBe(
      true,
    );
    expect(screen.getByRole('button', { name: 'Ignorar esta versão' }).hasAttribute('disabled')).toBe(
      true,
    );
  });
});
