import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api } from '../api';
import { BASE_FONT_SCALE } from '../fontScale';
import { visibleProviders } from '../experiments';
import { setLanguage } from '../i18n';
import {
  defaultReasoningFor,
  defaultSelection,
  defaultSelectionFrom,
  findModelIn,
  findProviderIn,
} from '../catalog';
import type {
  ComposioConnectionSummary,
  ComposioStatus,
  ComposioToolkitSummary,
  AcpAgentView,
  AcpAuthAction,
  AcpAuthView,
  AcpCapabilities,
  AcpCustomAgentInput,
  AcpRegistryAgent,
  AppInfo,
  LoginChallenge,
  ModelSelection,
  ProviderAuthStatus,
  ProviderInfo,
  ProviderKeyStatus,
  ProviderValidation,
  ReasoningSelection,
  Settings,
  SettingsView,
} from '../types';

/** Synthetic conversation id used by Settings-initiated Connect Links. */
const COMPOSIO_SETTINGS_CONVERSATION = 'composio:settings';

const COMPOSIO_WATCH_INTERVAL_MS = 2_000;
const COMPOSIO_WATCH_TIMEOUT_MS = 180_000;
/** Toolkit catalog is large and rarely changes; connections still refresh on each visit. */
const COMPOSIO_TOOLKITS_TTL_MS = 5 * 60 * 1000;
/** One bounded watcher per toolkit; values cancel its pending poll. */
const composioWatchers = new Map<string, () => void>();
const composioWatchTimers = new Map<string, ReturnType<typeof setTimeout>>();
let composioRefreshInFlight: Promise<void> | null = null;

