import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink, Plus, Server, Trash2, TriangleAlert } from 'lucide-react';

import { api } from '@/lib/api';
import { openExternal } from '@/lib/genui/open-external';
import type { LoginChallenge, McpServerInput, McpSetupRequest, McpTransportKind } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Badge, Button, IconButton, Input, Label, Switch, Textarea } from '@/components/ui';

const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface McpSetupSubmitResult {
  ok: boolean;
  error?: string | null;
  /** Saved but the server needs OAuth; the card should show the sign-in action. */
  authRequired?: boolean;
  serverName?: string | null;
}

const HEADER_NAME_PATTERN = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

export interface McpSetupCardProps {
  request: McpSetupRequest;
  onSubmit: (input: McpServerInput) => Promise<McpSetupSubmitResult>;
  onCancel: () => Promise<unknown> | unknown;
  className?: string;
}

interface ExtraEnvRow {
  key: string;
  value: string;
}

function safeHttpUrl(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return null;
  return trimmed;
}

/**
 * Card de configuração de servidor MCP pedido pelo agente (`mcp_manage`).
 *
 * É o ÚNICO ponto por onde valores de `env` entram: nunca são enviados ao
 * modelo, a eventos ou ao histórico. O backend valida e testa ao salvar; em
 * erro o card permanece aberto para correção.
 */
