import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({ openExternalUrl: vi.fn() }));

vi.mock('@/components/chat/external', () => ({ openExternalUrl: mocks.openExternalUrl }));

import { useAppStore } from '@/lib/store';
import { AlphaWelcomeDialog } from './AlphaWelcomeDialog';

const LAUNCH_COUNT_KEY = 'zylara.alphaNotice.launchCount';
const DISMISSED_KEY = 'zylara.alphaNotice.dismissed';

function mountDialog() {
  return render(<AlphaWelcomeDialog />);
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.removeItem(LAUNCH_COUNT_KEY);
  window.localStorage.removeItem(DISMISSED_KEY);
  useAppStore.setState({
    ready: true,
    settings: { ...useAppStore.getState().settings, closeToTrayPrompted: true },
  });
  mocks.openExternalUrl.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AlphaWelcomeDialog', () => {
  it('shows on the first two app launches only', async () => {
    const firstLaunch = mountDialog();
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(window.localStorage.getItem(LAUNCH_COUNT_KEY)).toBe('1');
    firstLaunch.unmount();

    const secondLaunch = mountDialog();
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(window.localStorage.getItem(LAUNCH_COUNT_KEY)).toBe('2');
    secondLaunch.unmount();

    render(<AlphaWelcomeDialog />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.localStorage.getItem(LAUNCH_COUNT_KEY)).toBe('2');
  });

  it('waits for app readiness and counts once under StrictMode', async () => {
    useAppStore.setState({ ready: false });
    const waiting = render(
      <StrictMode>
        <AlphaWelcomeDialog />
      </StrictMode>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.localStorage.getItem(LAUNCH_COUNT_KEY)).toBeNull();
    waiting.unmount();

    useAppStore.setState({ ready: true });
    render(
      <StrictMode>
        <AlphaWelcomeDialog />
      </StrictMode>,
    );
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(window.localStorage.getItem(LAUNCH_COUNT_KEY)).toBe('1');
  });

  it('waits for the first-run tray choice before presenting another modal', async () => {
    useAppStore.setState({
      settings: { ...useAppStore.getState().settings, closeToTrayPrompted: false },
    });
    mountDialog();
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.localStorage.getItem(LAUNCH_COUNT_KEY)).toBe('1');

    await act(async () => {
      useAppStore.setState({
        settings: { ...useAppStore.getState().settings, closeToTrayPrompted: true },
      });
    });
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('lets the user close this launch and show it again next time', async () => {
    const firstLaunch = mountDialog();
    expect(await screen.findByRole('dialog')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    firstLaunch.unmount();

    mountDialog();
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('persists the do-not-show choice', async () => {
    const firstLaunch = mountDialog();
    expect(await screen.findByRole('dialog')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Não mostrar novamente' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.localStorage.getItem(DISMISSED_KEY)).toBe('1');
    firstLaunch.unmount();

    render(<AlphaWelcomeDialog />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens the official GitHub project without disabling the notice', async () => {
    mountDialog();
    expect(await screen.findByRole('dialog')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Abrir GitHub' }));
    expect(mocks.openExternalUrl).toHaveBeenCalledWith('https://github.com/Hyska-Software/ZylaraAi');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('recovers from a corrupted launch counter', async () => {
    window.localStorage.setItem(LAUNCH_COUNT_KEY, 'not-a-number');
    mountDialog();
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(window.localStorage.getItem(LAUNCH_COUNT_KEY)).toBe('1');
  });

  it('still displays when localStorage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage unavailable');
    });

    mountDialog();
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });
});