function connectionSignature(connections: ComposioConnectionSummary[]): string {
  return connections
    .map((item) => `${item.connectedAccountId}:${item.status}`)
    .sort()
    .join('|');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function upsertAgent(agents: AcpAgentView[], view: AcpAgentView): AcpAgentView[] {
  const index = agents.findIndex((agent) => agent.id === view.id);
  if (index < 0) return [...agents, view];
  const next = agents.slice();
  next[index] = view;
  return next;
}

/** Agent id used by the backend for registry installs. */
function registryAgentId(registryId: string): string {
  return `acp__${registryId}`;
}

/**
 * Fallback for backends that do not ship `CatalogView.acpAgents` yet: combine
 * the installed registry entries with the ACP providers in the catalog. The
 * full `AcpAgentView` (command, args, capabilities) is restored as soon as the
 * backend returns one from `acp_set_trusted`/`acp_auth`.
 */
function deriveAcpAgents(
  registry: readonly AcpRegistryAgent[],
  providers: readonly ProviderInfo[],
  previous: readonly AcpAgentView[],
): AcpAgentView[] {
  const byId = new Map(previous.map((agent) => [agent.id, agent]));
  const fromProvider = (provider: ProviderInfo, entry?: AcpRegistryAgent): AcpAgentView => {
    const id = provider.acp?.agentId ?? registryAgentId(entry?.id ?? provider.id);
    const old = byId.get(id);
    return {
      id,
      registryId: provider.acp?.registryId ?? entry?.id ?? null,
      name: old?.name ?? provider.name,
      version: provider.acp?.version ?? entry?.version ?? '',
      description: old?.description ?? entry?.description ?? provider.description,
      kind: old?.kind ?? provider.acp?.kind ?? 'registry',
      source: old?.source ?? 'registry',
      command: old?.command ?? '',
      args: old?.args ?? [],
      envNames: old?.envNames ?? [],
      trusted: provider.acp?.trusted ?? old?.trusted ?? false,
      supportsFs: old?.supportsFs ?? false,
      supportsTerminal: old?.supportsTerminal ?? false,
      supportsElicitation: old?.supportsElicitation ?? false,
      enabled: old?.enabled ?? true,
      authState: provider.acp?.authState ?? old?.authState ?? 'unknown',
      authHint: old?.authHint ?? null,
      modelCount: provider.models.length || old?.modelCount || 0,
      lastError: old?.lastError ?? null,
    };
  };
  const agents: AcpAgentView[] = [];
  for (const entry of registry) {
    if (!entry.installed) continue;
    const provider = providers.find(
      (item) =>
        item.transport === 'acp' &&
        (item.acp?.registryId === entry.id || item.id === registryAgentId(entry.id)),
    );
    if (provider) agents.push(fromProvider(provider, entry));
    else {
      const old = byId.get(registryAgentId(entry.id));
      agents.push({
        id: registryAgentId(entry.id),
        registryId: entry.id,
        name: old?.name ?? entry.name,
        version: entry.version,
        description: old?.description ?? entry.description,
        kind: old?.kind ?? 'registry',
        source: old?.source ?? 'registry',
        command: old?.command ?? '',
        args: old?.args ?? [],
        envNames: old?.envNames ?? [],
        trusted: old?.trusted ?? false,
        enabled: old?.enabled ?? true,
        authState: old?.authState ?? 'unknown',
        authHint: old?.authHint ?? null,
        modelCount: old?.modelCount ?? 0,
        supportsFs: old?.supportsFs ?? false,
        supportsTerminal: old?.supportsTerminal ?? false,
        supportsElicitation: old?.supportsElicitation ?? false,
        lastError: old?.lastError ?? null,
      });
    }
  }
  for (const provider of providers) {
    if (provider.transport !== 'acp' || !provider.acp?.installed) continue;
    if (agents.some((agent) => agent.id === provider.acp!.agentId)) continue;
    agents.push(fromProvider(provider));
  }
  return agents;
}

const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  themeId: 'zylara',
  borderRadiusEnabled: true,
  chatExecutionAnimationEnabled: true,
  locale: 'en',
  defaultProvider: 'opencode-go',
  defaultModel: 'deepseek-v4.1-flash',
  reasoningDefault: 'auto',
  reasoningSummary: 'auto',
  turnMaxSteps: 40,
  reasoningSliderEnabled: false,
  audioDictationLanguage: 'auto',
  audioDictationModel: 'base-q5_1',
  systemPrompt: '',
  webSearchEnabled: true,
  fileCreationEnabled: true,
  genuiEnabled: true,
  sendKey: 'enter',
  showTokenUsage: true,
  reduceMotion: false,
  thinkingCollapsedByDefault: false,
  compactContextManager: false,
  legacyLayoutEnabled: false,
  fontScale: BASE_FONT_SCALE,
  terminalFontFamily: '',
  terminalFontSize: 12,
  editorTheme: 'app',
  editorFontFamily: '',
  editorFontSize: 12,
  editorLineHeight: 1.7,
  editorTabSize: 2,
  editorLineNumbers: true,
  editorAutoSave: 'off',
  editorAutoSaveDelay: 800,
  editorInsertSpaces: true,
  editorDetectIndentation: true,
  editorAutoIndent: true,
  editorAutoCloseBrackets: true,
  editorTrimTrailingWhitespace: false,
  editorInsertFinalNewline: true,
  editorHighlight: true,
  editorFontLigatures: false,
  includeAttachments: true,
  autoTitle: true,
  codeExecutionEnabled: false,
  codeTimeoutSecs: 120,
  codePythonPath: '',
  codeNodePath: '',
  skillsPanelEnabled: true,
  disabledSkills: [],
  // Padrão do produto para novas sessões do Code (Configurações → Ferramentas).
  codeDefaultPermissionMode: 'autonomous',
  closeToTray: true,
  closeToTrayPrompted: false,
  catalogAutoRefresh: true,
  openaiPlanContextWindow: 248_000,
  zylaraAiDisabledModels: [],
  pluginsEnabled: true,
  pluginRegistryUrl: '',
  pluginAutoUpdate: false,
  pluginAllowTrusted: false,
  pluginSafeMode: false,
  pluginDevMode: false,
  enabledExperimentalFeatures: {},
};

interface AppState {
  ready: boolean;
  initializing: boolean;
  appInfo: AppInfo | null;
  settings: Settings;
  keys: ProviderKeyStatus[];
  auth: ProviderAuthStatus[];
  /** Present when `secrets.json` could not be parsed (backend-reported). */
  secretsError: string | null;
  /** Composio BYOK status and cached connection list (never contains tokens). */
  composioStatus: ComposioStatus | null;
  composioConnections: ComposioConnectionSummary[];
  composioToolkits: ComposioToolkitSummary[];
  /** Last successful toolkit catalog fetch, used to skip redundant reloads. */
  composioToolkitsFetchedAt: number | null;
  composioLoading: boolean;
  composioError: string | null;
  providers: ProviderInfo[];
  selection: ModelSelection;
  favorites: string[];
  error: string | null;

  /** Signed registry snapshot (never executes a command by itself). */
  acpRegistry: AcpRegistryAgent[];
  acpAgents: AcpAgentView[];
  catalogRefreshedAt: number | null;
  /** Pending ChatGPT login attempt (URL is shown so it can be reopened). */
  loginChallenge: LoginChallenge | null;

