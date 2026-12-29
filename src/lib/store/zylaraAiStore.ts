/**
 * Zustand store for the native ZylaraAI account area. All calls go through the
 * Tauri backend (`api.zylara*`); no token or API key secret is handled here.
 */

import { create } from 'zustand';
import { api } from '@/lib/api';
import type {
  ZylaraApiKey,
  ZylaraAuthStatus,
  ZylaraBillingCatalog,
  ZylaraCheckoutResponse,
  ZylaraLedgerItem,
  ZylaraLoginChallenge,
  ZylaraOverview,
  ZylaraPortalResponse,
  ZylaraUsageItem,
  ZylaraUsageParams,
  ZylaraUsageSummary,
} from '@/lib/types';
import { ZYLARA_PROVIDER_ID } from '@/lib/zylaraAi';
import { useAppStore } from './appStore';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isCancelled(message: string): boolean {
  return /cancelad/i.test(message);
}

export interface ZylaraAiState {
  status: ZylaraAuthStatus | null;
  statusLoading: boolean;
  overview: ZylaraOverview | null;
  overviewLoading: boolean;
  catalog: ZylaraBillingCatalog | null;
  catalogLoading: boolean;
  apiKeys: ZylaraApiKey[];
  keysLoading: boolean;
  ledger: ZylaraLedgerItem[];
  ledgerCursor: string | null;
  ledgerLoading: boolean;
  usage: ZylaraUsageItem[];
  usageCursor: string | null;
  usageSummary: ZylaraUsageSummary | null;
  usageLoading: boolean;
  loginPending: boolean;
  loginChallenge: ZylaraLoginChallenge | null;
  /** Action id currently in flight (`signOut`, `createKey`, `quota`, …). */
  busyAction: string | null;
  error: string | null;

  init: () => Promise<void>;
  /**
   * Lightweight shell bootstrap: loads the auth status once and, when signed
   * in, the account overview. No-op once both are available, so always-mounted
   * chrome (the compact rail) can call it on mount.
   */
  bootstrap: () => Promise<void>;
  refreshStatus: () => Promise<ZylaraAuthStatus | null>;
  refreshOverview: () => Promise<void>;
  startLogin: () => Promise<ZylaraLoginChallenge | null>;
  cancelLogin: () => Promise<void>;
  signOut: () => Promise<void>;
  loadCatalog: () => Promise<void>;
  buyPack: (packId: string) => Promise<ZylaraCheckoutResponse | null>;
  subscribePlan: (planId: string) => Promise<ZylaraCheckoutResponse | null>;
  openBillingPortal: () => Promise<ZylaraPortalResponse | null>;
  saveQuota: (
    monthlyLimitMicroCredits: number | null,
    lowBalanceThresholdMicroCredits: number | null,
  ) => Promise<boolean>;
  loadApiKeys: () => Promise<void>;
  createApiKey: (name?: string) => Promise<boolean>;
  revokeApiKey: (keyId: string) => Promise<void>;
  loadLedger: (reset?: boolean) => Promise<void>;
  loadUsage: (
    params: ZylaraUsageParams,
    options?: { append?: boolean },
  ) => Promise<void>;
  clearError: () => void;
}

function signedIn(status: ZylaraAuthStatus | null): boolean {
  return status?.state === 'signed-in';
}

