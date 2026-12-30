// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  ModelInfo,
  ProviderInfo,
  ZylaraAuthStatus,
  ZylaraBillingCatalog,
  ZylaraOverview,
  ZylaraUsagePage,
  ZylaraUsageSummary,
} from '@/lib/types';

const mocks = vi.hoisted(() => ({
  authStatus: vi.fn(),
  loginStart: vi.fn(),
  loginWait: vi.fn(),
  loginCancel: vi.fn(),
  signOut: vi.fn(),
  overview: vi.fn(),
  setQuota: vi.fn(),
  usage: vi.fn(),
  usageSummary: vi.fn(),
  creditsLedger: vi.fn(),
  apiKeysList: vi.fn(),
  apiKeysCreate: vi.fn(),
  apiKeysRevoke: vi.fn(),
  billingCatalog: vi.fn(),
  createCheckout: vi.fn(),
  billingPortal: vi.fn(),
  openExternal: vi.fn(async () => true),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  saveSettings: vi.fn(),
  refreshProviderModels: vi.fn(),
  setProviderKey: vi.fn(),
  validateProvider: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  api: {
    zylaraAuthStatus: mocks.authStatus,
    zylaraLoginStart: mocks.loginStart,
    zylaraLoginWait: mocks.loginWait,
    zylaraLoginCancel: mocks.loginCancel,
    zylaraSignOut: mocks.signOut,
    zylaraOverview: mocks.overview,
    zylaraSetQuota: mocks.setQuota,
    zylaraUsage: mocks.usage,
    zylaraUsageSummary: mocks.usageSummary,
    zylaraCreditsLedger: mocks.creditsLedger,
    zylaraApiKeysList: mocks.apiKeysList,
    zylaraApiKeysCreate: mocks.apiKeysCreate,
    zylaraApiKeysRevoke: mocks.apiKeysRevoke,
    zylaraBillingCatalog: mocks.billingCatalog,
    zylaraCreateCheckout: mocks.createCheckout,
    zylaraBillingPortal: mocks.billingPortal,
  },
}));
vi.mock('@/lib/genui/open-external', () => ({
  openExternal: mocks.openExternal,
  isAllowedBillingUrl: (url: string) =>
    /^https:\/\/(checkout|billing)\.stripe\.com\//.test(url),
}));
vi.mock('sonner', () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

// Imported after the mocks above.
import { ZylaraAiTab } from '@/components/zylara/ZylaraAiTab';
import { chooseSelectOption } from '@/components/ui/select.testing';
import { i18n, setLanguage } from '@/lib/i18n';
import { useAppStore } from '@/lib/store/appStore';
import { useZylaraAiStore } from '@/lib/store/zylaraAiStore';

function model(id: string, name: string): ModelInfo {
  return {
    id,
    name,
    family: id.startsWith('claude') ? 'claude' : 'gpt',
    protocols: [id.startsWith('claude') ? 'anthropic' : 'openai-responses'],
    reasoning: true,
    reasoningOptions: [{ type: 'effort', values: ['low', 'high'] }],
    attachment: false,
    modalities: { input: ['text'], output: ['text'] },
    contextWindow: 200_000,
    maxOutput: 16_000,
    cost: { input: 3, output: 15 },
    openWeights: false,
    tags: [],
    status: 'stable',
  };
}

const provider: ProviderInfo = {
  id: 'zylara-ai',
  name: 'ZylaraAI',
  shortName: 'ZylaraAI',
  description: 'Native Zylara provider',
  baseUrl: 'https://api.zylara.dev',
  consoleUrl: 'https://zylara.dev',
  endpoints: {
    'openai-responses': '/v1/responses',
    anthropic: '/v1/messages',
    models: '/v1/models',
  },
  authEnv: 'ZYLARA_API_KEY',
  defaultModelId: 'claude-test',
  models: [model('claude-test', 'Claude Test'), model('gpt-test', 'GPT Test')],
  notes: [],
};

const signedOut: ZylaraAuthStatus = {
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

const signedIn: ZylaraAuthStatus = {
  ...signedOut,
  state: 'signed-in',
  account: { email: 'user@example.com', name: 'User' },
  hasRefreshToken: true,
  apiKeyConfigured: true,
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
  apiKeyConfigured: true,
  billingConfigured: true,
};

const catalog: ZylaraBillingCatalog = {
  currency: 'usd',
  creditValueMicroUsd: 930,
  packs: [
    { id: 'credits-10', name: '8,000 ZylaraAI credits', amountCents: 1000, credits: 8000 },
    { id: 'credits-25', name: '20,500 ZylaraAI credits', amountCents: 2500, credits: 20500 },
  ],
  plans: [
    {
      id: 'monthly-10',
      name: '8,000 ZylaraAI credits per month',
      amountCents: 1000,
      credits: 8000,
      interval: 'month',
    },
    {
      id: 'monthly-25',
      name: '20,500 ZylaraAI credits per month',
      amountCents: 2500,
      credits: 20500,
      interval: 'month',
    },
    {
      id: 'annual-10',
      name: '8,000 ZylaraAI credits per month — annual billing',
      amountCents: 10800,
      credits: 8000,
      interval: 'year',
    },
  ],
};

const summary: ZylaraUsageSummary = {
  totals: {
    requests: 1,
    failedRequests: 0,
    inputTokens: 80,
    cacheReadTokens: 20,
    cacheWriteTokens: 0,
    outputTokens: 10,
    costMicroCredits: 200,
  },
  groups: [
    {
      key: '2026-12-23',
      requests: 1,
      failedRequests: 0,
      inputTokens: 80,
      cacheReadTokens: 20,
      cacheWriteTokens: 0,
      outputTokens: 10,
      costMicroCredits: 200,
    },
  ],
  groupBy: 'day',
};

const usage: ZylaraUsagePage = {
  items: [
    {
      id: 'usage-1',
      requestId: 'req-1',
      modelId: 'gpt-test',
      upstreamProvider: 'openai',
      protocol: 'openai-responses',
      status: 'completed',
      inputTokens: 80,
      cacheReadTokens: 20,
      cacheWriteTokens: 0,
      outputTokens: 10,
      costMicroCredits: 200,
      usageEstimated: false,
      createdAt: '2026-12-23T12:00:00Z',
    },
  ],
  nextCursor: null,
};

function resetZylaraStore() {
  useZylaraAiStore.setState({
    status: null,
    statusLoading: false,
    overview: null,
    overviewLoading: false,
    catalog: null,
    catalogLoading: false,
    apiKeys: [],
    keysLoading: false,
    ledger: [],
    ledgerCursor: null,
    ledgerLoading: false,
    usage: [],
    usageCursor: null,
    usageSummary: null,
    usageLoading: false,
    loginPending: false,
    loginChallenge: null,
    busyAction: null,
    error: null,
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  await setLanguage('en', { persist: false });
  resetZylaraStore();
  useAppStore.setState({
    providers: [provider],
    settings: {
      ...useAppStore.getState().settings,
      locale: 'en',
      zylaraAiDisabledModels: [],
    },
    selection: {
      providerId: 'zylara-ai',
      modelId: 'gpt-test',
      reasoning: { mode: 'effort', effort: 'high' },
    },
    saveSettings: mocks.saveSettings as never,
    refreshProviderModels: mocks.refreshProviderModels as never,
    setProviderKey: mocks.setProviderKey as never,
    validateProvider: mocks.validateProvider as never,
  });

  mocks.authStatus.mockResolvedValue(signedIn);
  mocks.overview.mockResolvedValue(overview);
  mocks.billingCatalog.mockResolvedValue(catalog);
  mocks.apiKeysList.mockResolvedValue({
    items: [
      {
        id: 'key-1',
        name: 'Zylara Desktop',
        keyPrefix: 'abcdef123456',
        lastFour: 'wxyz',
        scopes: ['inference'],
        createdAt: '2026-12-20T10:00:00Z',
        lastUsedAt: null,
      },
    ],
  });
  mocks.creditsLedger.mockResolvedValue({
    items: [
      {
        id: 1,
        kind: 'purchase',
        amountMicroCredits: 8_000_000_000,
        balanceAfterMicroCredits: 8_000_000_000,
        createdAt: '2026-12-20T10:00:00Z',
      },
    ],
    nextCursor: null,
  });
  mocks.usageSummary.mockResolvedValue(summary);
  mocks.usage.mockResolvedValue(usage);
  mocks.saveSettings.mockResolvedValue(undefined);
  mocks.refreshProviderModels.mockResolvedValue([provider]);
  mocks.setProviderKey.mockResolvedValue(undefined);
  mocks.validateProvider.mockResolvedValue({ providerId: 'zylara-ai', ok: true, models: 2 });
  mocks.createCheckout.mockResolvedValue({
    mode: 'payment',
    purchaseId: 'p-1',
    sessionId: 'cs_test_1',
    url: 'https://checkout.stripe.com/cs_test_1',
    packId: 'credits-10',
    amountCents: 1000,
    credits: 8_000,
    currency: 'usd',
  });
  mocks.billingPortal.mockResolvedValue({
    url: 'https://billing.stripe.com/portal',
  });
  mocks.setQuota.mockResolvedValue({
    ...overview,
    quota: {
      ...overview.quota,
      monthlyLimitMicroCredits: 25_000_000_000,
      monthlyRemainingMicroCredits: 24_999_999_800,
    },
  });
});

afterEach(async () => {
  cleanup();
  await setLanguage('pt-BR', { persist: false });
});

describe('ZylaraAiTab', () => {
  it('signs in through the loopback flow and shows the account balance', async () => {
    mocks.authStatus
      .mockResolvedValueOnce(signedOut)
      .mockResolvedValue(signedIn);
    mocks.loginStart.mockResolvedValue({
      attemptId: 'attempt-1',
      authUrl: 'https://zylara.dev/oauth/authorize?state=s',
      expiresAt: 1_900_000_000_000,
      browserOpened: true,
    });
    mocks.loginWait.mockResolvedValue(signedIn);

    render(<ZylaraAiTab />);

    const loginButton = await screen.findByRole('button', { name: 'Sign in to ZylaraAI' });
    expect(screen.getAllByText(i18n.t('settings:zylaraAi.account.title')).length).toBeGreaterThan(0);
    fireEvent.click(loginButton);

    await waitFor(() => expect(mocks.loginWait).toHaveBeenCalledWith('attempt-1'));
    await waitFor(() => expect(mocks.overview).toHaveBeenCalled());
    await waitFor(() => expect(screen.getAllByText('user@example.com').length).toBeGreaterThan(0));
    expect(screen.getAllByText('8,000').length).toBeGreaterThan(0);
    expect(mocks.loginStart).toHaveBeenCalledTimes(1);
  });

  it('shows the app logo in the ZylaraAI heading', async () => {
    render(<ZylaraAiTab />);

    const heading = await screen.findByRole('heading', {
      name: i18n.t('settings:zylaraAi.title'),
      level: 2,
    });
    expect(heading.querySelector('img')?.getAttribute('src')).toBe('/brand/zylara-mark.svg');
  });

  it('opens Stripe Checkout for a one-time credit pack in the system browser', async () => {
    render(<ZylaraAiTab />);
    await screen.findAllByText('8,000');

    const buyButtons = await screen.findAllByRole('button', { name: 'Buy' });
    fireEvent.click(buyButtons[0]);

    await waitFor(() => expect(mocks.createCheckout).toHaveBeenCalledWith({ packId: 'credits-10' }));
    await waitFor(() =>
      expect(mocks.openExternal).toHaveBeenCalledWith('https://checkout.stripe.com/cs_test_1'),
    );
    expect(mocks.toastSuccess).toHaveBeenCalled();
  });

  it('opens Stripe Checkout for a monthly credit plan', async () => {
    mocks.createCheckout.mockResolvedValueOnce({
      mode: 'subscription',
      sessionId: 'cs_sub_1',
      url: 'https://checkout.stripe.com/cs_sub_1',
      planId: 'monthly-10',
      amountCents: 1000,
      credits: 8_000,
      currency: 'usd',
    });
    render(<ZylaraAiTab />);
    await screen.findAllByText('8,000');

    const subscribeButtons = await screen.findAllByRole('button', { name: 'Subscribe' });
    fireEvent.click(subscribeButtons[0]);

    await waitFor(() => expect(mocks.createCheckout).toHaveBeenCalledWith({ planId: 'monthly-10' }));
    await waitFor(() =>
      expect(mocks.openExternal).toHaveBeenCalledWith('https://checkout.stripe.com/cs_sub_1'),
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      i18n.t('settings:zylaraAi.credits.subscriptionCheckoutOpened'),
    );
  });

  it('shows an active monthly plan and opens the billing portal to manage it', async () => {
    mocks.overview.mockResolvedValue({
      ...overview,
      subscription: {
        planId: 'monthly-10',
        status: 'active',
        currentPeriodEnd: '2027-01-20T00:00:00Z',
        cancelAtPeriodEnd: false,
      },
    });
    render(<ZylaraAiTab />);
    expect(await screen.findByText('Active plan')).toBeTruthy();
    expect(
      screen.getByText(/8,000 credits per month · \$10 \/ month · Active/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Manage subscription' }));
    await waitFor(() =>
      expect(mocks.openExternal).toHaveBeenCalledWith('https://billing.stripe.com/portal'),
    );
  });

  it('defaults to monthly plans and switches to the annual discounted plan', async () => {
    render(<ZylaraAiTab />);
    await screen.findAllByText('8,000');

    expect(screen.getByRole('tab', { name: 'Monthly' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /Annual/ }).getAttribute('aria-selected')).toBe('false');
    expect(screen.queryByText('$9 / month · billed $108/year')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: /Annual/ }));
    expect(await screen.findByText('$9 / month · billed $108/year')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Annual/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: /Annual/ }).textContent).toContain('-10%');

    const subscribeButtons = screen.getAllByRole('button', { name: 'Subscribe' });
    fireEvent.click(subscribeButtons[0]);
    await waitFor(() => expect(mocks.createCheckout).toHaveBeenCalledWith({ planId: 'annual-10' }));
  });

  it('shows an active annual plan at its monthly-equivalent price', async () => {
    mocks.overview.mockResolvedValueOnce({
      ...overview,
      subscription: {
        planId: 'annual-10',
        status: 'active',
        currentPeriodEnd: '2027-01-20T00:00:00Z',
        cancelAtPeriodEnd: false,
      },
    });
    render(<ZylaraAiTab />);
    expect(await screen.findByText('Active plan')).toBeTruthy();
    expect(
      screen.getByText(/8,000 credits per month · \$9 \/ month billed annually · Active/),
    ).toBeTruthy();
  });

  it('shows the team owner pool and seats for the Business plan', async () => {
    const businessPlan = {
      id: 'business-149',
      name: 'Business — 120,000 ZylaraAI credits per month',
      amountCents: 14_900,
      credits: 120_000,
      interval: 'month',
      maxMembers: 10,
    };
    mocks.billingCatalog.mockResolvedValueOnce({
      ...catalog,
      plans: [...catalog.plans, businessPlan],
    });
    mocks.overview.mockResolvedValueOnce({
      ...overview,
      credits: {
        ...overview.credits,
        balanceMicroCredits: 120_000_000_000,
        availableMicroCredits: 120_000_000_000,
      },
      team: {
        id: 'team-1',
        name: 'Acme',
        role: 'owner',
        planId: 'business-149',
        maxMembers: 10,
        seatsUsed: 3,
        active: true,
        subscriptionStatus: 'active',
        currentPeriodEnd: '2027-01-20T00:00:00Z',
        cancelAtPeriodEnd: false,
      },
      subscription: {
        planId: 'business-149',
        status: 'active',
        currentPeriodEnd: '2027-01-20T00:00:00Z',
        cancelAtPeriodEnd: false,
      },
    });
    render(<ZylaraAiTab />);
    expect(await screen.findByText('Team Acme · 3 of 10 seats used')).toBeTruthy();
    expect(
      screen.getByText(/120,000 credits per month · \$149 \/ month · up to 10 people · Active/),
    ).toBeTruthy();
  });

  it('shows the shared team pool to a member without billing or quota editing', async () => {
    mocks.overview.mockResolvedValueOnce({
      ...overview,
      credits: {
        ...overview.credits,
        balanceMicroCredits: 119_000_000_000,
        availableMicroCredits: 119_000_000_000,
      },
      quota: {
        ...overview.quota,
        monthlyLimitMicroCredits: 100_000_000,
        monthlySpentMicroCredits: 1_000_000,
        monthlyRemainingMicroCredits: 99_000_000,
      },
      team: {
        id: 'team-1',
        name: 'Acme',
        role: 'member',
        planId: 'business-149',
        maxMembers: 10,
        seatsUsed: 3,
        active: true,
        subscriptionStatus: 'active',
        currentPeriodEnd: '2027-01-20T00:00:00Z',
        cancelAtPeriodEnd: false,
        memberStatus: 'active',
        monthlyLimitMicroCredits: 100_000_000,
        monthlySpentMicroCredits: 1_000_000,
        monthlyRemainingMicroCredits: 99_000_000,
      },
      subscription: null,
    });
    render(<ZylaraAiTab />);
    expect(await screen.findByText('Using the shared pool of team Acme')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Billing portal' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Buy' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Subscribe' })).toBeNull();
    expect(screen.queryByLabelText('Monthly usage limit (credits)')).toBeNull();
    expect(
      screen.getByText(/You use the team's shared pool\./),
    ).toBeTruthy();
    expect(
      screen.getByText(/Your monthly limit is set by the team owner\./),
    ).toBeTruthy();
  });

  it('saves the monthly credit limit and low-quota threshold in credits', async () => {
    render(<ZylaraAiTab />);
    const monthly = await screen.findByLabelText('Monthly usage limit (credits)');
    const threshold = screen.getByLabelText('Low-quota alert threshold (credits)');
    expect((threshold as HTMLInputElement).value).toBe('1000');

    fireEvent.change(monthly, { target: { value: '25000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save limit' }));

    await waitFor(() =>
      expect(mocks.setQuota).toHaveBeenCalledWith({
        monthlyLimitMicroCredits: 25_000_000_000,
        lowBalanceThresholdMicroCredits: 1_000_000_000,
      }),
    );
    expect(mocks.toastSuccess).toHaveBeenCalled();
  });

  it('rejects an invalid quota amount without calling the backend', async () => {
    render(<ZylaraAiTab />);
    const monthly = await screen.findByLabelText('Monthly usage limit (credits)');
    fireEvent.change(monthly, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save limit' }));

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        i18n.t('settings:zylaraAi.quota.invalid'),
      ),
    );
    expect(mocks.setQuota).not.toHaveBeenCalled();
  });

  it('opens the full model list in a modal instead of rendering it inline', async () => {
    render(<ZylaraAiTab />);

    expect(
      screen.queryByRole('switch', { name: 'Show Claude Test in the model picker' }),
    ).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'View all models' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('All models')).toBeTruthy();
    expect(within(dialog).getByText('Claude Test')).toBeTruthy();
    expect(within(dialog).getByText('GPT Test')).toBeTruthy();
    expect(within(dialog).getByText('2 of 2 models active in the picker')).toBeTruthy();

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Search models' }), {
      target: { value: 'gpt' },
    });
    expect(within(dialog).queryByText('Claude Test')).toBeNull();
    expect(within(dialog).getByText('GPT Test')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Refresh models' }));
    await waitFor(() => expect(mocks.refreshProviderModels).toHaveBeenCalledWith('zylara-ai'));
  });

  it('toggles a model in the picker and hides it through settings', async () => {
    render(<ZylaraAiTab />);
    fireEvent.click(screen.getByRole('button', { name: 'View all models' }));
    const claudeSwitch = await screen.findByRole('switch', {
      name: 'Show Claude Test in the model picker',
    });
    expect(claudeSwitch.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(claudeSwitch);
    await waitFor(() =>
      expect(mocks.saveSettings).toHaveBeenCalledWith({ zylaraAiDisabledModels: ['claude-test'] }),
    );

    // The current conversation model is also configurable here (only the
    // picker keeps it visible while it is disabled).
    const currentSwitch = screen.getByRole('switch', {
      name: 'Show GPT Test in the model picker',
    });
    fireEvent.click(currentSwitch);
    await waitFor(() =>
      expect(mocks.saveSettings).toHaveBeenLastCalledWith({
        zylaraAiDisabledModels: ['gpt-test'],
      }),
    );
  });

  it('reflects disabled models and re-enables them from the settings list', async () => {
    useAppStore.setState({
      settings: {
        ...useAppStore.getState().settings,
        zylaraAiDisabledModels: ['claude-test'],
      },
    });
    render(<ZylaraAiTab />);
    expect(screen.getByText('1 of 2 models active in the picker')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'View all models' }));
    const dialog = await screen.findByRole('dialog');
    const claudeSwitch = await within(dialog).findByRole('switch', {
      name: 'Show Claude Test in the model picker',
    });
    expect(claudeSwitch.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(claudeSwitch);
    await waitFor(() =>
      expect(mocks.saveSettings).toHaveBeenCalledWith({ zylaraAiDisabledModels: [] }),
    );
  });

  it('enables all models from the modal footer', async () => {
    useAppStore.setState({
      settings: {
        ...useAppStore.getState().settings,
        zylaraAiDisabledModels: ['claude-test'],
      },
    });
    render(<ZylaraAiTab />);

    fireEvent.click(screen.getByRole('button', { name: 'View all models' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enable all' }));

    await waitFor(() =>
      expect(mocks.saveSettings).toHaveBeenCalledWith({ zylaraAiDisabledModels: [] }),
    );
  });

  it('opens the Stripe Billing Portal from the credits section', async () => {
    render(<ZylaraAiTab />);
    await screen.findAllByText('8,000');
    fireEvent.click(screen.getByRole('button', { name: 'Billing portal' }));

    await waitFor(() =>
      expect(mocks.openExternal).toHaveBeenCalledWith('https://billing.stripe.com/portal'),
    );
  });

  it('applies usage filters and renders the cost summary, chart and table', async () => {
    render(<ZylaraAiTab />);
    await waitFor(() => expect(mocks.usage).toHaveBeenCalled());
    await screen.findAllByText('0.0002');

    const user = userEvent.setup();
    await chooseSelectOption(
      user,
      screen.getByRole('combobox', { name: 'Upstream provider' }),
      'OpenAI',
    );
    await chooseSelectOption(user, screen.getByRole('combobox', { name: 'Status' }), 'Completed');

    await waitFor(() =>
      expect(mocks.usage).toHaveBeenLastCalledWith(
        expect.objectContaining({ provider: 'openai', status: 'completed', limit: 20 }),
      ),
    );
    expect(mocks.usageSummary).toHaveBeenLastCalledWith(
      expect.objectContaining({ provider: 'openai', status: 'completed', groupBy: 'day' }),
    );
    expect(screen.getByRole('img', { name: /Bar chart of daily credit usage/i })).toBeTruthy();
    expect(screen.getAllByText('0.0002').length).toBeGreaterThan(0);
  });

  it('creates an API key for the device and refreshes the provider models', async () => {
    mocks.apiKeysCreate.mockResolvedValue({
      key: {
        id: 'key-2',
        name: 'Zylara Desktop',
        keyPrefix: 'a1b2c3d4e5f6',
        lastFour: '1234',
        scopes: ['inference'],
        createdAt: '2026-12-23T12:00:00Z',
      },
      saved: true,
    });
    render(<ZylaraAiTab />);
    await screen.findAllByText('8,000');

    fireEvent.click(screen.getByRole('button', { name: 'Create API key' }));

    await waitFor(() =>
      expect(mocks.apiKeysCreate).toHaveBeenCalledWith({ name: 'Zylara Desktop' }),
    );
    await waitFor(() => expect(mocks.refreshProviderModels).toHaveBeenCalledWith('zylara-ai'));
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      i18n.t('settings:zylaraAi.keys.created'),
    );
  });

  it('saves and validates a pasted API key', async () => {
    render(<ZylaraAiTab />);
    const input = await screen.findByLabelText('Paste your API key');
    fireEvent.change(input, { target: { value: 'zyl_sk_abcdef123456_secretsecretsecret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));

    await waitFor(() =>
      expect(mocks.setProviderKey).toHaveBeenCalledWith(
        'zylara-ai',
        'zyl_sk_abcdef123456_secretsecretsecret',
      ),
    );
    await waitFor(() => expect(mocks.validateProvider).toHaveBeenCalledWith('zylara-ai'));
    expect(mocks.toastSuccess).toHaveBeenCalledWith(i18n.t('settings:zylaraAi.keys.saved'));
  });
});