  init: () => Promise<void>;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
  /**
   * Reloads settings from the backend without touching the catalog/model
   * selection. Used after commands that mutate settings server-side (e.g.
   * skill enable/disable) so a later full save cannot clobber the change.
   */
  reloadSettings: () => Promise<void>;
  setProviderKey: (providerId: string, key: string | null) => Promise<void>;
  refreshComposio: (force?: boolean) => Promise<void>;
  /** Polls until a new active connection for `toolkit` appears; returns a cancel function. */
  watchComposioConnection: (toolkit: string) => () => void;
  setComposioKey: (key: string | null) => Promise<void>;
  connectComposio: (toolkit: string) => Promise<string | null>;
  disconnectComposio: (connectedAccountId: string) => Promise<void>;
  setSelection: (selection: ModelSelection) => void;
  /**
   * Updates the active selection without touching the persisted defaults.
   * Used when opening an existing conversation (its model is locked in) and
   * when "Novo chat" resets to the configured defaults.
   */
  setActiveSelection: (selection: ModelSelection) => void;
  setReasoning: (reasoning: ReasoningSelection | null) => void;
  /** Favorites are keyed by `providerId:modelId` (legacy bare ids still match). */
  toggleFavorite: (providerId: string, modelId?: string) => void;
  isFavorite: (providerId: string, modelId?: string) => boolean;
  refreshCatalog: () => Promise<void>;
  /** Startup refresh of the catalog, throttled by the backend to 1/10 min. */
  refreshCatalogIfDue: () => Promise<void>;
  /** Reloads only the local catalog view (plugin providers) without probing. */
  reloadCatalog: () => Promise<void>;
  refreshProviderModels: (providerId: string) => Promise<ProviderInfo[]>;
  validateProvider: (providerId: string) => Promise<ProviderValidation>;
  setError: (error: string | null) => void;

  /* -------- ChatGPT plan auth -------- */
  authStatus: {
    /** OAuth/ChatGPT status (legacy one-argument call). */
    (providerId: string): ProviderAuthStatus | undefined;
    /** ACP auth probe, selected explicitly to keep the legacy call synchronous. */
    (agentId: string, options: { acp: true }): Promise<AcpAuthView>;
  };
  /** Whether the active provider can send a turn (API key or OAuth token). */
  providerReady: (providerId: string) => boolean;
  startChatGptLogin: (providerId: string, forceConsent?: boolean) => Promise<LoginChallenge>;
  awaitChatGptLogin: (attemptId: string) => Promise<ProviderAuthStatus>;
  cancelChatGptLogin: (attemptId: string) => Promise<void>;
  refreshAuth: () => Promise<void>;

  /* -------- ACP agents -------- */
  loadRegistry: () => Promise<AcpRegistryAgent[]>;
  refreshRegistry: (force?: boolean) => Promise<AcpRegistryAgent[]>;
  installAgent: (registryId: string, acceptCommand: boolean) => Promise<AcpAgentView>;
  addCustomAgent: (input: AcpCustomAgentInput) => Promise<AcpAgentView>;
  removeAgent: (agentId: string) => Promise<void>;
  setTrusted: (
    agentId: string,
    trusted: boolean,
    capabilities: AcpCapabilities,
  ) => Promise<AcpAgentView>;
  enableAgent: (agentId: string, enabled: boolean) => Promise<AcpAgentView>;
  /** Store/clear one env value of an agent (values never come back). */
  setEnvSecret: (agentId: string, name: string, value: string | null) => Promise<void>;
  rescanDevices: () => Promise<AcpAgentView[]>;
  /** Re-probe an ACP agent to pick up its thinking config option. */
  refreshAcpThinking: (agentId: string) => Promise<void>;
  /** ACP auth probe; the legacy one-argument call remains the OAuth status. */
  acpAuthStatus: (agentId: string) => Promise<AcpAuthView>;
  acpAuthAction: (agentId: string, action: AcpAuthAction) => Promise<AcpAuthView>;
  testAgent: (agentId: string) => Promise<ProviderValidation>;
  signOutProvider: (providerId: string) => Promise<void>;
}

/** Favorite key for a provider/model pair. */
export function favoriteKey(providerId: string, modelId: string): string {
  return `${providerId}:${modelId}`;
}

function matchesFavorite(favorites: string[], providerId: string, modelId: string): boolean {
  return favorites.includes(favoriteKey(providerId, modelId)) || favorites.includes(modelId);
}