export const useZylaraAiStore = create<ZylaraAiState>()((set, get) => ({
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

  clearError: () => set({ error: null }),

  refreshStatus: async () => {
    set({ statusLoading: true });
    try {
      const status = await api.zylaraAuthStatus();
      set({ status, statusLoading: false });
      return status;
    } catch (error) {
      set({ statusLoading: false, error: errorMessage(error) });
      return null;
    }
  },

  init: async () => {
    const status = await get().refreshStatus();
    if (!signedIn(status)) {
      set({
        overview: null,
        catalog: null,
        apiKeys: [],
        ledger: [],
        ledgerCursor: null,
        usage: [],
        usageCursor: null,
        usageSummary: null,
      });
      return;
    }
    await Promise.all([
      get().refreshOverview(),
      get().loadCatalog(),
      get().loadApiKeys(),
      get().loadLedger(true),
    ]);
  },

  bootstrap: async () => {
    if (get().statusLoading) return;
    const status = get().status ?? (await get().refreshStatus());
    if (!signedIn(status)) return;
    if (!get().overview && !get().overviewLoading) await get().refreshOverview();
  },

  refreshOverview: async () => {
    if (!signedIn(get().status)) return;
    set({ overviewLoading: true });
    try {
      const overview = await api.zylaraOverview();
      set({ overview, overviewLoading: false });
    } catch (error) {
      set({ overviewLoading: false, error: errorMessage(error) });
    }
  },

  startLogin: async () => {
    set({ loginPending: true, error: null, loginChallenge: null });
    let challenge: ZylaraLoginChallenge | null = null;
    try {
      challenge = await api.zylaraLoginStart();
      set({ loginChallenge: challenge });
      const status = await api.zylaraLoginWait(challenge.attemptId);
      set({ status, loginChallenge: null, loginPending: false });
      await Promise.all([
        get().refreshOverview(),
        get().loadCatalog(),
        get().loadApiKeys(),
        get().loadLedger(true),
      ]);
      return challenge;
    } catch (error) {
      const message = errorMessage(error);
      set({
        loginPending: false,
        loginChallenge: null,
        error: isCancelled(message) ? null : message,
      });
      return challenge;
    }
  },

  cancelLogin: async () => {
    const attemptId = get().loginChallenge?.attemptId;
    if (attemptId) {
      try {
        await api.zylaraLoginCancel(attemptId);
      } catch {
        /* the pending wait resolves through login_wait regardless */
      }
    }
    set({ loginChallenge: null });
  },

  signOut: async () => {
    set({ busyAction: 'signOut', error: null });
    try {
      const status = await api.zylaraSignOut();
      set({
        status,
        busyAction: null,
        overview: null,
        catalog: null,
        apiKeys: [],
        ledger: [],
        ledgerCursor: null,
        usage: [],
        usageCursor: null,
        usageSummary: null,
      });
    } catch (error) {
      set({ busyAction: null, error: errorMessage(error) });
    }
  },

  loadCatalog: async () => {
    if (!signedIn(get().status)) return;
    set({ catalogLoading: true });
    try {
      const catalog = await api.zylaraBillingCatalog();
      set({ catalog, catalogLoading: false });
    } catch (error) {
      set({ catalogLoading: false, error: errorMessage(error) });
    }
  },

  buyPack: async (packId) => {
    set({ busyAction: `checkout:pack:${packId}`, error: null });
    try {
      const response = await api.zylaraCreateCheckout({ packId });
      set({ busyAction: null });
      return response;
    } catch (error) {
      set({ busyAction: null, error: errorMessage(error) });
      return null;
    }
  },

  subscribePlan: async (planId) => {
    set({ busyAction: `checkout:plan:${planId}`, error: null });
    try {
      const response = await api.zylaraCreateCheckout({ planId });
      set({ busyAction: null });
      return response;
    } catch (error) {
      set({ busyAction: null, error: errorMessage(error) });
      return null;
    }
  },

  openBillingPortal: async () => {
    set({ busyAction: 'portal', error: null });
    try {
      const response = await api.zylaraBillingPortal();
      set({ busyAction: null });
      return response;
    } catch (error) {
      set({ busyAction: null, error: errorMessage(error) });
      return null;
    }
  },

  saveQuota: async (monthlyLimitMicroCredits, lowBalanceThresholdMicroCredits) => {
    set({ busyAction: 'quota', error: null });
    try {
      const overview = await api.zylaraSetQuota({
        monthlyLimitMicroCredits,
        lowBalanceThresholdMicroCredits,
      });
      set({ overview, busyAction: null });
      return true;
    } catch (error) {
      set({ busyAction: null, error: errorMessage(error) });
      return false;
    }
  },

  loadApiKeys: async () => {
    if (!signedIn(get().status)) return;
    set({ keysLoading: true });
    try {
      const response = await api.zylaraApiKeysList();
      set({ apiKeys: response.items, keysLoading: false });
    } catch (error) {
      set({ keysLoading: false, error: errorMessage(error) });
    }
  },

  createApiKey: async (name = 'Zylara Desktop') => {
    set({ busyAction: 'createKey', error: null });
    try {
      await api.zylaraApiKeysCreate({ name });
      const status = get().status;
      if (status) set({ status: { ...status, apiKeyConfigured: true } });
      // The new key already lives in the backend secrets; wait for the model
      // list refresh so the picker is ready as soon as the key is created.
      try {
        await useAppStore.getState().refreshProviderModels(ZYLARA_PROVIDER_ID);
      } catch {
        /* the ZylaraAI tab surfaces the refresh error separately */
      }
      await Promise.all([get().loadApiKeys(), get().refreshOverview()]);
      set({ busyAction: null });
      return true;
    } catch (error) {
      set({ busyAction: null, error: errorMessage(error) });
      return false;
    }
  },

  revokeApiKey: async (keyId) => {
    set({ busyAction: `revoke:${keyId}`, error: null });
    try {
      await api.zylaraApiKeysRevoke(keyId);
      set((state) => ({
        apiKeys: state.apiKeys.filter((key) => key.id !== keyId),
        busyAction: null,
      }));
    } catch (error) {
      set({ busyAction: null, error: errorMessage(error) });
    }
  },

  loadLedger: async (reset = true) => {
    if (!signedIn(get().status)) return;
    set({ ledgerLoading: true });
    try {
      const beforeId = reset ? null : Number(get().ledgerCursor);
      const response = await api.zylaraCreditsLedger(
        Number.isFinite(beforeId) && beforeId != null ? beforeId : null,
        20,
      );
      set((state) => ({
        ledger: reset ? response.items : [...state.ledger, ...response.items],
        ledgerCursor: response.nextCursor ?? null,
        ledgerLoading: false,
      }));
    } catch (error) {
      set({ ledgerLoading: false, error: errorMessage(error) });
    }
  },

  loadUsage: async (params, options = {}) => {
    if (!signedIn(get().status)) return;
    const limit = params.limit ?? 20;
    if (options.append) {
      const cursor = get().usageCursor;
      if (!cursor) return;
      set({ usageLoading: true });
      try {
        const page = await api.zylaraUsage({ ...params, limit, cursor });
        set((state) => ({
          usage: [...state.usage, ...page.items],
          usageCursor: page.nextCursor ?? null,
          usageLoading: false,
        }));
      } catch (error) {
        set({ usageLoading: false, error: errorMessage(error) });
      }
      return;
    }
    set({ usageLoading: true, error: null });
    try {
      const summaryParams: ZylaraUsageParams = { ...params, groupBy: 'day' };
      const [summary, page] = await Promise.all([
        api.zylaraUsageSummary(summaryParams),
        api.zylaraUsage({ ...params, limit }),
      ]);
      set({
        usageSummary: summary,
        usage: page.items,
        usageCursor: page.nextCursor ?? null,
        usageLoading: false,
      });
    } catch (error) {
      set({ usageLoading: false, error: errorMessage(error) });
    }
  },
}));
