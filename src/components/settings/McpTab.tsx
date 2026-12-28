import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  Globe,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
  TriangleAlert,
  Wrench,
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
  McpToolSummary,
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

const STATUS_ORDER: McpServerStatus[] = [
  'connected',
  'auth_required',
  'error',
  'idle',
  'disabled',
];

function statusTileTone(status: McpServerStatus): string {
  switch (status) {
    case 'connected':
      return 'bg-success-soft text-success';
    case 'error':
      return 'bg-danger-soft text-danger';
    case 'auth_required':
      return 'bg-warning-soft text-warning';
    default:
      return 'bg-surface-hover text-foreground-muted';
  }
}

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

function McpToolsDialog({
  open,
  onOpenChange,
  servers,
  tools,
  refreshing,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  servers: McpServerSummary[];
  tools: McpToolSummary[];
  refreshing: boolean;
}) {
  const { t } = useTranslation('settings');
  const [query, setQuery] = useState('');

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredTools = normalizedQuery
    ? tools.filter((tool) =>
        [tool.name, tool.description, tool.server, tool.wireName]
          .join(' ')
          .toLocaleLowerCase()
          .includes(normalizedQuery),
      )
    : tools;
  const groupedTools = new Map<string, McpToolSummary[]>();
  for (const tool of filteredTools) {
    const group = groupedTools.get(tool.server);
    if (group) group.push(tool);
    else groupedTools.set(tool.server, [tool]);
  }
  const serverByName = new Map(servers.map((server) => [server.name, server]));
  const orderedGroups: Array<[string, McpToolSummary[]]> = [];
  for (const server of servers) {
    const group = groupedTools.get(server.name);
    if (group) orderedGroups.push([server.name, group]);
  }
  for (const [name, group] of groupedTools) {
    if (!serverByName.has(name)) orderedGroups.push([name, group]);
  }

  const configuredCount = servers.length;
  const activeCount = servers.filter((server) => server.enabled).length;
  const connectedCount = servers.filter((server) => server.status === 'connected').length;
  let emptyText = t('mcp.tools.empty');
  if (refreshing) emptyText = t('mcp.tools.emptyRefreshing');
  else if (configuredCount === 0) emptyText = t('mcp.tools.emptyNoServers');
  else if (activeCount === 0) emptyText = t('mcp.tools.emptyAllDisabled');
  else if (connectedCount === 0) emptyText = t('mcp.tools.emptyNotConnected');

  const setOpen = (next: boolean) => {
    if (!next) setQuery('');
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="lg" className="p-0">
        <DialogHeader className="gap-1 pr-12">
          <DialogTitle>{t('mcp.tools.title')}</DialogTitle>
          <DialogDescription>{t('mcp.tools.description')}</DialogDescription>
        </DialogHeader>

        {tools.length === 0 ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
            <span
              aria-hidden
              className="flex size-10 items-center justify-center rounded-xl bg-surface-hover text-foreground-muted"
            >
              {refreshing ? (
                <Spinner size="sm" />
              ) : (
                <Wrench className="size-4" strokeWidth={1.75} />
              )}
            </span>
            <p className="max-w-[420px] text-xs leading-relaxed text-foreground-muted">
              {emptyText}
            </p>
          </div>
        ) : (
          <>
            <div className="flex shrink-0 items-center gap-2 px-6 pb-3 pt-1">
              <div className="relative min-w-0 flex-1">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-foreground-subtle"
                />
                <Input
                  value={query}
                  spellCheck={false}
                  placeholder={t('mcp.tools.searchPlaceholder')}
                  aria-label={t('mcp.tools.searchAria')}
                  className="pl-9"
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              <span className="shrink-0 text-[11px] tabular-nums text-foreground-subtle">
                {normalizedQuery
                  ? t('mcp.tools.filteredCount', {
                      shown: filteredTools.length,
                      total: tools.length,
                    })
                  : t('mcp.tools.count', { count: tools.length })}
              </span>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-4">
              {filteredTools.length === 0 ? (
                <p className="py-6 text-center text-xs leading-relaxed text-foreground-muted">
                  {t('mcp.tools.noResults', { query: query.trim() })}
                </p>
              ) : (
                <div className="space-y-5">
                  {orderedGroups.map(([serverName, groupTools]) => {
                    const server = serverByName.get(serverName);
                    const isHttp = (server?.transport ?? 'stdio') === 'http';
                    const updating = refreshing && Boolean(server?.enabled);
                    return (
                      <section key={serverName} className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            aria-hidden
                            className={cn(
                              'flex size-6 shrink-0 items-center justify-center rounded-lg',
                              updating
                                ? 'bg-accent-soft text-accent'
                                : statusTileTone(server?.status ?? 'idle'),
                            )}
                          >
                            {isHttp ? (
                              <Globe className="size-3.5" strokeWidth={1.75} />
                            ) : (
                              <Server className="size-3.5" strokeWidth={1.75} />
                            )}
                          </span>
                          <h3 className="text-[13px] font-semibold tracking-tight text-foreground">
                            {serverName}
                          </h3>
                          {server ? (
                            <>
                              {updating ? (
                                <Badge tone="outline">
                                  <Spinner size="xs" />
                                  {t('mcp.servers.updating')}
                                </Badge>
                              ) : (
                                <Badge tone={STATUS_TONE[server.status]}>
                                  {t(`mcp.servers.status.${server.status}`)}
                                </Badge>
                              )}
                              <Badge tone="neutral">
                                {t(isHttp ? 'mcp.form.transportHttp' : 'mcp.form.transportStdio')}
                              </Badge>
                            </>
                          ) : null}
                          <Badge tone="neutral">
                            {t('mcp.tools.count', { count: groupTools.length })}
                          </Badge>
                        </div>
                        <ul className="divide-y divide-border">
                          {groupTools.map((tool) => (
                            <li key={tool.wireName} className="py-2.5">
                              <code
                                title={tool.wireName}
                                className="block break-all font-mono text-[12px] font-medium text-foreground"
                              >
                                {tool.name}
                              </code>
                              <p
                                title={tool.description}
                                className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-foreground-muted"
                              >
                                {tool.description}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            {t('common:actions.close')}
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
  const { t, i18n } = useTranslation('settings');
  const [status, setStatus] = useState<McpStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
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
        if (cached.servers.some((server) => server.enabled)) {
          setRefreshing(true);
          try {
            const fresh = await api.mcpRefresh();
            if (disposed) return;
            setStatus(fresh);
            setLastUpdated(Date.now());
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
      setLastUpdated(Date.now());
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
  const configuredCount = servers.length;
  const activeCount = servers.filter((server) => server.enabled).length;
  const connectedCount = servers.filter((server) => server.status === 'connected').length;
  const statusCounts = STATUS_ORDER.map((state) => ({
    state,
    count: servers.filter((server) => server.status === state).length,
  })).filter((entry) => entry.count > 0);
  const initialLoading = loading && !status;
  const loadFailed = !status && !loading;

  let summaryHeadline: string;
  let summaryHint: string | null = null;
  let summaryTone = 'bg-surface-hover text-foreground-muted';
  if (initialLoading) {
    summaryHeadline = t('mcp.servers.loading');
    summaryTone = 'bg-accent-soft text-accent';
  } else if (loadFailed) {
    summaryHeadline = t('mcp.servers.summary.loadFailed');
    summaryHint = t('mcp.servers.summary.loadFailedHint');
    summaryTone = 'bg-danger-soft text-danger';
  } else if (refreshing) {
    summaryHeadline = t('mcp.servers.summary.refreshing');
    summaryHint = t('mcp.servers.summary.refreshingHint');
    summaryTone = 'bg-accent-soft text-accent';
  } else if (configuredCount === 0) {
    summaryHeadline = t('mcp.servers.summary.noServers');
  } else if (activeCount === 0) {
    summaryHeadline = t('mcp.servers.summary.allDisabled');
  } else if (connectedCount === activeCount) {
    summaryHeadline = t('mcp.servers.summary.ready');
    summaryTone = 'bg-success-soft text-success';
  } else if (connectedCount === 0) {
    summaryHeadline = t('mcp.servers.summary.noneConnected');
    summaryTone = 'bg-warning-soft text-warning';
  } else {
    summaryHeadline = t('mcp.servers.summary.partial', {
      connected: connectedCount,
      total: activeCount,
    });
    summaryTone = 'bg-warning-soft text-warning';
  }
  if (!summaryHint && !initialLoading && !refreshing && configuredCount > 0) {
    const parts = [t('mcp.servers.configuredCount', { count: configuredCount })];
    if (tools.length > 0) {
      parts.push(t('mcp.servers.toolsAvailable', { count: tools.length }));
    }
    if (lastUpdated) {
      parts.push(
        t('mcp.servers.summary.lastUpdated', {
          time: new Date(lastUpdated).toLocaleTimeString(i18n.language, {
            hour: '2-digit',
            minute: '2-digit',
          }),
        }),
      );
    }
    summaryHint = parts.join(' · ');
  }

  return (
    <div className="flex flex-col gap-6">
      <SettingsSection
        title={t('mcp.servers.title')}
        description={t('mcp.servers.description')}
      >
        <SettingsBlock className="py-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <span
                aria-hidden
                className={cn(
                  'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl',
                  summaryTone,
                )}
              >
                {initialLoading || refreshing ? (
                  <Spinner size="sm" />
                ) : (
                  <Activity className="size-4" strokeWidth={1.75} />
                )}
              </span>
              <div className="min-w-0 flex-1" role="status" aria-live="polite">
                <p className="text-[13px] font-semibold tracking-tight text-foreground">
                  {summaryHeadline}
                </p>
                {summaryHint ? (
                  <p className="mt-0.5 text-xs leading-relaxed text-foreground-muted">
                    {summaryHint}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leftIcon={<Wrench aria-hidden className="size-4" />}
                aria-label={t('mcp.servers.viewToolsAria', { count: tools.length })}
                disabled={!status}
                onClick={() => setToolsOpen(true)}
              >
                {t('mcp.servers.viewTools', { count: tools.length })}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                loading={refreshing || initialLoading}
                disabled={refreshing || loading}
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
          </div>

          {!initialLoading && !refreshing && status && statusCounts.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {statusCounts.map(({ state, count }) => (
                <Badge key={state} tone={STATUS_TONE[state]}>
                  {`${t(`mcp.servers.status.${state}`)} · ${count}`}
                </Badge>
              ))}
            </div>
          ) : null}
        </SettingsBlock>

        <div className="border-t border-border">
          <SettingsBlock className="space-y-3 py-3">
            {status?.configError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-[11px] leading-relaxed text-danger"
              >
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                <p className="min-w-0 flex-1 break-words">
                  {t('mcp.servers.configError', { error: status.configError })}
                </p>
              </div>
            ) : null}

            {actionError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-[11px] leading-relaxed text-danger"
              >
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                <p className="min-w-0 flex-1 break-words">{actionError}</p>
              </div>
            ) : null}

            {oauthChallenge ? (
              <div
                role="status"
                aria-live="polite"
                className="flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl bg-accent-soft px-3 py-2.5 text-[11px] leading-relaxed text-accent"
              >
                <Spinner size="xs" />
                <span className="min-w-0 flex-1">
                  {oauthBusy
                    ? t('mcp.oauth.waitingFor', { name: oauthBusy })
                    : t('mcp.oauth.waiting')}
                </span>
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
                {!oauthChallenge.browserOpened ? (
                  <p className="basis-full pl-5 text-[11px] text-accent/80">
                    {t('mcp.oauth.openFailed')}
                  </p>
                ) : null}
              </div>
            ) : null}

            {initialLoading || loadFailed ? null : configuredCount === 0 ? (
              <div className="flex flex-col items-center gap-2 py-7 text-center">
                <span
                  aria-hidden
                  className="flex size-10 items-center justify-center rounded-xl bg-surface-hover text-foreground-muted"
                >
                  <Server className="size-5" strokeWidth={1.75} />
                </span>
                <p className="text-[13px] font-semibold tracking-tight text-foreground">
                  {t('mcp.servers.empty')}
                </p>
                <p className="max-w-[460px] text-xs leading-relaxed text-foreground-muted">
                  {t('mcp.servers.emptyHint')}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-border" aria-busy={refreshing || undefined}>
                {servers.map((server) => {
                  const busy = busyServer === server.name;
                  const isHttp = (server.transport ?? 'stdio') === 'http';
                  const commandLine = isHttp
                    ? server.url ?? ''
                    : [server.command, ...server.args].join(' ');
                  const updating = refreshing && server.enabled;
                  const needsOAuth =
                    isHttp &&
                    server.enabled &&
                    (server.authState === 'signed-out' || server.authState === 'reauth-required');
                  const showAuthNotice = needsOAuth || server.status === 'auth_required';
                  const canSignOut = isHttp && server.authState === 'signed-in';
                  const showIdleHint = !updating && server.status === 'idle' && server.enabled;
                  return (
                    <li
                      key={server.name}
                      aria-busy={busy || undefined}
                      className={cn(
                        'py-3.5 first:pt-0 last:pb-0',
                        !server.enabled && 'opacity-70',
                      )}
                    >
                      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start">
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <span
                            aria-hidden
                            className={cn(
                              'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl',
                              updating
                                ? 'bg-accent-soft text-accent'
                                : statusTileTone(server.status),
                            )}
                          >
                            {isHttp ? (
                              <Globe className="size-4" strokeWidth={1.75} />
                            ) : (
                              <Server className="size-4" strokeWidth={1.75} />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-[13px] font-semibold tracking-tight text-foreground">
                                {server.name}
                              </p>
                              {updating ? (
                                <Badge tone="outline">
                                  <Spinner size="xs" />
                                  {t('mcp.servers.updating')}
                                </Badge>
                              ) : (
                                <Badge tone={STATUS_TONE[server.status]}>
                                  {t(`mcp.servers.status.${server.status}`)}
                                </Badge>
                              )}
                              <Badge tone="neutral">
                                {t(isHttp ? 'mcp.form.transportHttp' : 'mcp.form.transportStdio')}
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
                              <p
                                title={server.envKeys.join(', ')}
                                className="mt-0.5 truncate text-[11px] text-foreground-subtle"
                              >
                                {t('mcp.servers.envKeys', { keys: server.envKeys.join(', ') })}
                              </p>
                            ) : null}
                            {isHttp && (server.headerKeys ?? []).length > 0 ? (
                              <p
                                title={(server.headerKeys ?? []).join(', ')}
                                className="mt-0.5 truncate text-[11px] text-foreground-subtle"
                              >
                                {t('mcp.servers.headerKeys', {
                                  keys: (server.headerKeys ?? []).join(', '),
                                })}
                              </p>
                            ) : null}
                            {server.status === 'disabled' ? (
                              <p className="mt-1.5 text-[11px] leading-relaxed text-foreground-subtle">
                                {t('mcp.servers.hints.disabled')}
                              </p>
                            ) : null}
                            {showIdleHint ? (
                              <p className="mt-1.5 text-[11px] leading-relaxed text-foreground-muted">
                                {t('mcp.servers.hints.idle')}
                              </p>
                            ) : null}
                            {showAuthNotice ? (
                              <div className="mt-2 space-y-1.5 rounded-xl bg-warning-soft px-3 py-2 text-[11px] leading-relaxed text-warning">
                                <p className="flex items-start gap-1.5">
                                  <KeyRound aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                                  <span className="min-w-0 flex-1">
                                    {t('mcp.servers.hints.authRequired')}
                                  </span>
                                </p>
                                {server.error ? (
                                  <p className="break-words pl-5">{server.error}</p>
                                ) : null}
                                {needsOAuth ? (
                                  <div className="pl-5">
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
                                  </div>
                                ) : null}
                              </div>
                            ) : server.status === 'error' ? (
                              <div
                                role="status"
                                className="mt-2 space-y-1 rounded-xl bg-danger-soft px-3 py-2 text-[11px] leading-relaxed text-danger"
                              >
                                <p className="flex items-start gap-1.5 font-semibold">
                                  <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                                  <span>{t('mcp.servers.hints.errorTitle')}</span>
                                </p>
                                <p className="break-words pl-5">
                                  {server.error ?? t('mcp.servers.hints.error')}
                                </p>
                                {server.error ? (
                                  <p className="pl-5">{t('mcp.servers.hints.error')}</p>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1 self-end sm:self-start">
                          {canSignOut ? (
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
                          {confirmRemove !== server.name ? (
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
                          ) : null}
                        </div>
                      </div>
                      {confirmRemove === server.name ? (
                        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-[11px] leading-relaxed text-danger">
                          <TriangleAlert aria-hidden className="size-4 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold">
                              {t('mcp.servers.removeConfirmTitle', { name: server.name })}
                            </p>
                            <p className="mt-0.5">{t('mcp.servers.removeConfirmBody')}</p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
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
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </SettingsBlock>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border py-3">
          <span className="shrink-0 text-[11px] font-medium text-foreground-subtle">
            {t('mcp.servers.configPath')}
          </span>
          <code
            title={status?.configPath}
            className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground-muted"
          >
            {status?.configPath ?? 'mcp.json'}
          </code>
        </div>
      </SettingsSection>

      <McpToolsDialog
        open={toolsOpen}
        onOpenChange={setToolsOpen}
        servers={servers}
        tools={tools}
        refreshing={refreshing}
      />

      <McpServerDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        server={editing}
        onSaved={setStatus}
      />
    </div>
  );
}