function keysFromView(view: SettingsView): ProviderKeyStatus[] {
  return view.keys;
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      ready: false,
      initializing: false,
      appInfo: null,
      settings: DEFAULT_SETTINGS,
      keys: [],
      auth: [],
      secretsError: null,
      composioStatus: null,
      composioConnections: [],
      composioToolkits: [],
      composioToolkitsFetchedAt: null,
      composioLoading: false,
      composioError: null,
      providers: [],
      selection: defaultSelection(DEFAULT_SETTINGS),
      favorites: ['glm-5.3-flash', 'claude-haiku-5-5', 'gpt-6-luna', 'kimi-k3'],
      error: null,
      acpRegistry: [],
      acpAgents: [],
      catalogRefreshedAt: null,
      loginChallenge: null,

      init: async () => {
        if (get().initializing) return;
        set({ initializing: true, error: null });
        try {
          const [view, catalogView, info] = await Promise.all([
            api.getSettings(),
            api.getCatalog(),
            api.appInfo().catch(() => null),
          ]);
          const settings = view.settings;
          // The merged view (bundled catalog + account model list) is the
          // source of truth for the renderer, not the static JSON import.
          const providers = visibleProviders(settings, catalogView.catalog.providers);
          const persisted = get().selection;
          const fallback = defaultSelectionFrom(settings, providers);
          const candidateProvider = persisted?.providerId ?? fallback.providerId;
          const provider =
            findProviderIn(providers, candidateProvider) ??
            findProviderIn(providers, fallback.providerId);
          const modelId =
            persisted?.modelId && provider?.models.some((m) => m.id === persisted.modelId)
              ? persisted.modelId
              : fallback.modelId;
          const model = findModelIn(providers, provider?.id ?? fallback.providerId, modelId);
          const reasoning =
            persisted?.reasoning && persisted.providerId === provider?.id && persisted.modelId === modelId
              ? persisted.reasoning
              : defaultReasoningFor(model);

          set({
            ready: true,
            initializing: false,
            settings,
            keys: keysFromView(view),
            auth: view.auth ?? catalogView.auth ?? [],
            secretsError: view.secretsError ?? null,
            providers,
            appInfo: info,
            selection: { providerId: provider?.id ?? fallback.providerId, modelId, reasoning },
            catalogRefreshedAt: catalogView.remoteRefreshedAt ?? null,
          });
          await setLanguage(settings.locale);
        } catch (error) {
          set({ initializing: false, error: error instanceof Error ? error.message : String(error) });
        }
      },

      saveSettings: async (patch) => {
        const previousLocale = get().settings.locale;
        const changesLocale = patch.locale !== undefined;
        const next: Settings = { ...get().settings, ...patch };
        set({ settings: next });
        if (changesLocale) await setLanguage(next.locale);
        try {
          const view = await api.saveSettings(next);
          set({
            settings: view.settings,
            keys: view.keys,
            auth: view.auth ?? get().auth,
            secretsError: view.secretsError ?? null,
          });
          if (changesLocale) await setLanguage(view.settings.locale);
        } catch (error) {
          set((state) => ({
            settings: changesLocale ? { ...state.settings, locale: previousLocale } : state.settings,
            error: error instanceof Error ? error.message : String(error),
          }));
          if (changesLocale) await setLanguage(previousLocale);
        }
      },

      reloadSettings: async () => {
        try {
          const view = await api.getSettings();
          set({
            settings: view.settings,
            keys: view.keys,
            auth: view.auth ?? get().auth,
            secretsError: view.secretsError ?? null,
          });
          await setLanguage(view.settings.locale);
        } catch (error) {
          set({ error: error instanceof Error ? error.message : String(error) });
        }
      },

      setProviderKey: async (providerId, key) => {
        try {
          const view = await api.setProviderKey(providerId, key);
          set({ keys: view.keys, auth: view.auth ?? get().auth });
          // A saved API key unlocks the provider account model list: pull it
          // right away so the picker already shows every model the account can
          // use (new ids/snapshots included) without a manual "Atualizar".
          // Providers without a `models` endpoint (Go/Zen gateways) keep only
          // the bundled catalog.
          if (!key) return;
          const provider = get().providers.find((entry) => entry.id === providerId);
          if (!provider?.endpoints?.models) return;
          try {
            await get().refreshProviderModels(providerId);
          } catch {
            // Non-fatal: the bundled catalog stays usable and "Testar conexão"
            // surfaces the real credential/network error.
          }
        } catch (error) {
          set({ error: error instanceof Error ? error.message : String(error) });
        }
      },

      refreshComposio: async (force = false) => {
        if (composioRefreshInFlight) {
          if (!force) return composioRefreshInFlight;
          await composioRefreshInFlight.catch(() => undefined);
        }

        const run = (async () => {
          set({ composioLoading: true, composioError: null });
          try {
            const status = await api.composioStatus();
            if (status.state === 'not_configured') {
              set({
                composioStatus: status,
                composioConnections: [],
                composioToolkits: [],
                composioToolkitsFetchedAt: null,
                composioLoading: false,
              });
              return;
            }
            const snapshot = get();
            const hasToolkits = snapshot.composioToolkits.length > 0;
            const toolkitsFresh =
              hasToolkits &&
              snapshot.composioToolkitsFetchedAt !== null &&
              Date.now() - snapshot.composioToolkitsFetchedAt < COMPOSIO_TOOLKITS_TTL_MS;
            const fetchToolkits = force || !toolkitsFresh;
            const [connections, toolkitResult] = await Promise.all([
              api.composioConnections(),
              fetchToolkits
                ? api.composioToolkits().then(
                    (toolkits) => ({ ok: true, toolkits }),
                    () => ({ ok: false, toolkits: snapshot.composioToolkits }),
                  )
                : Promise.resolve({ ok: true, toolkits: snapshot.composioToolkits }),
            ]);
            set((state) => ({
              composioStatus: status,
              composioConnections:
                connectionSignature(connections.items) ===
                connectionSignature(state.composioConnections)
                  ? state.composioConnections
                  : connections.items,
              composioToolkits: toolkitResult.toolkits,
              composioToolkitsFetchedAt:
                fetchToolkits && toolkitResult.ok
                  ? Date.now()
                  : state.composioToolkitsFetchedAt,
              composioLoading: false,
            }));
          } catch (error) {
            set({ composioError: errorMessage(error), composioLoading: false });
          }
        })();

        let tracked: Promise<void>;
        tracked = run.finally(() => {
          if (composioRefreshInFlight === tracked) composioRefreshInFlight = null;
        });
        composioRefreshInFlight = tracked;
        return tracked;
      },

      setComposioKey: async (key) => {
        set({ composioLoading: true, composioError: null });
        try {
          const status = await api.composioSetKey(key);
          set({ composioStatus: status, composioToolkitsFetchedAt: null });
          await get().refreshComposio(true);
        } catch (error) {
          set({ composioError: errorMessage(error), composioLoading: false });
        }
      },

      connectComposio: async (toolkit) => {
        set({ composioError: null });
        try {
          const url = await api.composioLink(COMPOSIO_SETTINGS_CONVERSATION, toolkit);
          if (/^https?:\/\//i.test(url)) return url;
          set({ composioError: 'COMPOSIO_INVALID_LINK' });
          return null;
        } catch (error) {
          set({ composioError: errorMessage(error) });
          return null;
        }
      },

      watchComposioConnection: (toolkit) => {
        composioWatchers.get(toolkit)?.();
        const activeBefore = new Set(
          get()
            .composioConnections.filter(
              (item) => item.toolkit === toolkit && item.status.toUpperCase() === 'ACTIVE',
            )
            .map((item) => item.connectedAccountId),
        );
        const deadline = Date.now() + COMPOSIO_WATCH_TIMEOUT_MS;
        let stopped = false;

        const stop = () => {
          if (stopped) return;
          stopped = true;
          const timer = composioWatchTimers.get(toolkit);
          if (timer) clearTimeout(timer);
          composioWatchTimers.delete(toolkit);
          if (composioWatchers.get(toolkit) === stop) composioWatchers.delete(toolkit);
        };

        const poll = async () => {
          if (stopped) return;
          try {
            const { items } = await api.composioConnections();
            if (stopped) return;
            if (connectionSignature(items) !== connectionSignature(get().composioConnections)) {
              set({ composioConnections: items });
            }
            const newlyActive = items.some(
              (item) =>
                item.toolkit === toolkit &&
                item.status.toUpperCase() === 'ACTIVE' &&
                !activeBefore.has(item.connectedAccountId),
            );
            if (newlyActive || Date.now() >= deadline) {
              stop();
              return;
            }
          } catch {
            stop();
            return;
          }
          if (stopped) return;
          composioWatchTimers.set(
            toolkit,
            setTimeout(() => void poll(), COMPOSIO_WATCH_INTERVAL_MS),
          );
        };

        composioWatchers.set(toolkit, stop);
        void poll();
        return stop;
      },

      disconnectComposio: async (connectedAccountId) => {
        set({ composioError: null });
        try {
          await api.composioDisconnect(connectedAccountId);
          const removed = get().composioConnections.find(
            (item) => item.connectedAccountId === connectedAccountId,
          );
          if (removed) composioWatchers.get(removed.toolkit)?.();
          await get().refreshComposio();
        } catch (error) {
          // Keep the cached data so a failed disconnect does not blank the page.
          set({ composioError: errorMessage(error) });
        }
      },

      setSelection: (selection) => {
        set({ selection });
        const settings = get().settings;
        if (settings.defaultProvider !== selection.providerId || settings.defaultModel !== selection.modelId) {
          void get().saveSettings({ defaultProvider: selection.providerId, defaultModel: selection.modelId });
        }
      },

      setReasoning: (reasoning) => set((state) => ({ selection: { ...state.selection, reasoning } })),

      setActiveSelection: (selection) => set({ selection }),

      toggleFavorite: (providerId, modelId) => {
        // Legacy callers pass only the model id: resolve against the active
        // provider so the UI keeps working while call sites migrate.
        const pairProvider = modelId === undefined ? get().selection.providerId : providerId;
        const pairModel = modelId ?? providerId;
        const key = favoriteKey(pairProvider, pairModel);
        set((state) => {
          const active = matchesFavorite(state.favorites, pairProvider, pairModel);
          const without = state.favorites.filter(
            (entry) => entry !== key && entry !== pairModel,
          );
          return { favorites: active ? without : [key, ...without] };
        });
      },

      isFavorite: (providerId, modelId) => {
        const pairProvider = modelId === undefined ? get().selection.providerId : providerId;
        const pairModel = modelId ?? providerId;
        return matchesFavorite(get().favorites, pairProvider, pairModel);
      },

      reloadCatalog: async () => {
        try {
          const catalogView = await api.getCatalog();
          const providers = visibleProviders(get().settings, catalogView.catalog.providers);
          const current = get().selection;
          const fallback = defaultSelectionFrom(get().settings, providers);
          const provider =
            findProviderIn(providers, current.providerId) ??
            findProviderIn(providers, fallback.providerId);
          const modelId =
            current.modelId && provider?.models.some((model) => model.id === current.modelId)
              ? current.modelId
              : findModelIn(providers, provider?.id ?? fallback.providerId, fallback.modelId)?.id ??
                fallback.modelId;
          set({
            providers,
            keys: catalogView.keys,
            auth: catalogView.auth ?? get().auth,
            acpAgents: catalogView.acpAgents ?? get().acpAgents,
            selection: {
              providerId: provider?.id ?? fallback.providerId,
              modelId,
              reasoning:
                current.providerId === provider?.id && current.modelId === modelId
                  ? current.reasoning
                  : null,
            },
          });
        } catch (error) {
          set({ error: error instanceof Error ? error.message : String(error) });
        }
      },

      refreshCatalog: async () => {
        try {
          const catalogView = await api.refreshCatalog();
          set({
            providers: visibleProviders(get().settings, catalogView.catalog.providers),
            keys: catalogView.keys,
            auth: catalogView.auth ?? get().auth,
            acpAgents: catalogView.acpAgents ?? get().acpAgents,
            catalogRefreshedAt: catalogView.remoteRefreshedAt ?? Date.now(),
          });
        } catch (error) {
          set({ error: error instanceof Error ? error.message : String(error) });
        }
      },

      refreshCatalogIfDue: async () => {
        // Startup check: the backend enforces the setting and the 10-minute
        // window, and a failure stays silent because nobody asked for it now.
        if (get().settings.catalogAutoRefresh === false) return;
        try {
          const catalogView = await api.refreshCatalogIfDue();
          set({
            providers: visibleProviders(get().settings, catalogView.catalog.providers),
            keys: catalogView.keys,
            auth: catalogView.auth ?? get().auth,
            acpAgents: catalogView.acpAgents ?? get().acpAgents,
            // A skipped refresh keeps the previous timestamp instead of faking one.
            catalogRefreshedAt: catalogView.remoteRefreshedAt ?? get().catalogRefreshedAt,
          });
        } catch {
          /* best-effort: the Settings button surfaces real failures */
        }
      },

      refreshProviderModels: async (providerId) => {
        const catalogView = await api.refreshProviderModels(providerId);
        const providers = visibleProviders(get().settings, catalogView.catalog.providers);
        set({
          providers,
          keys: catalogView.keys,
          auth: catalogView.auth ?? get().auth,
          acpAgents: catalogView.acpAgents ?? get().acpAgents,
          catalogRefreshedAt: catalogView.remoteRefreshedAt ?? Date.now(),
        });
        return providers;
      },

      validateProvider: (providerId) => api.validateProvider(providerId),

      /* -------- ACP agents -------- */
      loadRegistry: async () => {
        if (typeof api.acpListRegistry !== 'function') return get().acpRegistry;
        try {
          // The registry command may backfill icons for older installs; read
          // the catalog only afterwards so the UI gets the updated SVGs.
          const registry = await api.acpListRegistry();
          const catalogView = await api.getCatalog();
          set({
            acpRegistry: registry,
            acpAgents:
              catalogView.acpAgents ??
              deriveAcpAgents(registry, catalogView.catalog.providers, get().acpAgents),
          });
          return registry;
        } catch (cause) {
          set({ error: errorMessage(cause) });
          return get().acpRegistry;
        }
      },

      refreshRegistry: async (force = false) => {
        if (typeof api.acpRefreshRegistry !== 'function') return get().acpRegistry;
        try {
          const registry = await api.acpRefreshRegistry(force);
          const catalogView = await api.getCatalog();
          set({
            acpRegistry: registry,
            acpAgents:
              catalogView.acpAgents ??
              deriveAcpAgents(registry, catalogView.catalog.providers, get().acpAgents),
          });
          return registry;
        } catch (cause) {
          set({ error: errorMessage(cause) });
          return get().acpRegistry;
        }
      },

      installAgent: async (registryId, acceptCommand) => {
        try {
          const view = await api.acpInstallAgent(registryId, acceptCommand);
          set((state) => ({
            acpAgents: upsertAgent(state.acpAgents, view),
            acpRegistry: state.acpRegistry.map((entry) =>
              entry.id === registryId ? { ...entry, installed: true } : entry,
            ),
          }));
          await get().reloadCatalog();
          return view;
        } catch (cause) {
          set({ error: errorMessage(cause) });
          throw cause;
        }
      },

      addCustomAgent: async (input) => {
        try {
          const view = await api.acpAddCustomAgent(input);
          set((state) => ({ acpAgents: upsertAgent(state.acpAgents, view) }));
          await get().reloadCatalog();
          return view;
        } catch (cause) {
          set({ error: errorMessage(cause) });
          throw cause;
        }
      },

      removeAgent: async (agentId) => {
        try {
          await api.acpRemoveAgent(agentId);
          const removed = get().acpAgents.find((entry) => entry.id === agentId);
          const registryId = removed?.registryId ?? agentId.replace(/^acp__/, '');
          set((state) => ({
            acpAgents: state.acpAgents.filter((entry) => entry.id !== agentId),
            acpRegistry: state.acpRegistry.map((entry) =>
              entry.id === registryId ? { ...entry, installed: false } : entry,
            ),
          }));
          await get().reloadCatalog();
        } catch (cause) {
          set({ error: errorMessage(cause) });
          throw cause;
        }
      },

      setTrusted: async (agentId, trusted, capabilities) => {
        try {
          const view = await api.acpSetTrusted(agentId, trusted, capabilities);
          set((state) => ({ acpAgents: upsertAgent(state.acpAgents, view) }));
          await get().reloadCatalog();
          return view;
        } catch (cause) {
          set({ error: errorMessage(cause) });
          throw cause;
        }
      },

      enableAgent: async (agentId, enabled) => {
        try {
          const view = await api.acpEnableAgent(agentId, enabled);
          set((state) => ({ acpAgents: upsertAgent(state.acpAgents, view) }));
          await get().reloadCatalog();
          return view;
        } catch (cause) {
          set({ error: errorMessage(cause) });
          throw cause;
        }
      },

      rescanDevices: async () => {
        try {
          const agents = await api.acpRescanDevices();
          set({ acpAgents: agents });
          await get().reloadCatalog();
          return agents;
        } catch (cause) {
          set({ error: errorMessage(cause) });
          throw cause;
        }
      },


      refreshAcpThinking: async (agentId) => {
        try {
          await api.acpAuthStatus(agentId);
          await get().reloadCatalog();
        } catch (cause) {
          set({ error: errorMessage(cause) });
        }
      },
      acpAuthStatus: async (agentId) => {
        try {
          const view = await api.acpAuthStatus(agentId);
          set((state) => ({
            acpAgents: state.acpAgents.map((agent) =>
              agent.id === agentId
                ? { ...agent, authState: view.state, authHint: view.hint ?? null }
                : agent,
            ),
          }));
          return view;
        } catch (cause) {
          set({ error: errorMessage(cause) });
          throw cause;
        }
      },

      acpAuthAction: async (agentId, action) => {
        try {
          const view = await api.acpAuth(agentId, action);
          set((state) => ({
            acpAgents: state.acpAgents.map((agent) =>
              agent.id === agentId
                ? { ...agent, authState: view.state, authHint: view.hint ?? null }
                : agent,
            ),
          }));
          await get().reloadCatalog();
          return view;
        } catch (cause) {
          set({ error: errorMessage(cause) });
          throw cause;
        }
      },

      testAgent: async (agentId) => {
        try {
          const result = await api.acpTestAgent(agentId);
          set((state) => ({
            acpAgents: state.acpAgents.map((agent) =>
              agent.id === agentId
                ? { ...agent, lastError: result.ok ? null : result.message ?? null }
                : agent,
            ),
          }));
          // A probe can discover new models/auth state; refresh the shared
          // catalog so the model picker sees them immediately.
          await get().reloadCatalog();
          return result;
        } catch (cause) {
          set({ error: errorMessage(cause) });
          throw cause;
        }
      },

      setEnvSecret: async (agentId, name, value) => {
        try {
          const view = await api.acpSetEnvSecret(agentId, name, value);
          set((state) => ({ acpAgents: upsertAgent(state.acpAgents, view) }));
        } catch (cause) {
          set({ error: errorMessage(cause) });
          throw cause;
        }
      },

      authStatus: ((providerId: string, options?: { acp?: true }) => {
        if (options?.acp) return get().acpAuthStatus(providerId);
        return get().auth.find((entry) => entry.providerId === providerId);
      }) as AppState['authStatus'],

      providerReady: (providerId) => {
        const provider = get().providers.find((entry) => entry.id === providerId);
        if (!provider) return false;
        const agent = get().acpAgents.find((entry) => entry.id === providerId);
        if (provider.transport === 'acp' || provider.acp || agent) {
          const installed = provider.acp?.installed ?? Boolean(agent);
          const authState = provider.acp?.authState ?? agent?.authState ?? 'unknown';
          return (
            installed &&
            (authState === 'ready' ||
              authState === 'authenticated' ||
              authState === 'signed-in' ||
              // A probed agent with models that never reported a login method is
              // usable: many agents need no authentication at all.
              (authState === 'unknown' && provider.models.length > 0))
          );
        }
        const key = get().keys.find((entry) => entry.providerId === providerId);
        if (key?.hasKey) return true;
        return Boolean(get().authStatus(providerId)?.state === 'signed-in');
      },

      startChatGptLogin: async (providerId, forceConsent = false) => {
        const challenge = await api.openaiLoginStart(providerId, forceConsent);
        set({ loginChallenge: challenge, error: null });
        return challenge;
      },

      awaitChatGptLogin: async (attemptId) => {
        try {
          const status = await api.openaiLoginWait(attemptId);
          await get().refreshAuth();
          set({ loginChallenge: null });
          // A fresh sign-in may unlock account-only models.
          try {
            await get().refreshProviderModels(status.providerId);
          } catch {
            // Non-fatal: the bundled catalog stays usable.
          }
          return status;
        } catch (error) {
          set({
            loginChallenge: null,
            error: error instanceof Error ? error.message : String(error),
          });
          throw error;
        }
      },

      cancelChatGptLogin: async (attemptId) => {
        try {
          await api.openaiLoginCancel(attemptId);
        } catch (error) {
          set({ error: error instanceof Error ? error.message : String(error) });
        } finally {
          set({ loginChallenge: null });
        }
      },

      refreshAuth: async () => {
        try {
          const [statuses, view] = await Promise.all([
            api.openaiAuthStatus(),
            api.getSettings(),
          ]);
          set({
            auth: statuses,
            keys: view.keys,
            secretsError: view.secretsError ?? null,
          });
        } catch (error) {
          set({ error: error instanceof Error ? error.message : String(error) });
        }
      },

      signOutProvider: async (providerId) => {
        try {
          await api.openaiSignOut(providerId);
          await get().refreshAuth();
        } catch (error) {
          set({ error: error instanceof Error ? error.message : String(error) });
          throw error;
        }
      },

      setError: (error) => set({ error }),
    }),
    {
      name: 'zylara.app',
      partialize: (state) => ({ selection: state.selection, favorites: state.favorites }),
    },
  ),
);
