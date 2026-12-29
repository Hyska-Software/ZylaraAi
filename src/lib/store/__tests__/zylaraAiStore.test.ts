import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ZylaraAuthStatus,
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

// Imported after the mock above.
import { useZylaraAiStore } from '@/lib/store/zylaraAiStore';
import { useAppStore } from '@/lib/store/appStore';

const signedInStatus: ZylaraAuthStatus = {
  state: 'signed-in',
  account: { email: 'user@example.com', name: 'User' },
  accessExpiresAt: 1_900_000_000_000,
  hasRefreshToken: true,
  apiKeyConfigured: false,
  webBaseUrl: 'https://zylara.dev',
  apiBaseUrl: 'https://api.zylara.dev',
  billingUrl: 'https://zylara.dev/billing',
  apiKeysUrl: 'https://zylara.dev/api-keys',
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

const usageSummary: ZylaraUsageSummary = {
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

const usagePage: ZylaraUsagePage = {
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
  nextCursor: 'cursor-1',
};

const refreshModels = vi.fn(async () => []);

function resetStore() {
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

beforeEach(() => {
  vi.clearAllMocks();
  resetStore();
  useAppStore.setState({ refreshProviderModels: refreshModels });
  mocks.authStatus.mockResolvedValue(signedInStatus);
  mocks.overview.mockResolvedValue(overview);
  mocks.billingCatalog.mockResolvedValue({
    currency: 'usd',
    creditValueMicroUsd: 930,
    packs: [
      {
        id: 'credits-10',
        name: '8,000 ZylaraAI credits',
        amountCents: 1000,
        credits: 8_000,
      },
    ],
    plans: [
      {
        id: 'monthly-10',
        name: '8,000 ZylaraAI credits per month',
        amountCents: 1000,
        credits: 8_000,
        interval: 'month',
      },
    ],
  });
  mocks.apiKeysList.mockResolvedValue({ items: [] });
  mocks.creditsLedger.mockResolvedValue({
    items: [
      {
        id: 1,
        kind: 'purchase',
        amountMicroCredits: 8_000_000_000,
        balanceAfterMicroCredits: 8_000_000_000,
        createdAt: '2026-12-23T10:00:00Z',
      },
    ],
    nextCursor: null,
  });
  mocks.usageSummary.mockResolvedValue(usageSummary);
  mocks.usage.mockResolvedValue(usagePage);
});

describe('useZylaraAiStore', () => {
  it('loads the signed-in overview, catalog, keys and ledger on init', async () => {
    await useZylaraAiStore.getState().init();
    const state = useZylaraAiStore.getState();
    expect(mocks.authStatus).toHaveBeenCalledTimes(1);
    expect(mocks.overview).toHaveBeenCalledTimes(1);
    expect(mocks.billingCatalog).toHaveBeenCalledTimes(1);
    expect(mocks.apiKeysList).toHaveBeenCalledTimes(1);
    expect(mocks.creditsLedger).toHaveBeenCalledWith(null, 20);
    expect(state.status?.state).toBe('signed-in');
    expect(state.overview?.credits.balanceMicroCredits).toBe(8_000_000_000);
    expect(state.catalog?.packs).toHaveLength(1);
    expect(state.catalog?.plans).toHaveLength(1);
    expect(state.ledger[0]?.kind).toBe('purchase');
  });

  it('bootstraps the shell with status + overview once and then stays idle', async () => {
    await useZylaraAiStore.getState().bootstrap();
    expect(mocks.authStatus).toHaveBeenCalledTimes(1);
    expect(mocks.overview).toHaveBeenCalledTimes(1);
    expect(mocks.billingCatalog).not.toHaveBeenCalled();
    expect(mocks.creditsLedger).not.toHaveBeenCalled();
    expect(useZylaraAiStore.getState().status?.state).toBe('signed-in');
    expect(useZylaraAiStore.getState().overview?.credits.availableMicroCredits).toBe(
      8_000_000_000,
    );

    await useZylaraAiStore.getState().bootstrap();
    expect(mocks.authStatus).toHaveBeenCalledTimes(1);
    expect(mocks.overview).toHaveBeenCalledTimes(1);
  });

  it('bootstrap only refreshes the status when signed out', async () => {
    mocks.authStatus.mockResolvedValue({
      ...signedInStatus,
      state: 'signed-out',
      account: null,
      hasRefreshToken: false,
    });
    await useZylaraAiStore.getState().bootstrap();
    expect(mocks.authStatus).toHaveBeenCalledTimes(1);
    expect(mocks.overview).not.toHaveBeenCalled();
    expect(useZylaraAiStore.getState().overview).toBeNull();
  });

  it('does not call account endpoints when signed out', async () => {
    mocks.authStatus.mockResolvedValue({ ...signedInStatus, state: 'signed-out', hasRefreshToken: false });
    await useZylaraAiStore.getState().init();
    expect(mocks.overview).not.toHaveBeenCalled();
    expect(mocks.billingCatalog).not.toHaveBeenCalled();
    expect(mocks.usage).not.toHaveBeenCalled();
    expect(useZylaraAiStore.getState().overview).toBeNull();
  });

  it('starts login, waits for the loopback flow and loads the account data', async () => {
    mocks.authStatus.mockResolvedValue({ ...signedInStatus, state: 'signed-out', hasRefreshToken: false });
    const challenge = {
      attemptId: 'attempt-1',
      authUrl: 'https://zylara.dev/oauth/authorize?state=s',
      expiresAt: 1_900_000_000_000,
      browserOpened: true,
    };
    mocks.loginStart.mockResolvedValue(challenge);
    mocks.loginWait.mockResolvedValue(signedInStatus);

    const result = await useZylaraAiStore.getState().startLogin();

    expect(result).toEqual(challenge);
    expect(mocks.loginWait).toHaveBeenCalledWith('attempt-1');
    expect(mocks.overview).toHaveBeenCalled();
    expect(useZylaraAiStore.getState().status?.state).toBe('signed-in');
    expect(useZylaraAiStore.getState().loginPending).toBe(false);
    expect(useZylaraAiStore.getState().loginChallenge).toBeNull();
  });

  it('clear error when the user cancels login (no scary banner)', async () => {
    mocks.loginStart.mockResolvedValue({
      attemptId: 'attempt-1',
      authUrl: 'https://zylara.dev/oauth/authorize',
      expiresAt: 1,
      browserOpened: true,
    });
    mocks.loginWait.mockRejectedValue(new Error('Login ZylaraAI cancelado.'));
    await useZylaraAiStore.getState().startLogin();
    expect(useZylaraAiStore.getState().loginPending).toBe(false);
    expect(useZylaraAiStore.getState().error).toBeNull();
  });

  it('creates an API key, marks it configured and refreshes provider models', async () => {
    await useZylaraAiStore.getState().init();
    mocks.apiKeysCreate.mockResolvedValue({
      key: {
        id: 'key-1',
        name: 'Zylara Desktop',
        keyPrefix: 'abcdef123456',
        lastFour: 'wxyz',
        scopes: ['inference'],
        createdAt: '2026-12-23T12:00:00Z',
      },
      saved: true,
    });
    mocks.apiKeysList.mockResolvedValue({
      items: [
        {
          id: 'key-1',
          name: 'Zylara Desktop',
          keyPrefix: 'abcdef123456',
          lastFour: 'wxyz',
          scopes: ['inference'],
          createdAt: '2026-12-23T12:00:00Z',
        },
      ],
    });
    const ok = await useZylaraAiStore.getState().createApiKey('Zylara Desktop');
    expect(ok).toBe(true);
    expect(mocks.apiKeysCreate).toHaveBeenCalledWith({ name: 'Zylara Desktop' });
    expect(refreshModels).toHaveBeenCalledWith('zylara-ai');
    expect(useZylaraAiStore.getState().status?.apiKeyConfigured).toBe(true);
    expect(useZylaraAiStore.getState().apiKeys).toHaveLength(1);
  });

  it('saves the quota and stores the returned overview', async () => {
    await useZylaraAiStore.getState().init();
    const updated: ZylaraOverview = {
      ...overview,
      quota: {
        ...overview.quota,
        monthlyLimitMicroCredits: 25_000_000_000,
        monthlyRemainingMicroCredits: 25_000_000_000 - 200,
      },
    };
    mocks.setQuota.mockResolvedValue(updated);
    const ok = await useZylaraAiStore.getState().saveQuota(25_000_000_000, 1_000_000_000);
    expect(ok).toBe(true);
    expect(mocks.setQuota).toHaveBeenCalledWith({
      monthlyLimitMicroCredits: 25_000_000_000,
      lowBalanceThresholdMicroCredits: 1_000_000_000,
    });
    expect(useZylaraAiStore.getState().overview?.quota.monthlyLimitMicroCredits).toBe(
      25_000_000_000,
    );
  });

  it('loads usage with filters and appends the next page using the cursor', async () => {
    await useZylaraAiStore.getState().init();
    await useZylaraAiStore.getState().loadUsage({
      from: '2026-11-23T12:00:00.000Z',
      model: 'gpt-test',
      provider: 'openai',
      status: 'completed',
      limit: 20,
    });
    expect(mocks.usageSummary).toHaveBeenCalledWith(
      expect.objectContaining({ groupBy: 'day', model: 'gpt-test', provider: 'openai' }),
    );
    expect(mocks.usage).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gpt-test', limit: 20 }),
    );
    expect(useZylaraAiStore.getState().usage).toHaveLength(1);
    expect(useZylaraAiStore.getState().usageCursor).toBe('cursor-1');

    const secondItem = { ...usagePage.items[0], id: 'usage-2', requestId: 'req-2' };
    mocks.usage.mockResolvedValueOnce({ items: [secondItem], nextCursor: null });
    await useZylaraAiStore.getState().loadUsage(
      { model: 'gpt-test', limit: 20 },
      { append: true },
    );
    expect(mocks.usage).toHaveBeenLastCalledWith(
      expect.objectContaining({ model: 'gpt-test', cursor: 'cursor-1' }),
    );
    expect(useZylaraAiStore.getState().usage.map((item) => item.id)).toEqual([
      'usage-1',
      'usage-2',
    ]);
    expect(useZylaraAiStore.getState().usageCursor).toBeNull();
  });

  it('buyPack returns the checkout payload and surfaces errors', async () => {
    const checkout = {
      mode: 'payment',
      purchaseId: 'p-1',
      sessionId: 'cs_1',
      url: 'https://checkout.stripe.test/cs_1',
      packId: 'credits-10',
      amountCents: 1000,
      credits: 8_000,
      currency: 'usd',
    };
    mocks.createCheckout.mockResolvedValue(checkout);
    const result = await useZylaraAiStore.getState().buyPack('credits-10');
    expect(result).toEqual(checkout);
    expect(mocks.createCheckout).toHaveBeenCalledWith({ packId: 'credits-10' });
    expect(useZylaraAiStore.getState().busyAction).toBeNull();

    mocks.createCheckout.mockRejectedValueOnce(new Error('billing offline'));
    const failed = await useZylaraAiStore.getState().buyPack('credits-10');
    expect(failed).toBeNull();
    expect(useZylaraAiStore.getState().error).toBe('billing offline');
  });

  it('subscribePlan starts a monthly plan checkout', async () => {
    const checkout = {
      mode: 'subscription',
      sessionId: 'cs_sub_1',
      url: 'https://checkout.stripe.test/cs_sub_1',
      planId: 'monthly-10',
      amountCents: 1000,
      credits: 8_000,
      currency: 'usd',
    };
    mocks.createCheckout.mockResolvedValue(checkout);
    const result = await useZylaraAiStore.getState().subscribePlan('monthly-10');
    expect(result).toEqual(checkout);
    expect(mocks.createCheckout).toHaveBeenCalledWith({ planId: 'monthly-10' });
    expect(useZylaraAiStore.getState().busyAction).toBeNull();
  });

  it('openBillingPortal returns the hosted URL and surfaces errors', async () => {
    mocks.billingPortal.mockResolvedValue({ url: 'https://billing.stripe.test/portal' });
    const result = await useZylaraAiStore.getState().openBillingPortal();
    expect(result).toEqual({ url: 'https://billing.stripe.test/portal' });
    expect(mocks.billingPortal).toHaveBeenCalledTimes(1);
    expect(useZylaraAiStore.getState().busyAction).toBeNull();

    mocks.billingPortal.mockRejectedValueOnce(new Error('no billing customer'));
    const failed = await useZylaraAiStore.getState().openBillingPortal();
    expect(failed).toBeNull();
    expect(useZylaraAiStore.getState().error).toBe('no billing customer');
    expect(useZylaraAiStore.getState().busyAction).toBeNull();
  });

  it('signOut clears account data', async () => {
    await useZylaraAiStore.getState().init();
    mocks.signOut.mockResolvedValue({ ...signedInStatus, state: 'signed-out', hasRefreshToken: false, account: null });
    await useZylaraAiStore.getState().signOut();
    expect(useZylaraAiStore.getState().status?.state).toBe('signed-out');
    expect(useZylaraAiStore.getState().overview).toBeNull();
    expect(useZylaraAiStore.getState().ledger).toEqual([]);
  });
});
