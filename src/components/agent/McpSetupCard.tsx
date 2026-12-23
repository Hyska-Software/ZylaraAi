import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink, Plus, Server, Trash2, TriangleAlert } from 'lucide-react';

import { openExternal } from '@/lib/genui/open-external';
import type { McpServerInput, McpSetupRequest } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Badge, Button, IconButton, Input, Label, Switch, Textarea } from '@/components/ui';

const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface McpSetupSubmitResult {
  ok: boolean;
  error?: string | null;
}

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

  const [name, setName] = useState(server.name);
  const [command, setCommand] = useState(server.command);
  const [argsText, setArgsText] = useState(server.args.join('\n'));
  const [cwd, setCwd] = useState(server.cwd ?? '');
  const [enabled, setEnabled] = useState(server.enabled);
  const [keptKeys, setKeptKeys] = useState<string[]>(server.envKeys);
  const [existingValues, setExistingValues] = useState<Record<string, string>>({});
  const [requirementValues, setRequirementValues] = useState<Record<string, string>>({});
  const [extraRows, setExtraRows] = useState<ExtraEnvRow[]>([]);
  const [busy, setBusy] = useState<'save' | 'cancel' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(server.name);
    setCommand(server.command);
    setArgsText(server.args.join('\n'));
    setCwd(server.cwd ?? '');
    setEnabled(server.enabled);
    setKeptKeys(server.envKeys);
    setExistingValues({});
    setRequirementValues({});
    setExtraRows([]);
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

  const submit = async () => {
    if (busy) return;
    const trimmedName = name.trim();
    const trimmedCommand = command.trim();
    if (!trimmedName) {
      setError(t('mcpSetup.errors.name'));
      return;
    }
    if (!trimmedCommand) {
      setError(t('mcpSetup.errors.command'));
      return;
    }

    const env: Record<string, string> = {};
    const keepEnv: string[] = [];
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
          return;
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
        return;
      }
      if (seenKeys.has(key)) {
        setError(t('mcpSetup.errors.envDuplicate', { key }));
        return;
      }
      if (!row.value) {
        setError(t('mcpSetup.errors.envValue', { key }));
        return;
      }
      seenKeys.add(key);
      env[key] = row.value;
    }

    const input: McpServerInput = {
      name: server.existing ? server.name : trimmedName,
      command: trimmedCommand,
      args: argsText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
      cwd: cwd.trim() ? cwd.trim() : null,
      enabled,
      env,
      keepEnv: server.existing ? keepEnv : [],
    };
    setBusy('save');
    setError(null);
    try {
      const result = await onSubmit(input);
      if (!result.ok) {
        setError(result.error || t('mcpSetup.errors.saveFailed'));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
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
        <span>{t('mcpSetup.warning')}</span>
      </div>

      <div className="mt-3 grid gap-3">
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
        </div>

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

        <div className="grid gap-3 sm:grid-cols-2">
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
          <div className="flex items-center sm:pt-6">
            <Switch
              checked={enabled}
              disabled={disabled}
              label={t('mcpSetup.enabled')}
              description={t('mcpSetup.enabledDescription')}
              onCheckedChange={(checked) => setEnabled(checked)}
            />
          </div>
        </div>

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
      </div>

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
