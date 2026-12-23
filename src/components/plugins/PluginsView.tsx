/**
 * Plugins page (Discover / Installed / Updates). Replaces the chat column from
 * the sidebar; lifecycle actions live in the detail dialog.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Download,
  FolderOpen,
  KeyRound,
  Link2,
  Puzzle,
  RefreshCw,
  Search,
  Settings,
  Upload,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { toast } from 'sonner';

import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  IconButton,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Switch,
} from '@/components/ui';
import {
  CatalogBody,
  CatalogGrid,
  CatalogPage,
  CatalogSearchRow,
} from '@/components/layout/CatalogPage';
import { AgentIconTile } from '@/components/agents/AgentSurfaces';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/lib/store';
import { useUiStore } from '@/lib/store/uiStore';
import { usePluginStore } from '@/lib/plugins/store';
import { pluginContributesUi, usePluginRegistry } from '@/lib/plugins/registry';
import { pluginVersionIsNewer } from '@/lib/plugins/version';
import { usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { commandSlashName } from '@/lib/plugins/host';
import { builtinSlashCommandNames } from '@/components/composer/commands';
import { Slot } from '@/components/plugins/ui/Slot';
import { ComponentSlot } from '@/components/plugins/ui/Slot';
import type { PluginComponent } from '@/lib/plugins/registry';
import type {
  PluginPackageInspection,
  PluginRecord,
  PluginUpdateInfo,
  RegistryPlugin,
} from '@/lib/plugins/types';
import {
  consentFromInspection,
  PluginConsentDialog,
  type PluginConsentData,
} from './PluginConsentDialog';
import { PluginAvatar, PluginDetailDialog, SignaturePill } from './PluginDetailDialog';
import { PluginExperimentalNotice } from './PluginExperimentalNotice';

type ConsentTarget =
  | { kind: 'file'; path: string; inspection: PluginPackageInspection; mode: 'install' | 'update' }
  | { kind: 'folder'; path: string; inspection: PluginPackageInspection }
  | { kind: 'url'; url: string; inspection: PluginPackageInspection }
  | { kind: 'store'; candidate: RegistryPlugin }
  | { kind: 'update'; update: PluginUpdateInfo }
  | { kind: 'enable'; pluginId: string };

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function installedFor(plugins: PluginRecord[], id: string): PluginRecord | undefined {
  return plugins.find((plugin) => plugin.id === id);
}

/**
 * Record whose pinned key represents a publisher when computing `keyChanged`.
 * This fallback is only for key-rotation consent; it must never be treated as
 * "this plugin is installed" (another plugin from the same publisher can have
 * a different id/version).
 */
function publisherKeyPluginFor(
  plugins: PluginRecord[],
  id: string,
  publisherId: string,
): PluginRecord | undefined {
  return (
    installedFor(plugins, id) ??
    plugins.find((plugin) => plugin.publisherId === publisherId && plugin.keyFingerprint)
  );
}

function PluginToolbar({ children }: { children: ReactNode }) {
  return <div className="ui-card rounded-2xl bg-surface px-3 py-2.5">{children}</div>;
}

