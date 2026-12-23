/**
 * Installed plugin detail: identity, signature, permissions, tools, prompt,
 * skills, logs, secrets, theme and lifecycle actions.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Copy,
  ExternalLink,
  FolderOpen,
  KeyRound,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShieldQuestion,
  Trash2,
} from 'lucide-react';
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
  Input,
  ScrollArea,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Spinner,
} from '@/components/ui';
import { AgentIconTile } from '@/components/agents/AgentSurfaces';
import { api } from '@/lib/api';
import { openExternalUrl } from '@/components/chat/external';
import { PluginSlot } from './PluginHosts';
import { PluginConsentDialog, type PluginConsentData } from './PluginConsentDialog';
import { openPluginPanel, openPluginView } from '@/lib/plugins/host';
import { pluginIcon } from '@/lib/plugins/icons';
import { pluginLabel, pluginContributesUi, usePluginRegistry } from '@/lib/plugins/registry';
import { usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { usePluginStore } from '@/lib/plugins/store';
import { BUILTIN_THEME_ID, useThemeStore } from '@/lib/store/themeStore';
import { useUiStore } from '@/lib/store/uiStore';
import { copyText } from '@/lib/utils';
import type {
  PluginAuditRow,
  PluginLogRow,
  PluginRecord,
  PluginRisk,
  PluginToolCallRow,
  PluginUpdateInfo,
} from '@/lib/plugins/types';
import { pluginIconUrl } from '@/lib/plugins/urls';

const RISK_BADGE_TONE: Record<PluginRisk, 'neutral' | 'warning' | 'danger'> = {
  low: 'neutral',
  medium: 'warning',
  high: 'warning',
  critical: 'danger',
};

function PluginAvatar({ plugin, size = 36 }: { plugin: PluginRecord; size?: number }) {
  const src = pluginIconUrl(plugin.id, plugin.icon);
  const radius = size >= 48 ? 12 : size >= 40 ? 10 : 8;
  if (src) {
    return (
      <span
        className="flex shrink-0 items-center justify-center overflow-hidden bg-surface-hover/70 shadow-sm ring-1 ring-inset ring-border/60"
        style={{ width: size, height: size, borderRadius: radius }}
      >
        <img src={src} alt="" className="size-full object-cover" />
      </span>
    );
  }
  return (
    <span
      className="flex shrink-0 items-center justify-center bg-accent-soft font-semibold text-accent shadow-sm ring-1 ring-inset ring-accent/15"
      style={{ width: size, height: size, borderRadius: radius, fontSize: Math.max(11, Math.round(size * 0.4)) }}
    >
      <span aria-hidden>{plugin.name.slice(0, 1).toUpperCase()}</span>
    </span>
  );
}

function SignaturePill({ status }: { status: string }) {
  const { t } = useTranslation('plugins');
  const verified = status === 'verified';
  const dev = status === 'dev';
  return (
    <Badge tone={verified ? 'success' : dev ? 'accent' : 'warning'} size="md">
      {verified ? (
        <ShieldCheck aria-hidden="true" className="size-3" />
      ) : (
        <ShieldQuestion aria-hidden="true" className="size-3" />
      )}
      {verified
        ? t('signature.verified')
        : dev
          ? t('signature.dev')
          : t('signature.unsigned')}
    </Badge>
  );
}

export function PluginDetailDialog({
  pluginId,
  onClose,
}: {
  pluginId: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation('plugins');
  const plugin = usePluginStore((state) =>
    state.snapshot.plugins.find((candidate) => candidate.id === pluginId),
  );
  const updates = usePluginStore((state) => state.updates);
  const themes = useThemeStore((state) => state.themes);
  const activeId = useThemeStore((state) => state.activeId);
  const registry = usePluginRegistry();
  const pluginUiEnabled = usePluginUiPrefs((state) => state.enabled);
  const setPluginUiEnabled = usePluginUiPrefs((state) => state.setEnabled);
  const [tab, setTab] = useState('overview');
  const [grants, setGrants] = useState<Record<string, boolean>>({});
  const [logs, setLogs] = useState<PluginLogRow[] | null>(null);
  const [audit, setAudit] = useState<PluginAuditRow[] | null>(null);
  const [toolCalls, setToolCalls] = useState<PluginToolCallRow[] | null>(null);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsRevision, setLogsRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [uninstallOpen, setUninstallOpen] = useState(false);
  const [keepData, setKeepData] = useState(true);
  const [secretKey, setSecretKey] = useState('');
  const [secretValue, setSecretValue] = useState('');
  const [secretNames, setSecretNames] = useState<string[]>([]);
  const devMode = usePluginStore((state) => state.snapshot.devMode);
  const [consent, setConsent] = useState<
    { kind: 'enable' } | { kind: 'update'; update: PluginUpdateInfo } | null
  >(null);
  const [consentBusy, setConsentBusy] = useState(false);

  useEffect(() => {
    if (!plugin) return;
    setGrants(
      Object.fromEntries(
        plugin.permissions.map((permission) => [permission.id, permission.granted]),
      ),
    );
    setTab('overview');
    setLogs(null);
    setAudit(null);
    setToolCalls(null);
    setUninstallOpen(false);
    setSecretKey('');
    setSecretValue('');
    setConsent(null);
    setConsentBusy(false);
    void usePluginStore
      .getState()
      .listSecrets(plugin.id)
      .then(setSecretNames)
      .catch(() => setSecretNames([]));
  }, [plugin?.id, plugin?.updatedAt]);

  useEffect(() => {
    if (!plugin || tab !== 'logs') return;
    setLogsLoading(true);
    void Promise.all([
      api.listPluginLogs(plugin.id, 150),
      api.listPluginAudit(plugin.id, 80),
      api.listPluginToolCalls(plugin.id, 80),
    ])
      .then(([nextLogs, nextAudit, nextCalls]) => {
        setLogs(nextLogs);
        setAudit(nextAudit);
        setToolCalls(nextCalls);
      })
      .catch((error) => {
        toast.error(t('detail.logsError'), { description: String(error) });
      })
      .finally(() => setLogsLoading(false));
  }, [plugin?.id, tab, t, logsRevision]);

  const views = useMemo(
    () => registry.views.filter((view) => view.plugin.id === pluginId),
    [registry.views, pluginId],
  );
  const panels = useMemo(
    () => registry.panels.filter((panel) => panel.plugin.id === pluginId),
    [registry.panels, pluginId],
  );
  const settingsTabs = useMemo(
    () => registry.settingsTabs.filter((entry) => entry.plugin.id === pluginId),
    [registry.settingsTabs, pluginId],
  );
  const pluginThemes = useMemo(
    () => themes.filter((entry) => entry.pluginId === pluginId),
    [themes, pluginId],
  );
  const update = updates.find((entry) => entry.pluginId === pluginId);

  if (!plugin || !pluginId) return null;
  const copyDiagnostics = async () => {
    const snapshot = usePluginStore.getState().snapshot;
    const payload = {
      exportedAt: new Date().toISOString(),
      snapshot: {
        safeMode: snapshot.safeMode,
        pluginsEnabled: snapshot.pluginsEnabled,
        allowTrusted: snapshot.allowTrusted,
        devMode: snapshot.devMode,
        configFingerprint: snapshot.configFingerprint,
      },
      plugin: {
        id: plugin.id,
        name: plugin.name,
        version: plugin.version,
        apiVersion: plugin.apiVersion,
        source: plugin.source,
        signatureStatus: plugin.signatureStatus,
        publisherId: plugin.publisherId,
        publisherName: plugin.publisherName,
        keyId: plugin.keyId,
        keyFingerprint: plugin.keyFingerprint,
        trusted: plugin.trusted,
        active: plugin.active,
        enabled: plugin.enabled,
        disabledReason: plugin.disabledReason,
        sizeBytes: plugin.sizeBytes,
        permissions: plugin.permissions,
        tools: plugin.tools,
        promptChars: plugin.promptChars,
        skillRoots: plugin.skillRoots,
        locales: plugin.locales,
      },
      logs: logs ?? [],
      audit: audit ?? [],
      toolCalls: toolCalls ?? [],
    };
    const ok = await copyText(JSON.stringify(payload, null, 2));
    if (ok) toast.success(t('detail.diagnosticsCopied'));
    else toast.error(t('detail.diagnosticsFailed'));
  };

  const run = async (operation: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await operation();
      await usePluginStore.getState().reload();
    } catch (error) {
      toast.error(t('detail.actionFailed'), { description: String(error) });
    } finally {
      setBusy(false);
    }
  };

  const handleUninstall = async () => {
    setBusy(true);
    try {
      await usePluginStore.getState().uninstall(plugin.id, keepData);
      onClose();
    } catch (error) {
      toast.error(t('detail.uninstallFailed'), { description: String(error) });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSecret = async () => {
    if (!secretKey.trim()) return;
    try {
      await usePluginStore.getState().saveSecret(plugin.id, secretKey.trim(), secretValue);
      setSecretKey('');
      setSecretValue('');
      setSecretNames(await usePluginStore.getState().listSecrets(plugin.id));
      toast.success(t('detail.secretSaved'));
    } catch (error) {
      toast.error(t('detail.secretFailed'), { description: String(error) });
    }
  };

  const updateKeyChanged = Boolean(
    update?.keyFingerprint &&
      plugin.keyFingerprint &&
      plugin.keyFingerprint !== update.keyFingerprint,
  );
  const consentData: PluginConsentData | null = useMemo(() => {
    if (!consent) return null;
    return consent.kind === 'update'
      ? {
          id: plugin.id,
          name: plugin.name,
          version: consent.update.latestVersion,
          publisher: plugin.publisherName,
          signatureStatus: 'verified',
          permissions: consent.update.permissions,
          newPermissions: consent.update.newPermissions,
          trusted:
            plugin.trusted ||
            consent.update.permissions.some((permission) =>
              permission.startsWith('unsafe.renderer'),
            ),
          engineOk: true,
          keyChanged: updateKeyChanged,
          keyFingerprint: consent.update.keyFingerprint,
          previousKeyFingerprint: plugin.keyFingerprint,
        }
      : {
          id: plugin.id,
          name: plugin.name,
          version: plugin.version,
          publisher: plugin.publisherName,
          signatureStatus: plugin.signatureStatus,
          permissions: plugin.permissions.map((permission) => permission.id),
          newPermissions: plugin.permissions
            .filter((permission) => !permission.granted)
            .map((permission) => permission.id),
          trusted: plugin.trusted,
          engineOk: true,
          keyChanged: false,
        };
  }, [consent, plugin, updateKeyChanged]);

  const handleToggle = (checked: boolean) => {
    if (checked && plugin.permissions.some((permission) => !permission.granted)) {
      setConsent({ kind: 'enable' });
      return;
    }
    void run(() => usePluginStore.getState().setEnabled(plugin.id, checked));
  };

  const handleUpdate = () => {
    if (!update) return;
    if (update.newPermissions.length > 0 || updateKeyChanged) {
      setConsent({ kind: 'update', update });
      return;
    }
    const granted = plugin.permissions
      .filter((permission) => permission.granted && update.permissions.includes(permission.id))
      .map((permission) => permission.id);
    void run(() => usePluginStore.getState().updatePlugin(plugin.id, granted));
  };

  const confirmConsent = async (
    permissions: string[],
    _allowUnsigned: boolean,
    allowKeyRotation: boolean,
  ) => {
    if (!consent) return;
    setConsentBusy(true);
    try {
      if (consent.kind === 'enable') {
        const store = usePluginStore.getState();
        await store.setPermissions(plugin.id, permissions);
        await store.setEnabled(plugin.id, true);
      } else {
        await usePluginStore.getState().updatePlugin(plugin.id, permissions, allowKeyRotation);
      }
      setConsent(null);
      toast.success(t('toasts.installComplete'));
    } catch (error) {
      toast.error(t('detail.actionFailed'), { description: String(error) });
    } finally {
      setConsentBusy(false);
    }
  };

  return (
    <>
    <Dialog open={Boolean(pluginId)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="h-[620px] w-[760px] max-w-[calc(100vw-2rem)] gap-0 p-0" aria-describedby={undefined}>
        <DialogHeader className="shrink-0 border-b border-border/70 px-5 pb-3 pr-14 pt-5">
          <div className="flex items-start gap-3">
            <PluginAvatar plugin={plugin} size={44} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle className="text-[16px]">{plugin.name}</DialogTitle>
                <span className="font-mono text-[11px] text-foreground-subtle">
                  v{plugin.version}
                </span>
                <SignaturePill status={plugin.signatureStatus} />
                {plugin.trusted ? (
                  <Badge tone="danger" size="md">
                    <AlertTriangle aria-hidden="true" className="size-3" />
                    {t('signature.trusted')}
                  </Badge>
                ) : null}
                {!plugin.active ? (
                  <Badge tone="neutral" size="md">
                    {t('installed.inactive')}
                  </Badge>
                ) : null}
              </div>
              <DialogDescription className="mt-1 text-[12px] leading-relaxed text-foreground-muted">
                {plugin.publisherName} · {plugin.description || t('detail.noDescription')}
              </DialogDescription>
            </div>
            <Switch
              checked={plugin.enabled}
              disabled={busy}
              onCheckedChange={handleToggle}
              aria-label={t('detail.enableAria')}
            />
          </div>
        </DialogHeader>

        <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
          <TabsList className="mx-5 mt-3 w-fit shrink-0">
            <TabsTrigger value="overview">{t('detail.tabs.overview')}</TabsTrigger>
            <TabsTrigger value="permissions">
              {t('detail.tabs.permissions', { count: plugin.permissions.length })}
            </TabsTrigger>
            <TabsTrigger value="content">{t('detail.tabs.content')}</TabsTrigger>
            <TabsTrigger value="logs">{t('detail.tabs.logs')}</TabsTrigger>
            <TabsTrigger value="data">{t('detail.tabs.data')}</TabsTrigger>
          </TabsList>

          <div className="min-h-0 flex-1">
            <ScrollArea className="h-full" type="auto">
              <div className="px-5 py-4">
                <TabsContent value="overview">
                  <div className="flex flex-col gap-4">
                    {plugin.disabledReason ? (
                      <div className="ui-info-card flex items-start gap-3 rounded-2xl bg-surface/80 px-3.5 py-3">
                        <AgentIconTile icon={AlertTriangle} tone="warning" size="md" />
                        <div className="min-w-0">
                          <p className="text-[12px] font-semibold text-foreground">
                            {t('detail.inactiveReason')}
                          </p>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-foreground-muted">
                            {plugin.disabledReason === 'activation_required'
                              ? t('installed.activationRequired')
                              : plugin.disabledReason === 'permissions_incomplete'
                                ? t('installed.permissionsIncomplete')
                                : plugin.disabledReason}
                          </p>
                        </div>
                      </div>
                    ) : null}

                    {!pluginUiEnabled && pluginContributesUi(plugin) ? (
                      <div className="ui-info-card flex items-start gap-3 rounded-2xl bg-surface/80 px-3.5 py-3">
                        <AgentIconTile icon={ShieldQuestion} tone="accent" size="md" />
                        <div className="min-w-0 flex-1">
                          <p className="text-[12px] font-semibold text-foreground">
                            {t('detail.pluginUiOffTitle')}
                          </p>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-foreground-muted">
                            {t('detail.pluginUiOffBody')}
                          </p>
                          <Button
                            size="sm"
                            variant="subtle"
                            className="mt-2"
                            onClick={() => setPluginUiEnabled(true)}
                          >
                            {t('detail.pluginUiOffAction')}
                          </Button>
                        </div>
                      </div>
                    ) : null}

                    <section className="ui-info-card grid grid-cols-2 gap-x-4 gap-y-3.5 rounded-2xl bg-surface/80 p-3.5 text-[12px]">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-foreground-subtle">
                          {t('detail.publisher')}
                        </p>
                        <p className="mt-1 truncate text-foreground">{plugin.publisherName}</p>
                        <p className="truncate font-mono text-[10.5px] text-foreground-subtle">
                          {plugin.publisherId}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-foreground-subtle">
                          {t('detail.installedAt')}
                        </p>
                        <p className="mt-1 text-foreground">
                          {new Date(plugin.installedAt).toLocaleString()}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-foreground-subtle">
                          {t('detail.signature')}
                        </p>
                        <p className="mt-1 break-all font-mono text-[10.5px] text-foreground-muted">
                          {plugin.keyFingerprint
                            ? plugin.keyFingerprint.slice(0, 32)
                            : plugin.keyId || t('signature.none')}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-foreground-subtle">
                          {t('detail.size')}
                        </p>
                        <p className="mt-1 tabular-nums text-foreground">
                          {(plugin.sizeBytes / 1024).toFixed(1)} KiB
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-foreground-subtle">
                          {t('detail.source')}
                        </p>
                        <p className="mt-1 break-all text-foreground">{plugin.source}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-foreground-subtle">
                          {t('detail.apiVersion')}
                        </p>
                        <p className="mt-1 tabular-nums text-foreground">v{plugin.apiVersion}</p>
                      </div>
                    </section>

                    {plugin.homepage ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="subtle"
                        className="w-fit"
                        leftIcon={<ExternalLink aria-hidden="true" className="size-3.5" />}
                        onClick={() => void openExternalUrl(plugin.homepage ?? '')}
                      >
                        {t('detail.homepage')}
                      </Button>
                    ) : null}

                    <section>
                      <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-foreground-subtle">
                        {t('detail.views')}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {[...views, ...panels, ...settingsTabs].length === 0 ? (
                          <span className="text-[12px] text-foreground-muted">
                            {t('detail.noUi')}
                          </span>
                        ) : (
                          views.map((view) => {
                            const Icon = pluginIcon(view.view.icon);
                            return (
                              <button
                                key={view.key}
                                type="button"
                                onClick={() => {
                                  onClose();
                                  openPluginView(plugin, view.view.id);
                                }}
                                className="ui-btn-capsule inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium text-foreground-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                              >
                                <Icon aria-hidden className="size-3.5" />
                                {pluginLabel(plugin, view.view.titleKey, view.view.title)}
                              </button>
                            );
                          })
                        )}
                        {panels.map((panel) => {
                          const Icon = pluginIcon(panel.panel.icon);
                          return (
                            <button
                              key={panel.key}
                              type="button"
                              onClick={() => {
                                onClose();
                                openPluginPanel(plugin, panel.panel.id);
                              }}
                              className="ui-btn-capsule inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium text-foreground-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                            >
                              <Icon aria-hidden className="size-3.5" />
                              {pluginLabel(plugin, panel.panel.titleKey, panel.panel.title)}
                            </button>
                          );
                        })}
                        {settingsTabs.map((tab) => {
                          const Icon = pluginIcon(tab.tab.icon);
                          return (
                            <button
                              key={tab.key}
                              type="button"
                              onClick={() => {
                                onClose();
                                useUiStore
                                  .getState()
                                  .openSettings(`plugin:${tab.key}`);
                              }}
                              className="ui-btn-capsule inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium text-foreground-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                            >
                              <Icon aria-hidden className="size-3.5" />
                              {pluginLabel(plugin, tab.tab.titleKey, tab.tab.title)}
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    {update ? (
                      <div className="ui-info-card flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface/80 px-3.5 py-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <AgentIconTile icon={RefreshCw} tone="accent" size="md" />
                          <div className="min-w-0 text-[12px]">
                            <p className="font-medium text-foreground">
                              {t('detail.updateAvailable', { version: update.latestVersion })}
                            </p>
                            {update.newPermissions.length > 0 ? (
                              <p className="text-[11px] text-warning">
                                {t('detail.newPermissions', {
                                  count: update.newPermissions.length,
                                })}
                              </p>
                            ) : null}
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          leftIcon={<RefreshCw aria-hidden="true" className="size-3.5" />}
                          onClick={handleUpdate}
                        >
                          {t('actions.update')}
                        </Button>
                      </div>
                    ) : null}

                    <section className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy}
                        leftIcon={<FolderOpen aria-hidden="true" className="size-3.5" />}
                        onClick={() => void run(() => usePluginStore.getState().openDir(plugin.id))}
                      >
                        {t('actions.openFolder')}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busy || !plugin.previousVersion}
                        leftIcon={<RotateCcw aria-hidden="true" className="size-3.5" />}
                        onClick={() =>
                          void run(() => usePluginStore.getState().rollback(plugin.id))
                        }
                      >
                        {t('actions.rollback', { version: plugin.previousVersion ?? '—' })}
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={busy}
                        leftIcon={<Trash2 aria-hidden="true" className="size-3.5" />}
                        onClick={() => setUninstallOpen(true)}
                      >
                        {t('actions.uninstall')}
                      </Button>
                    </section>

                    {uninstallOpen ? (
                      <section className="rounded-2xl bg-danger-soft/25 p-3.5 ring-1 ring-inset ring-danger/20">
                        <div className="flex items-start gap-3">
                          <AgentIconTile icon={AlertTriangle} tone="danger" size="md" />
                          <div className="min-w-0 flex-1">
                            <p className="text-[12px] font-semibold text-danger">
                              {t('detail.uninstallTitle', { name: plugin.name })}
                            </p>
                            <label className="mt-2 flex cursor-pointer items-center gap-2 text-[12px] text-foreground-muted">
                              <input
                                type="checkbox"
                                checked={keepData}
                                onChange={(event) => setKeepData(event.target.checked)}
                              />
                              {t('detail.keepData')}
                            </label>
                            <div className="mt-3 flex justify-end gap-2">
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setUninstallOpen(false)}
                              >
                                {t('consent.cancel')}
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={busy}
                                onClick={() => void handleUninstall()}
                              >
                                {t('actions.uninstall')}
                              </Button>
                            </div>
                          </div>
                        </div>
                      </section>
                    ) : null}
                  </div>
                </TabsContent>

                <TabsContent value="permissions">
                  <div className="flex flex-col gap-3">
                    <p className="ui-info-card rounded-2xl bg-surface/80 px-3.5 py-2.5 text-[12px] leading-relaxed text-foreground-muted">
                      {t('detail.permissionsHint')}
                    </p>
                    {plugin.permissions.map((permission) => (
                      <label
                        key={permission.id}
                        className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-surface-hover/40 px-3 py-2.5 ring-1 ring-inset ring-border/45 transition-colors hover:bg-surface-hover/60"
                      >
                        <input
                          type="checkbox"
                          checked={grants[permission.id] ?? false}
                          onChange={(event) =>
                            setGrants((current) => ({
                              ...current,
                              [permission.id]: event.target.checked,
                            }))
                          }
                          className="mt-0.5"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <code className="text-[11px] font-medium text-foreground">
                              {permission.id}
                            </code>
                            <Badge tone={RISK_BADGE_TONE[permission.risk]}>
                              {t(`risk.${permission.risk}`)}
                            </Badge>
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-relaxed text-foreground-muted">
                            {permission.description}
                          </span>
                        </span>
                      </label>
                    ))}
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={busy}
                        onClick={() =>
                          void run(() =>
                            usePluginStore
                              .getState()
                              .setPermissions(
                                plugin.id,
                                Object.entries(grants)
                                  .filter(([, granted]) => granted)
                                  .map(([permission]) => permission),
                              ),
                          )
                        }
                      >
                        {t('detail.savePermissions')}
                      </Button>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="content">
                  <div className="flex flex-col gap-5">
                    <section>
                      <h3 className="text-[12px] font-semibold text-foreground">
                        {t('detail.toolsTitle', { count: plugin.tools.length })}
                      </h3>
                      {plugin.tools.length === 0 ? (
                        <p className="mt-1.5 text-[12px] text-foreground-muted">
                          {t('detail.noTools')}
                        </p>
                      ) : (
                        <ul className="mt-2 flex flex-col gap-1.5">
                          {plugin.tools.map((tool) => (
                            <li
                              key={tool.wireName}
                              className="rounded-xl bg-surface-hover/40 px-3 py-2.5 ring-1 ring-inset ring-border/45"
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                <code className="text-[11px] font-medium text-foreground">
                                  {tool.wireName}
                                </code>
                                <Badge tone="neutral">{tool.risk}</Badge>
                                <span className="text-[10.5px] text-foreground-subtle">
                                  {tool.profiles.join(' + ')}
                                </span>
                              </div>
                              <p className="mt-1 text-[11px] leading-relaxed text-foreground-muted">
                                {tool.description}
                              </p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    <section>
                      <h3 className="text-[12px] font-semibold text-foreground">
                        {t('detail.promptTitle')}
                      </h3>
                      {plugin.prompt ? (
                        <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded-xl bg-code-bg/60 p-3 text-[11px] leading-relaxed text-foreground-muted ring-1 ring-inset ring-border/50">
                          {plugin.prompt}
                        </pre>
                      ) : (
                        <p className="mt-1.5 text-[12px] text-foreground-muted">
                          {t('detail.noPrompt')}
                        </p>
                      )}
                    </section>

                    <section>
                      <h3 className="text-[12px] font-semibold text-foreground">
                        {t('detail.skillsTitle')}
                      </h3>
                      {plugin.skillRoots.length === 0 ? (
                        <p className="mt-1.5 text-[12px] text-foreground-muted">
                          {t('detail.noSkills')}
                        </p>
                      ) : (
                        <ul className="mt-2 flex flex-col gap-1.5 text-[11px] font-mono text-foreground-muted">
                          {plugin.skillRoots.map((root) => (
                            <li
                              key={root}
                              className="break-all rounded-lg bg-surface-hover/40 px-2.5 py-1.5 ring-1 ring-inset ring-border/45"
                            >
                              {root}
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  </div>
                </TabsContent>

                <TabsContent value="logs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="min-w-0 flex-1 text-[12px] leading-relaxed text-foreground-muted">
                      {t('detail.logsHint')}
                    </p>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={logsLoading}
                        leftIcon={<Copy aria-hidden="true" className="size-3.5" />}
                        onClick={() => void copyDiagnostics()}
                      >
                        {t('detail.copyDiagnostics')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={logsLoading}
                        leftIcon={<RefreshCw aria-hidden="true" className="size-3.5" />}
                        onClick={() => setLogsRevision((value) => value + 1)}
                      >
                        {t('actions.refresh')}
                      </Button>
                    </div>
                  </div>
                  {logsLoading ? (
                    <div className="flex justify-center py-8">
                      <Spinner />
                    </div>
                  ) : (
                    <div className="mt-3 flex flex-col gap-4">
                      <section>
                        <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-foreground-subtle">
                          {t('detail.logs')}
                        </h3>
                        <div className="mt-2 flex flex-col gap-1.5">
                          {(logs ?? []).length === 0 ? (
                            <p className="text-[12px] text-foreground-muted">
                              {t('detail.noLogs')}
                            </p>
                          ) : (
                            logs?.map((row) => (
                              <div
                                key={row.id}
                                className="flex items-start gap-2 rounded-lg bg-surface-hover/40 px-2.5 py-1.5 text-[11px] ring-1 ring-inset ring-border/40"
                              >
                                <span className="w-14 shrink-0 text-foreground-subtle">
                                  {row.level}
                                </span>
                                <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-foreground-muted">
                                  {row.message}
                                </span>
                                <span className="shrink-0 text-[10px] tabular-nums text-foreground-subtle">
                                  {new Date(row.createdAt).toLocaleTimeString()}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      </section>
                      <section>
                        <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-foreground-subtle">
                          {t('detail.audit')}
                        </h3>
                        <div className="mt-2 flex flex-col gap-1.5">
                          {(audit ?? []).length === 0 ? (
                            <p className="text-[12px] text-foreground-muted">
                              {t('detail.noAudit')}
                            </p>
                          ) : (
                            audit?.map((row) => (
                              <div
                                key={row.id}
                                className="flex items-center gap-2 rounded-lg bg-surface-hover/40 px-2.5 py-1.5 text-[11px] ring-1 ring-inset ring-border/40"
                              >
                                <code className="min-w-0 flex-1 truncate text-foreground-muted">
                                  {row.capability}
                                </code>
                                <span className="shrink-0 text-foreground-subtle">
                                  {row.decision}
                                </span>
                                <span className="shrink-0 text-[10px] tabular-nums text-foreground-subtle">
                                  {new Date(row.createdAt).toLocaleTimeString()}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      </section>
                      <section>
                        <h3 className="text-[10.5px] font-semibold uppercase tracking-wider text-foreground-subtle">
                          {t('detail.toolCalls')}
                        </h3>
                        <div className="mt-2 flex flex-col gap-1.5">
                          {(toolCalls ?? []).length === 0 ? (
                            <p className="text-[12px] text-foreground-muted">
                              {t('detail.noToolCalls')}
                            </p>
                          ) : (
                            toolCalls?.map((row) => (
                              <div
                                key={row.id}
                                className="flex items-center gap-2 rounded-lg bg-surface-hover/40 px-2.5 py-1.5 text-[11px] ring-1 ring-inset ring-border/40"
                              >
                                <code className="min-w-0 flex-1 truncate text-foreground-muted">
                                  {row.tool}
                                </code>
                                <span className="shrink-0 text-foreground-subtle">
                                  {row.status}
                                  {row.durationMs != null ? ` · ${row.durationMs} ms` : ''}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      </section>
                    </div>
                  )}
                </TabsContent>

                <TabsContent value="data">
                  <div className="flex flex-col gap-5">
                    <section className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={<FolderOpen aria-hidden="true" className="size-3.5" />}
                        onClick={() => void run(() => usePluginStore.getState().openDir(plugin.id))}
                      >
                        {t('actions.openFolder')}
                      </Button>
                      <code className="max-w-full break-all rounded-lg bg-surface-hover/40 px-2.5 py-1.5 text-[10.5px] text-foreground-subtle ring-1 ring-inset ring-border/45">
                        {plugin.root}
                      </code>
                    </section>

                    <section className="ui-info-card flex items-center justify-between gap-3 rounded-2xl bg-surface/80 px-3.5 py-3">
                      <span className="text-[12px] text-foreground">
                        {t('detail.autoUpdate')}
                      </span>
                      <Switch
                        checked={plugin.autoUpdate}
                        onCheckedChange={(checked) =>
                          void run(() =>
                            usePluginStore.getState().setAutoUpdate(plugin.id, checked),
                          )
                        }
                      />
                    </section>

                    <section>
                      <h3 className="flex items-center gap-1.5 text-[12px] font-semibold text-foreground">
                        <KeyRound aria-hidden className="size-3.5 text-accent" />
                        {t('detail.secretsTitle')}
                      </h3>
                      <p className="mt-1 text-[11px] leading-relaxed text-foreground-muted">
                        {t('detail.secretsHint')}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[11px] text-foreground-muted">
                        {secretNames.length === 0 ? (
                          <span className="text-[11.5px] font-sans text-foreground-muted">
                            {t('detail.noSecrets')}
                          </span>
                        ) : (
                          secretNames.map((name) => (
                            <span
                              key={name}
                              className="rounded-lg bg-surface-hover/40 px-2.5 py-1 text-[11px] ring-1 ring-inset ring-border/45"
                            >
                              {name}
                            </span>
                          ))
                        )}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Input
                          value={secretKey}
                          onChange={(event) => setSecretKey(event.target.value)}
                          placeholder={t('detail.secretKey')}
                          className="h-9 w-40 text-[12px]"
                        />
                        <Input
                          value={secretValue}
                          onChange={(event) => setSecretValue(event.target.value)}
                          placeholder={t('detail.secretValue')}
                          type="password"
                          autoComplete="off"
                          className="h-9 w-56 text-[12px]"
                        />
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={!secretKey.trim()}
                          onClick={() => void handleSaveSecret()}
                        >
                          {t('actions.save')}
                        </Button>
                      </div>
                    </section>

                    <section>
                      <h3 className="text-[12px] font-semibold text-foreground">
                        {t('detail.themesTitle')}
                      </h3>
                      {pluginThemes.length === 0 ? (
                        <p className="mt-1.5 text-[12px] text-foreground-muted">
                          {t('detail.noThemes')}
                        </p>
                      ) : (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {pluginThemes.map((entry) => {
                            const selected = activeId === entry.id;
                            return (
                              <Button
                                key={entry.id}
                                size="sm"
                                variant={selected ? 'subtle' : 'secondary'}
                                onClick={() =>
                                  void useThemeStore
                                    .getState()
                                    .setActive(selected ? BUILTIN_THEME_ID : entry.id)
                                }
                              >
                                {entry.name}
                              </Button>
                            );
                          })}
                          {pluginThemes.some((entry) => entry.id === activeId) ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                void useThemeStore.getState().setActive(BUILTIN_THEME_ID)
                              }
                            >
                              {t('detail.resetTheme')}
                            </Button>
                          ) : null}
                        </div>
                      )}
                    </section>
                  </div>
                </TabsContent>
              </div>
            </ScrollArea>
          </div>
        </Tabs>

        <DialogFooter className="shrink-0 border-t border-border px-5 py-3">
          <div className="mr-auto min-w-0">
            <PluginSlot
              slot="plugins.detail.actions"
              context={{ pluginId: plugin.id }}
              compact
              onlyPluginId={plugin.id}
            />
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t('host.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <PluginConsentDialog
      open={consent !== null}
      onOpenChange={(open) => !open && setConsent(null)}
      data={consentData}
      busy={consentBusy || busy}
      mode={consent?.kind === 'update' ? 'update' : 'install'}
      devMode={devMode}
      onConfirm={(permissions, allowUnsigned, allowKeyRotation) =>
        void confirmConsent(permissions, allowUnsigned, allowKeyRotation)
      }
    />
    </>
  );
}

export { PluginAvatar, SignaturePill };