export function McpSetupCard({ request, onSubmit, onCancel, className }: McpSetupCardProps) {
  const { t } = useTranslation('agents');
  const uid = useId();
  const server = request.server;
  const requirements = useMemo(() => server.envRequirements ?? [], [server.envRequirements]);
  const requirementByKey = useMemo(
    () => new Map(requirements.map((requirement) => [requirement.key, requirement])),
    [requirements],
  );
  const extraRequirementKeys = useMemo(
    () => requirements.filter((requirement) => !server.envKeys.includes(requirement.key)),
    [requirements, server.envKeys],
  );
  const headerKeys = useMemo(() => server.headerKeys ?? [], [server.headerKeys]);
  const headerRequirements = useMemo(
    () => server.headerRequirements ?? [],
    [server.headerRequirements],
  );
  const extraHeaderRequirementKeys = useMemo(
    () => headerRequirements.filter((requirement) => !headerKeys.includes(requirement.key)),
    [headerRequirements, headerKeys],
  );

  const [name, setName] = useState(server.name);
  const [transport, setTransport] = useState<McpTransportKind>(server.transport ?? 'stdio');
  const [url, setUrl] = useState(server.url ?? '');
  const [command, setCommand] = useState(server.command);
  const [argsText, setArgsText] = useState(server.args.join('\n'));
  const [cwd, setCwd] = useState(server.cwd ?? '');
  const [enabled, setEnabled] = useState(server.enabled);
  const [keptKeys, setKeptKeys] = useState<string[]>(server.envKeys);
  const [existingValues, setExistingValues] = useState<Record<string, string>>({});
  const [requirementValues, setRequirementValues] = useState<Record<string, string>>({});
  const [extraRows, setExtraRows] = useState<ExtraEnvRow[]>([]);
  const [keptHeaders, setKeptHeaders] = useState<string[]>(headerKeys);
  const [existingHeaderValues, setExistingHeaderValues] = useState<Record<string, string>>({});
  const [headerRequirementValues, setHeaderRequirementValues] = useState<Record<string, string>>({});
  const [extraHeaderRows, setExtraHeaderRows] = useState<ExtraEnvRow[]>([]);
  const [busy, setBusy] = useState<'save' | 'cancel' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [oauthChallenge, setOauthChallenge] = useState<LoginChallenge | null>(null);

  useEffect(() => {
    setName(server.name);
    setTransport(server.transport ?? 'stdio');
    setUrl(server.url ?? '');
    setCommand(server.command);
    setArgsText(server.args.join('\n'));
    setCwd(server.cwd ?? '');
    setEnabled(server.enabled);
    setKeptKeys(server.envKeys);
    setExistingValues({});
    setRequirementValues({});
    setExtraRows([]);
    setKeptHeaders(server.headerKeys ?? []);
    setExistingHeaderValues({});
    setHeaderRequirementValues({});
    setExtraHeaderRows([]);
    setAuthRequired(false);
    setOauthBusy(false);
    setOauthChallenge(null);
    setError(null);
    setBusy(null);
  }, [request.id, server]);

  const sourceUrl = safeHttpUrl(server.sourceUrl);

  const clearError = () => {
    if (error) setError(null);
  };

  const toggleKey = (key: string, keep: boolean) => {
    clearError();
    setKeptKeys((current) =>
      keep ? [...current.filter((item) => item !== key), key] : current.filter((item) => item !== key),
    );
  };

  const toggleHeaderKey = (key: string, keep: boolean) => {
    clearError();
    setKeptHeaders((current) =>
      keep ? [...current.filter((item) => item !== key), key] : current.filter((item) => item !== key),
    );
  };

  const buildInput = (): McpServerInput | null => {
    const trimmedName = name.trim();
    const trimmedCommand = command.trim();
    const trimmedUrl = url.trim();
    if (!trimmedName) {
      setError(t('mcpSetup.errors.name'));
      return null;
    }
    if (transport === 'stdio' && !trimmedCommand) {
      setError(t('mcpSetup.errors.command'));
      return null;
    }
    if (transport === 'http' && !/^https?:\/\//i.test(trimmedUrl)) {
      setError(t('mcpSetup.errors.url'));
      return null;
    }

    const env: Record<string, string> = {};
    const keepEnv: string[] = [];
    if (transport === 'stdio') {
      for (const key of server.envKeys) {
        const value = existingValues[key] ?? '';
        if (keptKeys.includes(key)) {
          keepEnv.push(key);
        }
        if (value.trim()) env[key] = value;
      }
      for (const requirement of extraRequirementKeys) {
        const value = requirementValues[requirement.key] ?? '';
        if (!value.trim()) {
          if (requirement.required !== false) {
            setError(t('mcpSetup.errors.envRequired', { key: requirement.key }));
            return null;
          }
          continue;
        }
        env[requirement.key] = value;
      }
      const seenKeys = new Set<string>([...server.envKeys, ...extraRequirementKeys.map((entry) => entry.key)]);
      for (const row of extraRows) {
        const key = row.key.trim();
        if (!key && !row.value) continue;
        if (!ENV_KEY_PATTERN.test(key)) {
          setError(t('mcpSetup.errors.envKey'));
          return null;
        }
        if (seenKeys.has(key)) {
          setError(t('mcpSetup.errors.envDuplicate', { key }));
          return null;
        }
        if (!row.value) {
          setError(t('mcpSetup.errors.envValue', { key }));
          return null;
        }
        seenKeys.add(key);
        env[key] = row.value;
      }
    }

    const headers: Record<string, string> = {};
    const keepHeaders: string[] = [];
    if (transport === 'http') {
      for (const key of headerKeys) {
        const value = existingHeaderValues[key] ?? '';
        if (keptHeaders.includes(key)) {
          keepHeaders.push(key);
        }
        if (value.trim()) headers[key] = value;
      }
      for (const requirement of extraHeaderRequirementKeys) {
        const value = headerRequirementValues[requirement.key] ?? '';
        if (!value.trim()) {
          if (requirement.required !== false) {
            setError(t('mcpSetup.errors.headerRequired', { key: requirement.key }));
            return null;
          }
          continue;
        }
        headers[requirement.key] = value;
      }
      const seenHeaders = new Set<string>([
        ...headerKeys,
        ...extraHeaderRequirementKeys.map((entry) => entry.key),
      ].map((key) => key.toLowerCase()));
      for (const row of extraHeaderRows) {
        const key = row.key.trim();
        if (!key && !row.value) continue;
        if (!HEADER_NAME_PATTERN.test(key)) {
          setError(t('mcpSetup.errors.headerName'));
          return null;
        }
        if (seenHeaders.has(key.toLowerCase())) {
          setError(t('mcpSetup.errors.headerDuplicate', { key }));
          return null;
        }
        if (!row.value) {
          setError(t('mcpSetup.errors.headerValue', { key }));
          return null;
        }
        seenHeaders.add(key.toLowerCase());
        headers[key] = row.value;
      }
    }

    return {
      name: server.existing ? server.name : trimmedName,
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
      keepEnv: transport === 'stdio' && server.existing ? keepEnv : [],
      headers: transport === 'http' ? headers : {},
      keepHeaders: transport === 'http' && server.existing ? keepHeaders : [],
    };
  };

  const submit = async (override?: McpServerInput) => {
    if (busy) return;
    const input = override ?? buildInput();
    if (!input) return;
    setBusy('save');
    setError(null);
    try {
      const result = await onSubmit(input);
      if (result.authRequired) {
        setAuthRequired(true);
        return;
      }
      if (!result.ok) {
        setError(result.error || t('mcpSetup.errors.saveFailed'));
      } else {
        setAuthRequired(false);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const startOAuth = async () => {
    if (oauthBusy) return;
    const input = buildInput();
    if (!input) return;
    setOauthBusy(true);
    setError(null);
    try {
      const challenge = await api.mcpOauthStart(input.name);
      setOauthChallenge(challenge);
      await api.mcpOauthWait(challenge.attemptId);
      setOauthChallenge(null);
      setAuthRequired(false);
      await submit(input);
    } catch (cause) {
      setOauthChallenge(null);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setOauthBusy(false);
    }
  };

  const cancel = async () => {
    if (busy) return;
    setBusy('cancel');
    setError(null);
    try {
      await onCancel();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const disabled = busy !== null;
  const title = t('mcpSetup.title', { name: server.name });

  return (
    <section
      aria-label={title}
      className={cn('rounded-xl bg-surface p-3', className)}
    >
      <div className="flex min-w-0 items-start gap-2">
        <span
          aria-hidden
          className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent"
        >
          <Server className="size-4" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 flex-1 text-[13px] font-medium leading-snug text-foreground">
              {title}
            </h3>
            <Badge tone={server.existing ? 'accent' : 'neutral'}>
              {server.existing ? t('mcpSetup.existing') : t('mcpSetup.new')}
            </Badge>
          </div>
          <p className="mt-1 text-[12px] leading-relaxed text-foreground-muted">
            {server.existing ? t('mcpSetup.existingHint') : t('mcpSetup.newHint')}
          </p>
          {server.notes ? (
            <p className="mt-1 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-foreground-muted">
              {server.notes}
            </p>
          ) : null}
          {sourceUrl ? (
            <button
              type="button"
              onClick={() => void openExternal(sourceUrl)}
              className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-[11px] text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <ExternalLink aria-hidden className="size-3.5 shrink-0" />
              {t('mcpSetup.source')}: {sourceUrl}
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-2 flex items-start gap-2 rounded-lg bg-warning-soft px-2.5 py-2 text-[11px] leading-relaxed text-warning">
        <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>{transport === 'http' ? t('mcpSetup.httpWarning') : t('mcpSetup.warning')}</span>
      </div>

      <div className="mt-3 grid gap-3">
        <div className="space-y-1.5">
          <Label>{t('mcpSetup.transport')}</Label>
          <div className="flex gap-2" role="group" aria-label={t('mcpSetup.transport')}>
            <Button
              type="button"
              size="sm"
              variant={transport === 'stdio' ? 'primary' : 'secondary'}
              aria-pressed={transport === 'stdio'}
              disabled={disabled}
              onClick={() => {
                clearError();
                setTransport('stdio');
              }}
            >
              {t('mcpSetup.transportStdio')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={transport === 'http' ? 'primary' : 'secondary'}
              aria-pressed={transport === 'http'}
              disabled={disabled}
              onClick={() => {
                clearError();
                setTransport('http');
              }}
            >
              {t('mcpSetup.transportHttp')}
            </Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-name`}>{t('mcpSetup.name')}</Label>
            <Input
              id={`${uid}-name`}
              value={name}
              maxLength={64}
              spellCheck={false}
              disabled={disabled || server.existing}
              placeholder={t('mcpSetup.namePlaceholder')}
              onChange={(event) => {
                clearError();
                setName(event.target.value);
              }}
            />
          </div>
          {transport === 'stdio' ? (
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-command`}>{t('mcpSetup.command')}</Label>
              <Input
                id={`${uid}-command`}
                value={command}
                maxLength={512}
                spellCheck={false}
                disabled={disabled}
                placeholder={t('mcpSetup.commandPlaceholder')}
                onChange={(event) => {
                  clearError();
                  setCommand(event.target.value);
                }}
              />
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-url`}>{t('mcpSetup.url')}</Label>
              <Input
                id={`${uid}-url`}
                value={url}
                maxLength={2048}
                spellCheck={false}
                disabled={disabled}
                placeholder={t('mcpSetup.urlPlaceholder')}
                onChange={(event) => {
                  clearError();
                  setUrl(event.target.value);
                }}
              />
            </div>
          )}
        </div>

        {transport === 'stdio' ? (
          <>
            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-args`}>{t('mcpSetup.args')}</Label>
              <Textarea
                id={`${uid}-args`}
                value={argsText}
                rows={3}
                spellCheck={false}
                disabled={disabled}
                placeholder={t('mcpSetup.argsPlaceholder')}
                aria-describedby={`${uid}-args-hint`}
                onChange={(event) => {
                  clearError();
                  setArgsText(event.target.value);
                }}
              />
              <p id={`${uid}-args-hint`} className="text-[11px] text-foreground-muted">
                {t('mcpSetup.argsHint')}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`${uid}-cwd`}>{t('mcpSetup.cwd')}</Label>
              <Input
                id={`${uid}-cwd`}
                value={cwd}
                maxLength={1024}
                spellCheck={false}
                disabled={disabled}
                onChange={(event) => {
                  clearError();
                  setCwd(event.target.value);
                }}
              />
            </div>
          </>
        ) : (
          <p className="text-[11px] leading-relaxed text-foreground-muted">
            {t('mcpSetup.httpHint')}
          </p>
        )}

        <div className="flex items-center">
          <Switch
            checked={enabled}
            disabled={disabled}
            label={t('mcpSetup.enabled')}
            description={t('mcpSetup.enabledDescription')}
            onCheckedChange={(checked) => setEnabled(checked)}
          />
        </div>

        {transport === 'stdio' ? (
        <div className="space-y-2 rounded-lg bg-background/60 px-2.5 py-2.5">
            <div>
              <p className="text-[12px] font-medium text-foreground">{t('mcpSetup.env.title')}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-foreground-muted">
                {t('mcpSetup.env.hint')}
              </p>
            </div>

            {server.envKeys.map((key) => {
              const requirement = requirementByKey.get(key);
              const keep = keptKeys.includes(key);
              return (
                <div key={key} className="space-y-1.5 rounded-lg bg-surface px-2.5 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground">
                      {key}
                    </code>
                    {requirement?.required !== false ? (
                      <Badge tone="warning">{t('mcpSetup.env.required')}</Badge>
                    ) : null}
                    <Switch
                      checked={keep}
                      disabled={disabled}
                      aria-label={t('mcpSetup.env.keepAria', { key })}
                      onCheckedChange={(checked) => toggleKey(key, checked)}
                    />
                  </div>
                  <p className="text-[11px] leading-relaxed text-foreground-muted">
                    {requirement?.description?.trim() || t('mcpSetup.env.keepHint')}
                  </p>
                  <Input
                    type={requirement?.secret === false ? 'text' : 'password'}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={disabled}
                    value={existingValues[key] ?? ''}
                    placeholder={t('mcpSetup.env.valuePlaceholderKeep')}
                    aria-label={t('mcpSetup.env.existingValueAria', { key })}
                    onChange={(event) => {
                      clearError();
                      const value = event.target.value;
                      setExistingValues((current) => ({ ...current, [key]: value }));
                    }}
                  />
                  {!keep && !(existingValues[key] ?? '').trim() ? (
                    <p className="text-[11px] text-warning">{t('mcpSetup.env.willRemove', { key })}</p>
                  ) : null}
                </div>
              );
            })}

            {extraRequirementKeys.map((requirement) => {
              const value = requirementValues[requirement.key] ?? '';
              return (
                <div
                  key={requirement.key}
                  className="space-y-1.5 rounded-lg bg-surface px-2.5 py-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground">
                      {requirement.key}
                    </code>
                    {requirement.required !== false ? (
                      <Badge tone="warning">{t('mcpSetup.env.required')}</Badge>
                    ) : null}
                  </div>
                  {requirement.description?.trim() ? (
                    <p className="text-[11px] leading-relaxed text-foreground-muted">
                      {requirement.description}
                    </p>
                  ) : null}
                  <Input
                    type={requirement.secret === false ? 'text' : 'password'}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={disabled}
                    value={value}
                    placeholder={t('mcpSetup.env.valuePlaceholder')}
                    aria-label={t('mcpSetup.env.requirementValueAria', {
                      key: requirement.key,
                    })}
                    onChange={(event) => {
                      clearError();
                      const next = event.target.value;
                      setRequirementValues((current) => ({
                        ...current,
                        [requirement.key]: next,
                      }));
                    }}
                  />
                </div>
              );
            })}

            {extraRows.map((row, index) => (
              <div
                key={index}
                className="grid grid-cols-[1fr_1fr_auto] items-center gap-2"
              >
                <Input
                  value={row.key}
                  spellCheck={false}
                  disabled={disabled}
                  placeholder={t('mcpSetup.env.newKey')}
                  aria-label={t('mcpSetup.env.newKeyAria', { index: index + 1 })}
                  onChange={(event) => {
                    clearError();
                    const next = event.target.value;
                    setExtraRows((current) =>
                      current.map((entry, at) =>
                        at === index ? { ...entry, key: next } : entry,
                      ),
                    );
                  }}
                />
                <Input
                  type="password"
                  autoComplete="off"
                  value={row.value}
                  disabled={disabled}
                  placeholder={t('mcpSetup.env.newValue')}
                  aria-label={t('mcpSetup.env.newValueAria', { index: index + 1 })}
                  onChange={(event) => {
                    clearError();
                    const next = event.target.value;
                    setExtraRows((current) =>
                      current.map((entry, at) =>
                        at === index ? { ...entry, value: next } : entry,
                      ),
                    );
                  }}
                />
                <IconButton
                  type="button"
                  size="sm"
                  label={t('mcpSetup.env.remove')}
                  className="hover:text-danger"
                  disabled={disabled}
                  onClick={() => {
                    clearError();
                    setExtraRows((current) => current.filter((_, at) => at !== index));
                  }}
                >
                  <Trash2 aria-hidden className="size-4" />
                </IconButton>
              </div>
            ))}

            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              leftIcon={<Plus aria-hidden className="size-3.5" />}
              onClick={() => {
                clearError();
                setExtraRows((current) => [...current, { key: '', value: '' }]);
              }}
            >
              {t('mcpSetup.env.add')}
            </Button>
        </div>
        ) : (
        <div className="space-y-2 rounded-lg bg-background/60 px-2.5 py-2.5">
          <div>
            <p className="text-[12px] font-medium text-foreground">{t('mcpSetup.headers.title')}</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-foreground-muted">
              {t('mcpSetup.headers.hint')}
            </p>
          </div>

          {headerKeys.map((key) => {
            const requirement = headerRequirements.find((entry) => entry.key === key);
            const keep = keptHeaders.includes(key);
            return (
              <div key={key} className="space-y-1.5 rounded-lg bg-surface px-2.5 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground">
                    {key}
                  </code>
                  {requirement?.required !== false ? (
                    <Badge tone="warning">{t('mcpSetup.env.required')}</Badge>
                  ) : null}
                  <Switch
                    checked={keep}
                    disabled={disabled}
                    aria-label={t('mcpSetup.headers.keepAria', { key })}
                    onCheckedChange={(checked) => toggleHeaderKey(key, checked)}
                  />
                </div>
                <p className="text-[11px] leading-relaxed text-foreground-muted">
                  {requirement?.description?.trim() || t('mcpSetup.headers.keepHint')}
                </p>
                <Input
                  type={requirement?.secret === false ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={disabled}
                  value={existingHeaderValues[key] ?? ''}
                  placeholder={t('mcpSetup.env.valuePlaceholderKeep')}
                  aria-label={t('mcpSetup.headers.existingValueAria', { key })}
                  onChange={(event) => {
                    clearError();
                    const value = event.target.value;
                    setExistingHeaderValues((current) => ({ ...current, [key]: value }));
                  }}
                />
              </div>
            );
          })}

          {extraHeaderRequirementKeys.map((requirement) => {
            const value = headerRequirementValues[requirement.key] ?? '';
            return (
              <div key={requirement.key} className="space-y-1.5 rounded-lg bg-surface px-2.5 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground">
                    {requirement.key}
                  </code>
                  {requirement.required !== false ? (
                    <Badge tone="warning">{t('mcpSetup.env.required')}</Badge>
                  ) : null}
                </div>
                {requirement.description?.trim() ? (
                  <p className="text-[11px] leading-relaxed text-foreground-muted">
                    {requirement.description}
                  </p>
                ) : null}
                <Input
                  type={requirement.secret === false ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={disabled}
                  value={value}
                  placeholder={t('mcpSetup.env.valuePlaceholder')}
                  aria-label={t('mcpSetup.headers.requirementValueAria', { key: requirement.key })}
                  onChange={(event) => {
                    clearError();
                    const next = event.target.value;
                    setHeaderRequirementValues((current) => ({
                      ...current,
                      [requirement.key]: next,
                    }));
                  }}
                />
              </div>
            );
          })}

          {extraHeaderRows.map((row, index) => (
            <div key={index} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
              <Input
                value={row.key}
                spellCheck={false}
                disabled={disabled}
                placeholder={t('mcpSetup.headers.newKey')}
                aria-label={t('mcpSetup.headers.newKeyAria', { index: index + 1 })}
                onChange={(event) => {
                  clearError();
                  const next = event.target.value;
                  setExtraHeaderRows((current) =>
                    current.map((entry, at) => (at === index ? { ...entry, key: next } : entry)),
                  );
                }}
              />
              <Input
                type="password"
                autoComplete="off"
                value={row.value}
                disabled={disabled}
                placeholder={t('mcpSetup.env.newValue')}
                aria-label={t('mcpSetup.headers.newValueAria', { index: index + 1 })}
                onChange={(event) => {
                  clearError();
                  const next = event.target.value;
                  setExtraHeaderRows((current) =>
                    current.map((entry, at) => (at === index ? { ...entry, value: next } : entry)),
                  );
                }}
              />
              <IconButton
                type="button"
                size="sm"
                label={t('mcpSetup.headers.remove')}
                className="hover:text-danger"
                disabled={disabled}
                onClick={() => {
                  clearError();
                  setExtraHeaderRows((current) => current.filter((_, at) => at !== index));
                }}
              >
                <Trash2 aria-hidden className="size-4" />
              </IconButton>
            </div>
          ))}

          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled}
            leftIcon={<Plus aria-hidden className="size-3.5" />}
            onClick={() => {
              clearError();
              setExtraHeaderRows((current) => [...current, { key: '', value: '' }]);
            }}
          >
            {t('mcpSetup.headers.add')}
          </Button>
        </div>
        )}
      </div>

      {authRequired || oauthBusy ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-accent-soft px-3 py-2 text-[12px] text-accent">
          <span className="min-w-0 flex-1">
            {oauthBusy ? t('mcpSetup.oauth.waiting') : t('mcpSetup.oauth.required')}
          </span>
          {oauthChallenge ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void openExternal(oauthChallenge.authUrl)}
            >
              {t('mcpSetup.oauth.openLink')}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="primary"
            loading={oauthBusy}
            disabled={disabled || oauthBusy}
            onClick={() => void startOAuth()}
          >
            {t('mcpSetup.oauth.connect')}
          </Button>
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[12px] leading-relaxed text-danger"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={disabled}
          loading={busy === 'cancel'}
          onClick={() => void cancel()}
        >
          {t('mcpSetup.actions.cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="primary"
          disabled={disabled}
          loading={busy === 'save'}
          onClick={() => void submit()}
        >
          {t('mcpSetup.actions.saveTest')}
        </Button>
      </div>
    </section>
  );
}