function PluginNotice({
  tone,
  icon: Icon,
  title,
  action,
  children,
}: {
  tone: 'warning' | 'danger';
  icon: LucideIcon;
  title: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="ui-info-card flex flex-wrap items-start gap-3 rounded-2xl bg-surface/80 px-3.5 py-3"
    >
      <AgentIconTile icon={Icon} tone={tone} size="md" />
      <div className="min-w-0 flex-1">
        <p className="text-[12px] font-semibold text-foreground">{title}</p>
        {children ? (
          <div className="mt-0.5 text-[11px] leading-relaxed text-foreground-muted">{children}</div>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

function PluginEmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: LucideIcon;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="ui-info-card flex flex-col items-center gap-2.5 rounded-2xl bg-surface/80 px-6 py-8 text-center">
      <AgentIconTile icon={icon} tone="neutral" size="lg" />
      <p className="text-[13px] font-medium text-foreground">{title}</p>
      {body ? (
        <p className="max-w-md text-[12px] leading-relaxed text-foreground-muted">{body}</p>
      ) : null}
      {action ? <div className="mt-1.5 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

function PluginSkeletonGrid() {
  return (
    <div aria-hidden="true" className="grid gap-2 md:grid-cols-2 2xl:grid-cols-3">
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          className="ui-card flex min-w-0 flex-col gap-3 rounded-2xl bg-surface p-3.5"
        >
          <div className="flex items-center gap-3">
            <span className="agent-skeleton block size-9 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <span className="agent-skeleton block h-3.5 w-1/2 rounded-md" />
              <span className="agent-skeleton block h-3 w-4/5 rounded-md" />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="agent-skeleton block h-3 w-24 rounded-md" />
            <span className="agent-skeleton block h-8 w-24 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

function StoreGlyph({ icon }: { icon?: string | null }) {
  if (icon) {
    return (
      <img
        src={icon}
        alt=""
        className="size-9 shrink-0 rounded-lg bg-surface-hover/70 object-cover shadow-sm ring-1 ring-inset ring-border/60"
      />
    );
  }
  return <AgentIconTile icon={Puzzle} size="md" className="size-9" />;
}

function PluginCard({
  plugin,
  onOpen,
  onToggle,
  busy,
}: {
  plugin: PluginRecord;
  onOpen: () => void;
  onToggle: (enabled: boolean) => void;
  busy?: boolean;
}) {
  const { t } = useTranslation('plugins');
  const pluginUiEnabled = usePluginUiPrefs((state) => state.enabled);
  const hiddenByPref = !pluginUiEnabled && pluginContributesUi(plugin);
  const disabledLabel = plugin.disabledReason
    ? plugin.disabledReason === 'activation_required'
      ? t('installed.activationRequired')
      : plugin.disabledReason === 'permissions_incomplete'
        ? t('installed.permissionsIncomplete')
        : plugin.disabledReason === 'user_disabled'
          ? t('installed.userDisabled')
          : plugin.disabledReason
    : null;

  return (
    <li
      className={cn(
        'ui-card agent-reveal agent-lift group flex min-w-0 flex-col gap-3 rounded-2xl bg-surface p-3.5 transition-colors',
        'hover:bg-surface-hover/80 focus-within:bg-surface-hover/60',
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <PluginAvatar plugin={plugin} size={36} />
        <button
          type="button"
          onClick={onOpen}
          className="min-w-0 flex-1 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="truncate text-[13px] font-semibold text-foreground transition-colors group-hover:text-accent">
              {plugin.name}
            </span>
            <span className="font-mono text-[10.5px] text-foreground-subtle">v{plugin.version}</span>
            <SignaturePill status={plugin.signatureStatus} />
          </span>
          <span className="mt-0.5 line-clamp-2 block text-[11.5px] leading-relaxed text-foreground-muted">
            {plugin.description || t('installed.noDescription')}
          </span>
        </button>
        <Switch
          checked={plugin.enabled}
          disabled={busy}
          onCheckedChange={onToggle}
          aria-label={t('installed.toggleAria', { name: plugin.name })}
        />
      </div>
      <div className="mt-auto flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] text-foreground-subtle">
          <span className="truncate">{plugin.publisherName}</span>
          <span aria-hidden="true">·</span>
          <span>{t('installed.permissionCount', { count: plugin.permissions.length })}</span>
          {plugin.tools.length > 0 ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{t('installed.toolCount', { count: plugin.tools.length })}</span>
            </>
          ) : null}
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{formatBytes(plugin.sizeBytes)}</span>
        </div>
        {disabledLabel || hiddenByPref || plugin.previousVersion ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {disabledLabel ? <Badge tone="warning">{disabledLabel}</Badge> : null}
            {hiddenByPref ? <Badge tone="accent">{t('installed.pluginUiOff')}</Badge> : null}
            {plugin.previousVersion ? (
              <Badge tone="neutral">
                {t('installed.rollbackAvailable', { version: plugin.previousVersion })}
              </Badge>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function StorePluginCard({
  candidate,
  installed,
  isNewer,
  disabled,
  onAction,
}: {
  candidate: RegistryPlugin;
  installed?: PluginRecord;
  isNewer: boolean;
  disabled: boolean;
  onAction: () => void;
}) {
  const { t } = useTranslation('plugins');
  const registryHost = candidate.registryUrl
    ? candidate.registryUrl.replace(/^https?:\/\//, '').split('/')[0]
    : null;
  const actionLabel = installed
    ? isNewer
      ? t('actions.update')
      : t('store.installed')
    : t('actions.install');

  return (
    <li className="ui-card agent-reveal agent-lift flex min-w-0 flex-col gap-3 rounded-2xl bg-surface p-3.5 transition-colors hover:bg-surface-hover/80 focus-within:bg-surface-hover/60">
      <div className="flex min-w-0 items-start gap-3">
        <StoreGlyph icon={candidate.icon} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <h3 className="truncate text-[13px] font-semibold text-foreground">{candidate.name}</h3>
            <span className="font-mono text-[10.5px] text-foreground-subtle">
              v{candidate.version}
            </span>
            {candidate.channel ? <Badge tone="neutral">{candidate.channel}</Badge> : null}
          </div>
          <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-foreground-muted">
            {candidate.summary || candidate.description}
          </p>
        </div>
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] text-foreground-subtle">
          {candidate.publisher.name ? (
            <span className="truncate">{candidate.publisher.name}</span>
          ) : null}
          {candidate.publisher.name && registryHost ? <span aria-hidden="true">·</span> : null}
          {registryHost ? (
            <span
              className="max-w-40 truncate font-mono text-[10px]"
              title={candidate.registryUrl ?? undefined}
            >
              {registryHost}
            </span>
          ) : null}
          <span aria-hidden="true">·</span>
          <span>
            {candidate.permissions.length} {t('store.permissions')}
          </span>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {installed ? (
            <Badge tone={isNewer ? 'accent' : 'success'}>
              {isNewer
                ? t('store.updateFrom', { version: installed.version })
                : t('store.installed')}
            </Badge>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant={installed && !isNewer ? 'secondary' : 'subtle'}
            disabled={disabled}
            leftIcon={<Download aria-hidden="true" className="size-3.5" />}
            onClick={onAction}
          >
            {actionLabel}
          </Button>
        </div>
      </div>
    </li>
  );
}

function UpdatePluginCard({
  update,
  busy,
  onUpdate,
}: {
  update: PluginUpdateInfo;
  busy: boolean;
  onUpdate: () => void;
}) {
  const { t } = useTranslation('plugins');
  return (
    <li className="ui-card agent-reveal agent-lift flex min-w-0 flex-col gap-3 rounded-2xl bg-surface p-3.5 transition-colors hover:bg-surface-hover/80 focus-within:bg-surface-hover/60">
      <div className="flex min-w-0 items-start gap-3">
        <AgentIconTile icon={RefreshCw} size="md" className="size-9" />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <h3 className="truncate text-[13px] font-semibold text-foreground">{update.name}</h3>
            <span className="font-mono text-[10.5px] text-foreground-subtle">
              {update.currentVersion} → {update.latestVersion}
            </span>
            {update.newPermissions.length > 0 ? (
              <Badge tone="warning">
                {t('detail.newPermissions', { count: update.newPermissions.length })}
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-foreground-muted">
            {update.summary}
          </p>
        </div>
      </div>
      <div className="mt-auto flex items-center justify-end gap-2 pt-1">
        <Button
          type="button"
          size="sm"
          variant="subtle"
          disabled={busy}
          leftIcon={<RefreshCw aria-hidden="true" className="size-3.5" />}
          onClick={onUpdate}
        >
          {t('actions.update')}
        </Button>
      </div>
    </li>
  );
}

export function PluginsView({
  onBack,
  backLabel,
}: { onBack?: () => void; backLabel?: string } = {}) {
  const { t } = useTranslation('plugins');
  const snapshot = usePluginStore((state) => state.snapshot);
  const loadError = usePluginStore((state) => state.error);
  const store = usePluginStore((state) => state.store);
  const storeLoading = usePluginStore((state) => state.storeLoading);
  const storeError = usePluginStore((state) => state.storeError);
  const updates = usePluginStore((state) => state.updates);
  const updatesLoading = usePluginStore((state) => state.updatesLoading);
  const busy = usePluginStore((state) => state.busyPluginId) !== null;
  const settings = useAppStore((state) => state.settings);
  const registryUrl = settings.pluginRegistryUrl?.trim() ?? '';
  const pluginRegistry = usePluginRegistry();
  const setSettingsOpen = useUiStore((state) => state.openSettings);
  const setActiveView = useUiStore((state) => state.setActiveView);
  const setCodeView = useUiStore((state) => state.setCodeView);
  const setAgentView = useUiStore((state) => state.setAgentView);
  const layoutMode = useUiStore((state) => state.layoutMode);
  const handleBack =
    onBack ??
    (() => {
      if (layoutMode === 'code') setCodeView('session');
      else if (layoutMode === 'agent') setAgentView('team');
      else setActiveView('chat');
    });
  const [tab, setTab] = useState<'installed' | 'discover' | 'updates'>('installed');
  const [query, setQuery] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [consent, setConsent] = useState<ConsentTarget | null>(null);
  const [consentBusy, setConsentBusy] = useState(false);
  const [urlDialog, setUrlDialog] = useState(false);
  const [urlValue, setUrlValue] = useState('');
  const [urlBusy, setUrlBusy] = useState(false);
  const [rotationDialog, setRotationDialog] = useState(false);
  const [rotationConfirmation, setRotationConfirmation] = useState('');
  const [rotationBusy, setRotationBusy] = useState(false);
  const discoveryRequested = useRef(false);
  const updatesRequested = useRef(false);
  const registryKeyChanged = Boolean(storeError?.includes('PLUGIN_REGISTRY_KEY_CHANGED'));
  const conflictMessages = useMemo(() => {
    const builtins = new Set(builtinSlashCommandNames());
    const names = new Map(pluginRegistry.plugins.map((plugin) => [plugin.id, plugin.name]));
    const lines = pluginRegistry.conflicts.map((conflict) =>
      t(`conflicts.${conflict.kind}`, {
        value: conflict.value,
        plugin: names.get(conflict.pluginId) ?? conflict.pluginId,
        other: names.get(conflict.otherPluginId) ?? conflict.otherPluginId,
      }),
    );
    for (const resolved of pluginRegistry.commands) {
      const slash = commandSlashName(resolved).toLowerCase();
      if (builtins.has(slash)) {
        lines.push(
          t('conflicts.builtin', {
            value: slash,
            plugin: resolved.plugin.name,
          }),
        );
      }
    }
    return [...new Set(lines)];
  }, [pluginRegistry.commands, pluginRegistry.conflicts, pluginRegistry.plugins, t]);

  useEffect(() => {
    if (tab !== 'discover' || discoveryRequested.current) return;
    discoveryRequested.current = true;
    if (!usePluginStore.getState().store) void usePluginStore.getState().refreshStore();
  }, [tab]);

  useEffect(() => {
    if (tab !== 'updates' || updatesRequested.current) return;
    updatesRequested.current = true;
    void usePluginStore.getState().checkUpdates();
  }, [tab]);

  const plugins = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return snapshot.plugins;
    return snapshot.plugins.filter(
      (plugin) =>
        plugin.name.toLowerCase().includes(needle) ||
        plugin.id.toLowerCase().includes(needle) ||
        plugin.publisherName.toLowerCase().includes(needle) ||
        plugin.description.toLowerCase().includes(needle),
    );
  }, [snapshot.plugins, query]);

  const discover = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = store?.plugins ?? [];
    if (!needle) return list;
    return list.filter(
      (plugin) =>
        plugin.name.toLowerCase().includes(needle) ||
        plugin.id.toLowerCase().includes(needle) ||
        plugin.summary.toLowerCase().includes(needle),
    );
  }, [store, query]);

  const openFilePicker = useCallback(async () => {
    try {
      const selection = await open({
        multiple: false,
        title: t('picker.packageTitle'),
        filters: [{ name: 'Zylara plugin', extensions: ['zplugin'] }],
      });
      const path = Array.isArray(selection) ? selection[0] : selection;
      if (!path) return;
      const inspection = await usePluginStore.getState().inspectPackage(path);
      const installed = installedFor(snapshot.plugins, inspection.manifest.id);
      const mode = installed && installed.version !== inspection.manifest.version ? 'update' : 'install';
      setConsent({ kind: 'file', path, inspection, mode });
    } catch (error) {
      toast.error(t('errors.inspectFailed'), { description: String(error) });
    }
  }, [snapshot.plugins, t]);

  const openFolderPicker = useCallback(async () => {
    try {
      const selection = await open({
        directory: true,
        multiple: false,
        title: t('picker.folderTitle'),
      });
      const path = Array.isArray(selection) ? selection[0] : selection;
      if (!path) return;
      const inspection = await api.inspectPluginFolder(path);
      setConsent({ kind: 'folder', path, inspection });
    } catch (error) {
      toast.error(t('errors.inspectFailed'), { description: String(error) });
    }
  }, [t]);

  const inspectUrlValue = useCallback(
    async (raw: string) => {
      const url = raw.trim();
      if (!url) return;
      setUrlBusy(true);
      try {
        const inspection = await api.inspectPluginUrl(url);
        setConsent({ kind: 'url', url, inspection });
      } catch (error) {
        toast.error(t('errors.inspectFailed'), { description: String(error) });
      } finally {
        setUrlBusy(false);
      }
    },
    [t],
  );

  const inspectUrl = useCallback(async () => {
    const url = urlValue.trim();
    if (!url) return;
    setUrlDialog(false);
    await inspectUrlValue(url);
  }, [inspectUrlValue, urlValue]);

  useEffect(() => {
    const onDeepLink = (event: Event) => {
      const detail: unknown = event instanceof CustomEvent ? event.detail : null;
      const url =
        typeof detail === 'string'
          ? detail
          : detail && typeof detail === 'object' && 'url' in detail && typeof detail.url === 'string'
            ? detail.url
            : null;
      if (url) void inspectUrlValue(url);
    };
    window.addEventListener('zylara:plugin-deep-link', onDeepLink);
    return () => window.removeEventListener('zylara:plugin-deep-link', onDeepLink);
  }, [inspectUrlValue]);

  useEffect(() => {
    const onInstallFile = () => void openFilePicker();
    window.addEventListener('zylara:plugin-install-file', onInstallFile);
    return () => window.removeEventListener('zylara:plugin-install-file', onInstallFile);
  }, [openFilePicker]);

  useEffect(() => {
    const onDrop = (event: Event) => {
      const detail: unknown = event instanceof CustomEvent ? event.detail : null;
      if (!detail || typeof detail !== 'object' || !('paths' in detail)) return;
      const paths = Array.isArray(detail.paths)
        ? detail.paths.filter((path): path is string => typeof path === 'string')
        : [];
      const first = paths.find((path) => path.toLowerCase().endsWith('.zplugin'));
      if (!first) return;
      void usePluginStore
        .getState()
        .inspectPackage(first)
        .then((inspection) => {
          const installed = installedFor(snapshot.plugins, inspection.manifest.id);
          setConsent({
            kind: 'file',
            path: first,
            inspection,
            mode:
              installed && installed.version !== inspection.manifest.version
                ? 'update'
                : 'install',
          });
        })
        .catch((error) => toast.error(t('errors.inspectFailed'), { description: String(error) }));
    };
    window.addEventListener('zylara:plugin-drop', onDrop);
    return () => window.removeEventListener('zylara:plugin-drop', onDrop);
  }, [snapshot.plugins, t]);

  const consentData: PluginConsentData | null = useMemo(() => {
    if (!consent) return null;
    if (consent.kind === 'store') {
      const candidate = consent.candidate;
      const keyPlugin = publisherKeyPluginFor(
        snapshot.plugins,
        candidate.id,
        candidate.publisher.id,
      );
      return {
        id: candidate.id,
        name: candidate.name,
        version: candidate.version,
        publisher: candidate.publisher.name,
        signatureStatus: 'verified',
        permissions: candidate.permissions,
        trusted: candidate.permissions.some((permission) =>
          permission.startsWith('unsafe.renderer'),
        ),
        engineOk: true,
        keyChanged: Boolean(
          keyPlugin?.keyFingerprint &&
            candidate.keyFingerprint &&
            keyPlugin.keyFingerprint !== candidate.keyFingerprint,
        ),
        keyFingerprint: candidate.keyFingerprint,
        previousKeyFingerprint: keyPlugin?.keyFingerprint,
      };
    }
    if (consent.kind === 'update') {
      const installed = installedFor(snapshot.plugins, consent.update.pluginId);
      return {
        id: consent.update.pluginId,
        name: consent.update.name,
        version: consent.update.latestVersion,
        publisher: t('store.publisherUnknown'),
        signatureStatus: 'verified',
        permissions: consent.update.permissions,
        newPermissions: consent.update.newPermissions,
        trusted: consent.update.permissions.some((permission) =>
          permission.startsWith('unsafe.renderer'),
        ),
        engineOk: true,
        keyChanged: Boolean(
          installed?.keyFingerprint &&
            consent.update.keyFingerprint &&
            installed.keyFingerprint !== consent.update.keyFingerprint,
        ),
        keyFingerprint: consent.update.keyFingerprint,
        previousKeyFingerprint: installed?.keyFingerprint,
      };
    }
    if (consent.kind === 'enable') {
      const installed = installedFor(snapshot.plugins, consent.pluginId);
      if (!installed) return null;
      const declared = installed.permissions.map((permission) => permission.id);
      const missing = installed.permissions
        .filter((permission) => !permission.granted)
        .map((permission) => permission.id);
      return {
        id: installed.id,
        name: installed.name,
        version: installed.version,
        publisher: installed.publisherName,
        signatureStatus: installed.signatureStatus,
        permissions: declared,
        newPermissions: missing,
        trusted: installed.trusted,
        engineOk: true,
        keyChanged: false,
      };
    }
    return consentFromInspection(
      consent.inspection,
      [],
      publisherKeyPluginFor(
        snapshot.plugins,
        consent.inspection.manifest.id,
        consent.inspection.publisherId,
      ),
    );
  }, [consent, snapshot.plugins, t]);

  const consentMode: 'install' | 'update' =
    consent?.kind === 'update' || (consent?.kind === 'file' && consent.mode === 'update')
      ? 'update'
      : 'install';

  const confirmConsent = async (
    permissions: string[],
    allowUnsigned: boolean,
    allowKeyRotation: boolean,
  ) => {
    if (!consent) return;
    setConsentBusy(true);
    try {
      if (consent.kind === 'file') {
        await usePluginStore
          .getState()
          .installPackage(consent.path, permissions, allowUnsigned, allowKeyRotation);
      } else if (consent.kind === 'folder') {
        await usePluginStore.getState().installFolder(consent.path, permissions);
      } else if (consent.kind === 'url') {
        await usePluginStore
          .getState()
          .installUrl(consent.url, permissions, allowUnsigned, allowKeyRotation);
      } else if (consent.kind === 'store') {
        await usePluginStore
          .getState()
          .installFromStore(consent.candidate.id, permissions, allowKeyRotation);
      } else if (consent.kind === 'update') {
        await usePluginStore
          .getState()
          .updatePlugin(consent.update.pluginId, permissions, allowKeyRotation);
      } else if (consent.kind === 'enable') {
        const store = usePluginStore.getState();
        await store.setPermissions(consent.pluginId, permissions);
        await store.setEnabled(consent.pluginId, true);
      }
      toast.success(t('toasts.installComplete'));
      setConsent(null);
      updatesRequested.current = false;
      void usePluginStore.getState().checkUpdates();
    } catch (error) {
      toast.error(t('errors.installFailed'), { description: String(error) });
    } finally {
      setConsentBusy(false);
    }
  };

  const confirmRegistryRotation = async () => {
    if (!registryUrl || rotationBusy || rotationConfirmation.trim() !== registryUrl) return;
    setRotationBusy(true);
    try {
      await usePluginStore
        .getState()
        .rotateRegistryKey(registryUrl, rotationConfirmation.trim());
      setRotationDialog(false);
      setRotationConfirmation('');
      toast.success(t('store.rotated'));
    } catch (error) {
      toast.error(t('errors.actionFailed'), { description: String(error) });
    } finally {
      setRotationBusy(false);
    }
  };

  const togglePlugin = async (plugin: PluginRecord, enabled: boolean) => {
    if (enabled && plugin.permissions.some((permission) => !permission.granted)) {
      // Agent/staging installs (and any plugin with missing grants) need an
      // explicit consent step before enabling; never call setEnabled directly.
      setConsent({ kind: 'enable', pluginId: plugin.id });
      return;
    }
    try {
      await usePluginStore.getState().setEnabled(plugin.id, enabled);
    } catch (error) {
      toast.error(t('errors.toggleFailed'), { description: String(error) });
    }
  };

  return (
    <CatalogPage
      label={t('view.title')}
      icon={<AgentIconTile icon={Puzzle} size="sm" />}
      title={t('view.title')}
      count={t('view.installedCount', { count: snapshot.plugins.length })}
      backLabel={backLabel ?? t('host.back')}
      onBack={handleBack}
      actions={
        <>
          <Slot name="plugins.view.header" />
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Upload aria-hidden="true" className="size-3.5" />}
              onClick={() => void openFilePicker()}
              disabled={busy}
            >
              {t('actions.installFile')}
            </Button>
            {snapshot.devMode ? (
              <Button
                size="sm"
                variant="ghost"
                leftIcon={<FolderOpen aria-hidden="true" className="size-3.5" />}
                onClick={() => void openFolderPicker()}
                disabled={busy}
              >
                {t('actions.installFolder')}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<Link2 aria-hidden="true" className="size-3.5" />}
              onClick={() => setUrlDialog(true)}
            >
              {t('actions.installUrl')}
            </Button>
            <IconButton
              label={t('actions.settings')}
              title={t('actions.settings')}
              onClick={() => setSettingsOpen('plugins')}
            >
              <Settings aria-hidden="true" className="size-4" />
            </IconButton>
          </div>
        </>
      }
    >
      <CatalogBody className="px-5 py-4" contentClassName="gap-4">
        <PluginToolbar>
          <CatalogSearchRow
            value={query}
            onChange={setQuery}
            label={t('view.searchPlaceholder')}
            loading={tab === 'discover' ? storeLoading : tab === 'updates' ? updatesLoading : false}
            trailing={
              <>
                <IconButton
                  size="sm"
                  label={t('actions.refresh')}
                  title={t('actions.refresh')}
                  onClick={() => void usePluginStore.getState().reload()}
                >
                  <RefreshCw aria-hidden="true" className="size-3.5" />
                </IconButton>
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<FolderOpen aria-hidden="true" className="size-3.5" />}
                  onClick={() =>
                    void api.openPluginsDir().catch((error) => toast.error(String(error)))
                  }
                >
                  {t('actions.openFolder')}
                </Button>
              </>
            }
          />
        </PluginToolbar>

        <PluginExperimentalNotice />

        {snapshot.safeMode ? (
          <PluginNotice
            tone="warning"
            icon={AlertTriangle}
            title={t('safeMode.title')}
            action={
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void usePluginStore
                    .getState()
                    .leaveSafeMode()
                    .then(() => usePluginStore.getState().reload())
                    .catch((error) => toast.error(String(error)))
                }
              >
                {t('safeMode.recover')}
              </Button>
            }
          >
            <p>{t('safeMode.body')}</p>
          </PluginNotice>
        ) : null}

        {loadError ? (
          <PluginNotice tone="danger" icon={AlertTriangle} title={t('errors.loadFailed')}>
            <p className="break-words">{loadError}</p>
          </PluginNotice>
        ) : null}

        {conflictMessages.length > 0 ? (
          <PluginNotice tone="warning" icon={AlertTriangle} title={t('conflicts.title')}>
            <ul className="flex list-disc flex-col gap-0.5 pl-4">
              {conflictMessages.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </PluginNotice>
        ) : null}

        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as typeof tab)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsList className="mb-4 w-fit shrink-0">
            <TabsTrigger value="installed">
              {t('tabs.installed')}
              <span className="tabular-nums text-[10px] text-foreground-subtle">
                {snapshot.plugins.length}
              </span>
            </TabsTrigger>
            <TabsTrigger value="discover">{t('tabs.discover')}</TabsTrigger>
            <TabsTrigger value="updates">
              {t('tabs.updates')}
              {updates.length > 0 ? (
                <span className="rounded-full bg-accent px-1.5 text-[10px] tabular-nums text-accent-foreground">
                  {updates.length}
                </span>
              ) : null}
            </TabsTrigger>
          </TabsList>

        <div className="min-h-0 flex-1">
          <TabsContent value="installed">
            {plugins.length === 0 ? (
              <PluginEmptyState
                icon={Puzzle}
                title={t('empty.installedTitle')}
                body={t('empty.installedBody')}
                action={
                  <>
                    <Button
                      size="sm"
                      variant="primary"
                      leftIcon={<Upload aria-hidden="true" className="size-3.5" />}
                      onClick={() => void openFilePicker()}
                    >
                      {t('actions.installFile')}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setTab('discover')}>
                      {t('tabs.discover')}
                    </Button>
                  </>
                }
              />
            ) : (
              <CatalogGrid className="2xl:grid-cols-3">
                {plugins.map((plugin) => (
                  <PluginCard
                    key={plugin.id}
                    plugin={plugin}
                    busy={busy}
                    onOpen={() => setDetailId(plugin.id)}
                    onToggle={(enabled) => void togglePlugin(plugin, enabled)}
                  />
                ))}
              </CatalogGrid>
            )}
          </TabsContent>

          <TabsContent value="discover">
            {storeLoading ? (
              <PluginSkeletonGrid />
            ) : storeError || !settings.pluginRegistryUrl ? (
              <PluginEmptyState
                icon={Link2}
                title={t('store.unavailableTitle')}
                body={
                  storeError
                    ? registryKeyChanged
                      ? t('store.keyChangedBody', { error: storeError })
                      : t('store.unavailableBody', { error: storeError })
                    : t('store.configureBody')
                }
                action={
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setSettingsOpen('plugins')}
                    >
                      {t('actions.settings')}
                    </Button>
                    {settings.pluginRegistryUrl && registryKeyChanged ? (
                      <Button
                        size="sm"
                        variant="primary"
                        leftIcon={<KeyRound aria-hidden="true" className="size-3.5" />}
                        onClick={() => {
                          setRotationConfirmation('');
                          setRotationDialog(true);
                        }}
                      >
                        {t('store.rotateKey')}
                      </Button>
                    ) : null}
                    {settings.pluginRegistryUrl ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<RefreshCw aria-hidden="true" className="size-3.5" />}
                        onClick={() => void usePluginStore.getState().refreshStore(true)}
                      >
                        {t('actions.retry')}
                      </Button>
                    ) : null}
                  </>
                }
              />
            ) : discover.length === 0 ? (
              <PluginEmptyState icon={Search} title={t('empty.discover')} />
            ) : (
              <CatalogGrid className="2xl:grid-cols-3">
                {discover.map((candidate) => {
                  const installed = installedFor(snapshot.plugins, candidate.id);
                  const isNewer = Boolean(
                    installed && pluginVersionIsNewer(candidate.version, installed.version),
                  );
                  const disabled =
                    busy ||
                    Boolean(installed && !isNewer) ||
                    candidate.yanked ||
                    Boolean(
                      store?.revoked.some(
                        (entry) =>
                          entry.id === candidate.id && entry.version === candidate.version,
                      ),
                    );
                  return (
                    <StorePluginCard
                      key={candidate.id}
                      candidate={candidate}
                      installed={installed}
                      isNewer={isNewer}
                      disabled={disabled}
                      onAction={() => {
                        if (installed) {
                          const update = updates.find(
                            (entry) => entry.pluginId === candidate.id,
                          );
                          if (update) {
                            setConsent({ kind: 'update', update });
                            return;
                          }
                        }
                        setConsent({ kind: 'store', candidate });
                      }}
                    />
                  );
                })}
              </CatalogGrid>
            )}
          </TabsContent>

          <TabsContent value="updates">
            {updatesLoading ? (
              <PluginSkeletonGrid />
            ) : updates.length === 0 ? (
              <PluginEmptyState
                icon={RefreshCw}
                title={t('empty.updatesTitle')}
                body={t('empty.updatesBody')}
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void usePluginStore.getState().checkUpdates(true)}
                  >
                    {t('actions.checkNow')}
                  </Button>
                }
              />
            ) : (
              <CatalogGrid className="2xl:grid-cols-3">
                {updates.map((update) => (
                  <UpdatePluginCard
                    key={update.pluginId}
                    update={update}
                    busy={busy}
                    onUpdate={() => setConsent({ kind: 'update', update })}
                  />
                ))}
              </CatalogGrid>
            )}
          </TabsContent>
        </div>
      </Tabs>
      </CatalogBody>

      <div className="shrink-0 border-t border-border px-6 py-2 text-[11px] text-foreground-subtle">
        {settings.pluginRegistryUrl
          ? t('footer.registry', { url: settings.pluginRegistryUrl })
          : t('footer.noRegistry')}
      </div>

      <ComponentSlot
        name="plugins.detail"
        fallback={PluginDetailDialog as unknown as PluginComponent}
        props={{ pluginId: detailId, onClose: () => setDetailId(null) }}
      />

      <PluginConsentDialog
        open={consent !== null}
        onOpenChange={(open) => !open && setConsent(null)}
        data={consentData}
        busy={consentBusy || busy}
        mode={consentMode}
        devMode={snapshot.devMode}
        onConfirm={(permissions, allowUnsigned, allowKeyRotation) =>
          void confirmConsent(permissions, allowUnsigned, allowKeyRotation)
        }
      />

      <Dialog open={urlDialog} onOpenChange={setUrlDialog}>
        <DialogContent className="w-[520px] max-w-[calc(100vw-2rem)]" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle className="text-[15px]">{t('url.title')}</DialogTitle>
            <DialogDescription className="text-[12px] text-foreground-muted">
              {t('url.description')}
            </DialogDescription>
          </DialogHeader>
          <Input
            value={urlValue}
            onChange={(event) => setUrlValue(event.target.value)}
            placeholder={t('url.placeholder')}
            autoFocus
          />
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setUrlDialog(false)}>
              {t('consent.cancel')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={urlBusy || !urlValue.trim()}
              onClick={() => void inspectUrl()}
            >
              {urlBusy ? t('url.inspecting') : t('url.inspect')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rotationDialog} onOpenChange={setRotationDialog}>
        <DialogContent className="w-[520px] max-w-[calc(100vw-2rem)]" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle className="text-[15px]">{t('store.rotationTitle')}</DialogTitle>
            <DialogDescription className="text-[12px] text-foreground-muted">
              {t('store.rotationDescription')}
            </DialogDescription>
          </DialogHeader>
          <p className="break-all rounded-xl bg-surface/80 px-3 py-2 font-mono text-[11px] text-foreground-muted">
            {registryUrl}
          </p>
          <Input
            value={rotationConfirmation}
            onChange={(event) => setRotationConfirmation(event.target.value)}
            placeholder={t('store.rotationPlaceholder')}
            aria-label={t('store.rotationPlaceholder')}
            autoFocus
          />
          <DialogFooter>
            <Button
              variant="ghost"
              size="sm"
              disabled={rotationBusy}
              onClick={() => setRotationDialog(false)}
            >
              {t('consent.cancel')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={rotationBusy}
              disabled={
                rotationBusy ||
                !registryUrl ||
                rotationConfirmation.trim() !== registryUrl
              }
              onClick={() => void confirmRegistryRotation()}
            >
              {rotationBusy ? t('store.rotating') : t('store.rotationConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </CatalogPage>
  );
}

export default PluginsView;
