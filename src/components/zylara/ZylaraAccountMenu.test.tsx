// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ZylaraAuthStatus, ZylaraOverview } from '@/lib/types';

const mocks = vi.hoisted(() => ({
  authStatus: vi.fn(),
  overview: vi.fn(),
  openExternal: vi.fn(async () => true),
}));

vi.mock('@/lib/api', () => ({
  api: {
    zylaraAuthStatus: mocks.authStatus,
    zylaraOverview: mocks.overview,
  },
}));
vi.mock('@/lib/genui/open-external', () => ({
  openExternal: mocks.openExternal,
  isAllowedBillingUrl: (url: string) =>
    /^https:\/\/(checkout|billing)\.stripe\.com\//.test(url),
}));

// Imported after the mocks above.
import { ZylaraAccountMenu } from '@/components/zylara/ZylaraAccountMenu';
import { setLanguage } from '@/lib/i18n';
import { formatDateMedium } from '@/lib/i18n/format';
import { useUiStore } from '@/lib/store';
import { useZylaraAiStore } from '@/lib/store/zylaraAiStore';

const signedOutStatus: ZylaraAuthStatus = {
  state: 'signed-out',
  account: null,
  accessExpiresAt: null,
  hasRefreshToken: false,
  apiKeyConfigured: false,
  webBaseUrl: 'https://zylara.dev',
  apiBaseUrl: 'https://api.zylara.dev',
  billingUrl: 'https://zylara.dev/billing',
  apiKeysUrl: 'https://zylara.dev/api-keys',
};

const signedInStatus: ZylaraAuthStatus = {
  ...signedOutStatus,
  state: 'signed-in',
  account: { email: 'user@example.com', name: 'User' },
  hasRefreshToken: true,
};

const overview: ZylaraOverview = {
  account: {
    id: 'user-1',
    email: 'user@example.com',
    name: 'User',
    emailVerified: true,
    createdAt: '2026-12-01T00:00:00Z',
  },
  credits: {
    balanceMicroCredits: 8_000_000_000,
    heldMicroCredits: 0,
    availableMicroCredits: 8_000_000_000,
    lowBalance: false,
    lowBalanceThresholdMicroCredits: 1_000_000_000,
    creditValueMicroUsd: 930,
  },
  quota: {
    monthlyLimitMicroCredits: null,
    monthlySpentMicroCredits: 200,
    monthlyHeldMicroCredits: 0,
    monthlyRemainingMicroCredits: null,
    periodStart: '2026-12-01T00:00:00Z',
    periodEnd: '2027-01-01T00:00:00Z',
  },
  subscription: null,
  apiKeyConfigured: false,
  billingConfigured: true,
};

function resetStore() {
  useZylaraAiStore.setState({
    status: null,
    statusLoading: false,
    overview: null,
    overviewLoading: false,
    error: null,
  });
}

beforeEach(async () => {
  await setLanguage('en', { persist: false });
  mocks.authStatus.mockReset();
  mocks.overview.mockReset();
  mocks.authStatus.mockResolvedValue(signedInStatus);
  mocks.overview.mockResolvedValue(overview);
  mocks.openExternal.mockClear();
  resetStore();
  useUiStore.setState({ settingsOpen: false, settingsTab: 'general' });
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await setLanguage('pt-BR', { persist: false });
});

describe('ZylaraAccountMenu', () => {
  it('stays hidden while signed out and still bootstraps the auth status', async () => {
    mocks.authStatus.mockResolvedValue(signedOutStatus);
    render(<ZylaraAccountMenu />);

    await waitFor(() => expect(mocks.authStatus).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button', { name: 'ZylaraAI account' })).toBeNull();
    expect(mocks.overview).not.toHaveBeenCalled();
  });

  it('shows the avatar initial and a menu with account, credits and renewal date', async () => {
    const user = userEvent.setup();
    useZylaraAiStore.setState({ status: signedInStatus, overview });
    render(<ZylaraAccountMenu />);

    const trigger = screen.getByRole('button', { name: 'ZylaraAI account' });
    expect(trigger.textContent).toBe('U');

    await user.click(trigger);
    const menu = await screen.findByRole('menu', { name: 'ZylaraAI account' });
    expect(within(menu).getByText('User')).toBeTruthy();
    expect(within(menu).getByText('user@example.com')).toBeTruthy();
    expect(within(menu).getByText('Available')).toBeTruthy();
    expect(within(menu).getByText('8,000 credits')).toBeTruthy();
    expect(
      within(menu).getByText(`Renews on ${formatDateMedium(overview.quota.periodEnd)}`),
    ).toBeTruthy();
    // Opening the menu refreshes the balance.
    expect(mocks.overview).toHaveBeenCalledTimes(1);
  });

  it('shows the loading state until the overview arrives', async () => {
    const user = userEvent.setup();
    useZylaraAiStore.setState({ status: signedInStatus, overview: null });
    mocks.overview.mockResolvedValue(overview);
    render(<ZylaraAccountMenu />);

    await user.click(screen.getByRole('button', { name: 'ZylaraAI account' }));
    const menu = await screen.findByRole('menu');
    await waitFor(() =>
      expect(within(menu).getByText('8,000 credits')).toBeTruthy(),
    );
  });

  it('opens Settings on the ZylaraAI tab and dismisses the drawer', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    useZylaraAiStore.setState({ status: signedInStatus, overview });
    render(<ZylaraAccountMenu onClose={onClose} />);

    await user.click(screen.getByRole('button', { name: 'ZylaraAI account' }));
    const menu = await screen.findByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: 'Open ZylaraAI settings' }));

    expect(useUiStore.getState().settingsOpen).toBe(true);
    expect(useUiStore.getState().settingsTab).toBe('zylara-ai');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens the localized billing console on the site', async () => {
    await setLanguage('pt-BR', { persist: false });
    const user = userEvent.setup();
    useZylaraAiStore.setState({ status: signedInStatus, overview });
    render(<ZylaraAccountMenu />);

    await user.click(screen.getByRole('button', { name: 'Conta ZylaraAI' }));
    const menu = await screen.findByRole('menu', { name: 'Conta ZylaraAI' });
    await user.click(within(menu).getByRole('menuitem', { name: 'Abrir console de cobrança' }));

    expect(mocks.openExternal).toHaveBeenCalledWith('https://www.zylara.dev/pt-BR/billing');
  });

  it('refreshes status and overview when the window regains focus', async () => {
    useZylaraAiStore.setState({ status: signedInStatus, overview });
    render(<ZylaraAccountMenu />);

    fireEvent.focus(window);
    await waitFor(() => expect(mocks.authStatus).toHaveBeenCalledTimes(1));
    expect(mocks.overview).toHaveBeenCalledTimes(1);
  });
});
