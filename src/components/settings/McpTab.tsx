import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Pencil,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { toast } from 'sonner';

import { api } from '@/lib/api';
import { openExternal } from '@/lib/genui/open-external';
import type {
  LoginChallenge,
  McpServerInput,
  McpServerStatus,
  McpServerSummary,
  McpStatus,
  McpTransportKind,
} from '@/lib/types';
import { cn } from '@/lib/utils';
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
  Label,
  Spinner,
  Switch,
  Textarea,
  type BadgeTone,
} from '@/components/ui';
import { SettingsBlock, SettingsSection } from './shared';

const STATUS_TONE: Record<McpServerStatus, BadgeTone> = {
  connected: 'success',
  error: 'danger',
  disabled: 'neutral',
  idle: 'outline',
  auth_required: 'warning',
};

const HEADER_NAME_PATTERN = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

interface EnvRow {
  key: string;
  value: string;
}

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function McpServerDialog({
  open,
  onOpenChange,
  server,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  server: McpServerSummary | null;
  onSaved: (status: McpStatus) => void;
}) {
  const { t } = useTranslation('settings');
  const formId = useId();
  const [name, setName] = useState('');
  const [transport, setTransport] = useState<McpTransportKind>('stdio');
  const [url, setUrl] = useState('');
  const [command, setCommand] = useState('');
  const [argsText, setArgsText] = useState('');
  const [cwd, setCwd] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [keepEnv, setKeepEnv] = useState<string[]>([]);
  const [envRows, setEnvRows] = useState<EnvRow[]>([]);
  const [keepHeaders, setKeepHeaders] = useState<string[]>([]);
  const [headerRows, setHeaderRows] = useState<EnvRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSaving(false);
    if (server) {
      setName(server.name);
      setTransport(server.transport ?? 'stdio');
      setUrl(server.url ?? '');
      setCommand(server.command);
      setArgsText(server.args.join('\n'));
      setCwd(server.cwd ?? '');
      setEnabled(server.enabled);
      setKeepEnv([...server.envKeys]);
      setKeepHeaders([...(server.headerKeys ?? [])]);
    } else {
      setName('');
      setTransport('stdio');
      setUrl('');
      setCommand('');
      setArgsText('');
      setCwd('');
      setEnabled(true);
      setKeepEnv([]);
      setKeepHeaders([]);
    }
    setEnvRows([]);
    setHeaderRows([]);
  }, [open, server]);

  const toggleKeepEnv = (key: string, keep: boolean) => {
    setError(null);
    setKeepEnv((current) =>
      keep ? [...current.filter((item) => item !== key), key] : current.filter((item) => item !== key),
    );
  };

  const updateEnvRow = (index: number, patch: Partial<EnvRow>) => {
    setError(null);
    setEnvRows((current) =>
      current.map((row, at) => (at === index ? { ...row, ...patch } : row)),
    );
  };

  const updateHeaderRow = (index: number, patch: Partial<EnvRow>) => {
    setError(null);
    setHeaderRows((current) =>
      current.map((row, at) => (at === index ? { ...row, ...patch } : row)),
    );
  };

  const toggleKeepHeader = (key: string, keep: boolean) => {
    setError(null);
    setKeepHeaders((current) =>
      keep ? [...current.filter((item) => item !== key), key] : current.filter((item) => item !== key),
    );
  };

  const submit = async () => {
    const trimmedName = name.trim();
    const trimmedCommand = command.trim();
    const trimmedUrl = url.trim();
    if (!trimmedName) {
      setError(t('mcp.form.errors.name'));
      return;
    }
    if (transport === 'stdio' && !trimmedCommand) {
      setError(t('mcp.form.errors.command'));
      return;
    }
    if (transport === 'http' && !/^https?:\/\//i.test(trimmedUrl)) {
      setError(t('mcp.form.errors.url'));
      return;
    }
    const env: Record<string, string> = {};
    const seenKeys = new Set(keepEnv);
    for (const row of envRows) {
      const key = row.key.trim();
      if (!key && !row.value) continue;
      if (!ENV_KEY_PATTERN.test(key)) {
        setError(t('mcp.form.errors.envKey'));
        return;
      }
      if (seenKeys.has(key)) {
        setError(t('mcp.form.errors.envDuplicate', { key }));
        return;
      }
      if (!row.value) {
        setError(t('mcp.form.errors.envValue', { key }));
        return;
      }
      seenKeys.add(key);
      env[key] = row.value;
    }
    const headers: Record<string, string> = {};
    const seenHeaders = new Set(keepHeaders.map((key) => key.toLowerCase()));
    for (const row of headerRows) {
      const key = row.key.trim();
      if (!key && !row.value) continue;
      if (!HEADER_NAME_PATTERN.test(key)) {
        setError(t('mcp.form.errors.headerName'));
        return;
      }
      if (seenHeaders.has(key.toLowerCase())) {
        setError(t('mcp.form.errors.headerDuplicate', { key }));
        return;
      }
      if (!row.value) {
        setError(t('mcp.form.errors.headerValue', { key }));
        return;
      }
      seenHeaders.add(key.toLowerCase());
      headers[key] = row.value;
    }
    const input: McpServerInput = {
      name: trimmedName,
      transport,
      url: transport === 'http' ? trimmedUrl : null,
      command: transport === 'stdio' ? trimmedCommand : '',
      args:
        transport === 'stdio'
          ? argsText
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter((line) => line.length > 0)
          : [],
      cwd: transport === 'stdio' && cwd.trim() ? cwd.trim() : null,
      enabled,
      env: transport === 'stdio' ? env : {},
      keepEnv: transport === 'stdio' && server ? keepEnv : [],
      headers: transport === 'http' ? headers : {},
      keepHeaders: transport === 'http' && server ? keepHeaders : [],
    };
    setSaving(true);
    setError(null);
    try {
      const status = await api.mcpSaveServer(input);
      onSaved(status);
      toast.success(t('mcp.form.saved', { name: trimmedName }));
      onOpenChange(false);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" className="p-0">
        <DialogHeader className="gap-1 pr-12">
          <DialogTitle>
            {server
              ? t('mcp.form.editTitle', { name: server.name })
              : t('mcp.form.addTitle')}
          </DialogTitle>
          <DialogDescription>{t('mcp.form.description')}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-6 pb-5 pt-1">
          <div className="space-y-1.5">
            <Label htmlFor={`${formId}-name`}>{t('mcp.form.name')}</Label>
            <Input
              id={`${formId}-name`}
              value={name}
              maxLength={64}
              spellCheck={false}
              autoFocus
              disabled={Boolean(server)}
              placeholder={t('mcp.form.namePlaceholder')}
              aria-describedby={`${formId}-name-hint`}
              onChange={(event) => {
                setError(null);
                setName(event.target.value);
              }}
            />
            <p
              id={`${formId}-name-hint`}
              className="text-xs leading-relaxed text-foreground-muted"
            >
              {t('mcp.form.nameHint')}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label>{t('mcp.form.transport')}</Label>
            <div className="flex gap-2" role="group" aria-label={t('mcp.form.transport')}>
              <Button
                type="button"
                size="sm"
                variant={transport === 'stdio' ? 'primary' : 'secondary'}
                aria-pressed={transport === 'stdio'}
                onClick={() => {
                  setError(null);
                  setTransport('stdio');
                }}
              >
                {t('mcp.form.transportStdio')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={transport === 'http' ? 'primary' : 'secondary'}
                aria-pressed={transport === 'http'}
                onClick={() => {
                  setError(null);
                  setTransport('http');
                }}
              >
                {t('mcp.form.transportHttp')}
              </Button>
            </div>
            <p className="text-xs leading-relaxed text-foreground-muted">
              {transport === 'stdio'
                ? t('mcp.form.transportStdioHint')
                : t('mcp.form.transportHttpHint')}
            </p>
          </div>

          {transport === 'stdio' ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor={`${formId}-command`}>{t('mcp.form.command')}</Label>
                <Input
                  id={`${formId}-command`}
                  value={command}
                  maxLength={512}
                  spellCheck={false}
                  placeholder={t('mcp.form.commandPlaceholder')}
                  onChange={(event) => {
                    setError(null);
                    setCommand(event.target.value);
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={`${formId}-args`}>{t('mcp.form.args')}</Label>
                <Textarea
                  id={`${formId}-args`}
                  value={argsText}
                  rows={3}
                  spellCheck={false}
                  placeholder={t('mcp.form.argsPlaceholder')}
                  aria-describedby={`${formId}-args-hint`}
                  onChange={(event) => {
                    setError(null);
                    setArgsText(event.target.value);
                  }}
                />
                <p
                  id={`${formId}-args-hint`}
                  className="text-xs leading-relaxed text-foreground-muted"
                >
                  {t('mcp.form.argsHint')}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={`${formId}-cwd`}>{t('mcp.form.cwd')}</Label>
                <Input
                  id={`${formId}-cwd`}
                  value={cwd}
                  maxLength={1024}
                  spellCheck={false}
                  aria-describedby={`${formId}-cwd-hint`}
                  onChange={(event) => {
                    setError(null);
                    setCwd(event.target.value);
                  }}
                />
                <p
                  id={`${formId}-cwd-hint`}
                  className="text-xs leading-relaxed text-foreground-muted"
                >
                  {t('mcp.form.cwdHint')}
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label htmlFor={`${formId}-url`}>{t('mcp.form.url')}</Label>
                <Input
                  id={`${formId}-url`}
                  value={url}
                  maxLength={2048}
                  spellCheck={false}
                  placeholder={t('mcp.form.urlPlaceholder')}
                  aria-describedby={`${formId}-url-hint`}
                  onChange={(event) => {
                    setError(null);
                    setUrl(event.target.value);
                  }}
                />
                <p
                  id={`${formId}-url-hint`}
                  className="text-xs leading-relaxed text-foreground-muted"
                >
                  {t('mcp.form.urlHint')}
                </p>
              </div>

              <div className="space-y-2 rounded-xl bg-surface px-3 py-3">
                <div>
                  <Label>{t('mcp.form.headers')}</Label>
                  <p className="mt-0.5 text-xs leading-relaxed text-foreground-muted">
                    {t('mcp.form.headersHint')}
                  </p>
                </div>
                {server && (server.headerKeys ?? []).length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground-subtle">
                      {t('mcp.form.headersExisting')}
                    </p>
                    <div className="flex flex-col gap-2">
                      {(server.headerKeys ?? []).map((key) => (
                        <Switch
                          key={key}
                          checked={keepHeaders.includes(key)}
                          label={<code className="font-mono text-[12px]">{key}</code>}
                          description={t('mcp.form.headersKeepHint')}
                          aria-label={t('mcp.form.headersKeep', { key })}
                          onCheckedChange={(checked) => toggleKeepHeader(key, checked)}
                        />
                      ))}
                    </div>
                  </div>
                ) : null}
                {headerRows.length > 0 ? (
                  <div className="space-y-2">
                    {headerRows.map((row, index) => (
                      <div key={index} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
                        <Input
                          value={row.key}
                          spellCheck={false}
                          placeholder={t('mcp.form.headerNewKey')}
                          aria-label={t('mcp.form.headerKeyAria', { index: index + 1 })}
                          onChange={(event) => updateHeaderRow(index, { key: event.target.value })}
                        />
                        <Input
                          type="password"
                          autoComplete="off"
                          value={row.value}
                          placeholder={t('mcp.form.headerNewValue')}
                          aria-label={t('mcp.form.headerValueAria', { index: index + 1 })}
                          onChange={(event) => updateHeaderRow(index, { value: event.target.value })}
                        />
                        <IconButton
                          type="button"
                          size="sm"
                          label={t('mcp.form.headerRemove')}
                          className="hover:text-danger"
                          onClick={() => {
                            setError(null);
                            setHeaderRows((current) => current.filter((_, at) => at !== index));
                          }}
                        >
                          <Trash2 aria-hidden className="size-4" />
                        </IconButton>
                      </div>
                    ))}
                  </div>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  leftIcon={<Plus aria-hidden className="size-4" />}
                  onClick={() => {
                    setError(null);
                    setHeaderRows((current) => [...current, { key: '', value: '' }]);
                  }}
                >
                  {t('mcp.form.headerAdd')}
                </Button>
              </div>
            </>
          )}

          <Switch
            checked={enabled}
            label={t('mcp.form.enabled')}
            description={t('mcp.form.enabledDescription')}
            onCheckedChange={(checked) => setEnabled(checked)}
          />

          {transport === 'stdio' ? (
            <div className="space-y-2 rounded-xl bg-surface px-3 py-3">
              <div>
                <Label>{t('mcp.form.env')}</Label>
                <p className="mt-0.5 text-xs leading-relaxed text-foreground-muted">
                  {t('mcp.form.envHint')}
                </p>
              </div>
              {server && server.envKeys.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground-subtle">
                    {t('mcp.form.envExisting')}
                  </p>
                  <div className="flex flex-col gap-2">
                    {server.envKeys.map((key) => (
                      <Switch
                        key={key}
                        checked={keepEnv.includes(key)}
                        label={<code className="font-mono text-[12px]">{key}</code>}
                        description={t('mcp.form.envKeepHint')}
                        aria-label={t('mcp.form.envKeep', { key })}
                        onCheckedChange={(checked) => toggleKeepEnv(key, checked)}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
              {envRows.length > 0 ? (
                <div className="space-y-2">
                  {envRows.map((row, index) => (
                    <div key={index} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
                      <Input
                        value={row.key}
                        spellCheck={false}
                        placeholder={t('mcp.form.envNewKey')}
                        aria-label={t('mcp.form.envKeyAria', { index: index + 1 })}
                        onChange={(event) => updateEnvRow(index, { key: event.target.value })}
                      />
                      <Input
                        type="password"
                        autoComplete="off"
                        value={row.value}
                        placeholder={t('mcp.form.envNewValue')}
                        aria-label={t('mcp.form.envValueAria', { index: index + 1 })}
                        onChange={(event) => updateEnvRow(index, { value: event.target.value })}
                      />
                      <IconButton
                        type="button"
                        size="sm"
                        label={t('mcp.form.envRemove')}
                        className="hover:text-danger"
                        onClick={() => {
                          setError(null);
                          setEnvRows((current) => current.filter((_, at) => at !== index));
                        }}
                      >
                        <Trash2 aria-hidden className="size-4" />
                      </IconButton>
                    </div>
                  ))}
                </div>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                leftIcon={<Plus aria-hidden className="size-4" />}
                onClick={() => {
                  setError(null);
                  setEnvRows((current) => [...current, { key: '', value: '' }]);
                }}
              >
                {t('mcp.form.envAdd')}
              </Button>
            </div>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] leading-relaxed text-danger"
            >
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
            {t('mcp.form.cancel')}
          </Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>
            {server ? t('mcp.form.save') : t('mcp.form.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Settings → MCP: configures stdio MCP servers without ever receiving env
 * values back from the backend. Discovery/status is cached; the page refreshes
 * connections on mount when servers exist and exposes an explicit Refresh.
 */
export function McpTab() {
  const { t } = useTranslation('settings');
  const [status, setStatus] = useState<McpStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyServer, setBusyServer] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<McpServerSummary | null>(null);
  const [oauthBusy, setOauthBusy] = useState<string | null>(null);
  const [oauthChallenge, setOauthChallenge] = useState<LoginChallenge | null>(null);

  useEffect(() => {
    let disposed = false;
    const load = async () => {
      setLoading(true);
      try {
        const cached = await api.mcpStatus();
        if (disposed) return;
        setStatus(cached);
        if (cached.servers.length > 0) {
          setRefreshing(true);
          try {
            const fresh = await api.mcpRefresh();
            if (!disposed) setStatus(fresh);
          } catch (cause) {
            if (!disposed) setActionError(errorText(cause));
          } finally {
            if (!disposed) setRefreshing(false);
          }
        }
      } catch (cause) {
        if (!disposed) setActionError(errorText(cause));
      } finally {
        if (!disposed) setLoading(false);
      }
    };
    void load();
    return () => {
      disposed = true;
    };
  }, []);

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setActionError(null);
    try {
      setStatus(await api.mcpRefresh());
    } catch (cause) {
      setActionError(errorText(cause));
    } finally {
      setRefreshing(false);
    }
  };

  const toggleServer = async (server: McpServerSummary, enabled: boolean) => {
    if (busyServer) return;
    setBusyServer(server.name);
    setActionError(null);
    try {
      setStatus(await api.mcpSetServerEnabled(server.name, enabled));
    } catch (cause) {
      setActionError(errorText(cause));
    } finally {
      setBusyServer(null);
    }
  };

  const removeServer = async (name: string) => {
    if (busyServer) return;
    setBusyServer(name);
    setActionError(null);
    try {
      setStatus(await api.mcpRemoveServer(name));
      setConfirmRemove(null);
      toast.success(t('mcp.form.removed', { name }));
    } catch (cause) {
      setActionError(errorText(cause));
    } finally {
      setBusyServer(null);
    }
  };

  const connectOAuth = async (server: McpServerSummary) => {
    if (oauthBusy) return;
    setOauthBusy(server.name);
    setActionError(null);
    setOauthChallenge(null);
    try {
      const challenge = await api.mcpOauthStart(server.name);
      setOauthChallenge(challenge);
      const fresh = await api.mcpOauthWait(challenge.attemptId);
      setStatus(fresh);
      toast.success(t('mcp.oauth.success', { name: server.name }));
    } catch (cause) {
      setActionError(errorText(cause));
    } finally {
      setOauthBusy(null);
      setOauthChallenge(null);
    }
  };

  const cancelOAuth = async () => {
    if (!oauthChallenge) return;
    try {
      await api.mcpOauthCancel(oauthChallenge.attemptId);
    } catch (cause) {
      setActionError(errorText(cause));
    }
  };

  const signOutOAuth = async (server: McpServerSummary) => {
    if (oauthBusy) return;
    setOauthBusy(server.name);
    setActionError(null);
    try {
      setStatus(await api.mcpOauthSignOut(server.name));
    } catch (cause) {
      setActionError(errorText(cause));
    } finally {
      setOauthBusy(null);
    }
  };

  const servers = status?.servers ?? [];
  const tools = status?.tools ?? [];

  return (
    <div className="flex flex-col gap-6">
      <SettingsSection
        title={t('mcp.servers.title')}
        description={t('mcp.servers.description')}
      >
        <SettingsBlock>
          <div className="flex flex-wrap items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium uppercase tracking-wide text-foreground-subtle">
                {t('mcp.servers.configPath')}
              </p>
              <code
                title={status?.configPath}
                className="mt-0.5 block truncate font-mono text-[11px] text-foreground-muted"
              >
                {status?.configPath ?? 'mcp.json'}
              </code>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              loading={refreshing}
              disabled={refreshing}
              leftIcon={<RefreshCw aria-hidden className="size-4" />}
              aria-label={t('mcp.servers.refreshAria')}
              onClick={() => void refresh()}
            >
              {t('mcp.servers.refresh')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              leftIcon={<Plus aria-hidden className="size-4" />}
              onClick={() => {
                setEditing(null);
                setDialogOpen(true);
              }}
            >
              {t('mcp.servers.add')}
            </Button>
          </div>

          {status?.configError ? (
            <p
              role="alert"
              className="mb-2 flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2 text-[12px] leading-relaxed text-danger"
            >
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{t('mcp.servers.configError', { error: status.configError })}</span>
            </p>
          ) : null}

          {actionError ? (
            <p
              role="alert"
              className="mb-2 rounded-lg bg-danger-soft px-3 py-2 text-[12px] leading-relaxed text-danger"
            >
              {actionError}
            </p>
          ) : null}

          {oauthChallenge ? (
            <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg bg-accent-soft px-3 py-2 text-[12px] text-accent">
              <span className="min-w-0 flex-1">{t('mcp.oauth.waiting')}</span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void openExternal(oauthChallenge.authUrl)}
              >
                {t('mcp.oauth.openLink')}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => void cancelOAuth()}>
                {t('mcp.servers.cancel')}
              </Button>
            </div>
          ) : null}

          {loading && !status ? (
            <div className="flex items-center gap-2 py-4 text-xs text-foreground-muted">
              <Spinner size="sm" />
              <span>{t('mcp.servers.loading')}</span>
            </div>
          ) : servers.length === 0 ? (
            <p className="py-4 text-xs leading-relaxed text-foreground-muted">
              {t('mcp.servers.empty')}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {servers.map((server) => {
                const busy = busyServer === server.name;
                const isHttp = (server.transport ?? 'stdio') === 'http';
                const commandLine = isHttp
                  ? server.url ?? ''
                  : [server.command, ...server.args].join(' ');
                return (
                  <li key={server.name} className="flex flex-col gap-2 py-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        aria-hidden
                        className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-hover text-foreground-muted"
                      >
                        <Server className="size-4" strokeWidth={1.75} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-[13px] font-semibold text-foreground">
                            {server.name}
                          </p>
                          <Badge tone={STATUS_TONE[server.status]}>
                            {t(`mcp.servers.status.${server.status}`)}
                          </Badge>
                          <Badge tone="neutral">
                            {t('mcp.servers.toolsCount', { count: server.toolsCount })}
                          </Badge>
                          {server.protocolVersion ? (
                            <Badge tone="outline">
                              {t('mcp.servers.protocol', { version: server.protocolVersion })}
                            </Badge>
                          ) : null}
                          {isHttp && server.authState && server.authState !== 'none' ? (
                            <Badge tone="outline">
                              {t(`mcp.servers.authState.${server.authState}`)}
                            </Badge>
                          ) : null}
                        </div>
                        <code
                          title={commandLine}
                          className="mt-1 block truncate font-mono text-[11px] text-foreground-muted"
                        >
                          {commandLine}
                        </code>
                        {!isHttp && server.envKeys.length > 0 ? (
                          <p className="mt-0.5 truncate text-[11px] text-foreground-subtle">
                            {t('mcp.servers.envKeys', { keys: server.envKeys.join(', ') })}
                          </p>
                        ) : null}
                        {isHttp && (server.headerKeys ?? []).length > 0 ? (
                          <p className="mt-0.5 truncate text-[11px] text-foreground-subtle">
                            {t('mcp.servers.headerKeys', {
                              keys: (server.headerKeys ?? []).join(', '),
                            })}
                          </p>
                        ) : null}
                        {server.error ? (
                          <p
                            role="status"
                            className="mt-1 break-words text-[11px] leading-relaxed text-danger"
                          >
                            {server.error}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                        {isHttp &&
                        server.enabled &&
                        (server.authState === 'signed-out' || server.authState === 'reauth-required') ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            loading={oauthBusy === server.name}
                            disabled={oauthBusy !== null && oauthBusy !== server.name}
                            onClick={() => void connectOAuth(server)}
                          >
                            {t('mcp.oauth.connect')}
                          </Button>
                        ) : null}
                        {isHttp && server.authState === 'signed-in' ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={oauthBusy !== null}
                            onClick={() => void signOutOAuth(server)}
                          >
                            {t('mcp.oauth.signOut')}
                          </Button>
                        ) : null}
                        <Switch
                          checked={server.enabled}
                          disabled={busy}
                          aria-label={t('mcp.servers.enableAria', { name: server.name })}
                          onCheckedChange={(checked) => void toggleServer(server, checked)}
                        />
                        <IconButton
                          type="button"
                          size="sm"
                          label={t('mcp.servers.editAria', { name: server.name })}
                          disabled={busy}
                          onClick={() => {
                            setEditing(server);
                            setDialogOpen(true);
                          }}
                        >
                          <Pencil aria-hidden className="size-4" />
                        </IconButton>
                        {confirmRemove === server.name ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="danger"
                              loading={busy}
                              onClick={() => void removeServer(server.name)}
                            >
                              {t('mcp.servers.confirmRemove')}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() => setConfirmRemove(null)}
                            >
                              {t('mcp.servers.cancel')}
                            </Button>
                          </>
                        ) : (
                          <IconButton
                            type="button"
                            size="sm"
                            label={t('mcp.servers.removeAria', { name: server.name })}
                            className={cn('hover:text-danger')}
                            disabled={busy}
                            onClick={() => setConfirmRemove(server.name)}
                          >
                            <Trash2 aria-hidden className="size-4" />
                          </IconButton>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SettingsBlock>
      </SettingsSection>

      <SettingsSection
        title={t('mcp.tools.title')}
        description={t('mcp.tools.description')}
      >
        <SettingsBlock>
          {tools.length === 0 ? (
            <p className="py-4 text-xs leading-relaxed text-foreground-muted">
              {t('mcp.tools.empty')}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {tools.map((tool) => (
                <li key={tool.wireName} className="flex items-start gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-foreground">
                      <code className="font-mono">{tool.name}</code>
                      <Badge tone="accent">{tool.server}</Badge>
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-foreground-muted">
                      {tool.description}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SettingsBlock>
      </SettingsSection>

      <McpServerDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        server={editing}
        onSaved={setStatus}
      />
    </div>
  );
}
