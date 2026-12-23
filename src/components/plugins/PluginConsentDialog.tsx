/**
 * Install/update consent. Permissions are shown before anything is extracted;
 * trusted/critical permissions and new permissions are called out explicitly.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, KeyRound, ShieldCheck, ShieldQuestion } from 'lucide-react';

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
} from '@/components/ui';
import { AgentIconTile } from '@/components/agents/AgentSurfaces';
import { pluginPermissionBase, pluginPermissionSpec } from '@/lib/plugins/contract';
import type { PluginPackageInspection, PluginRecord, PluginRisk } from '@/lib/plugins/types';
import { cn } from '@/lib/utils';

export interface PluginConsentData {
  id: string;
  name: string;
  version: string;
  publisher: string;
  signatureStatus: string;
  permissions: string[];
  newPermissions?: string[];
  trusted?: boolean;
  warnings?: string[];
  engineOk?: boolean;
  keyChanged?: boolean;
  keyFingerprint?: string | null;
  previousKeyFingerprint?: string | null;
}

const RISK_BADGE_TONE: Record<PluginRisk, 'neutral' | 'warning' | 'danger'> = {
  low: 'neutral',
  medium: 'warning',
  high: 'warning',
  critical: 'danger',
};

export function PluginConsentDialog({
  open,
  onOpenChange,
  data,
  busy,
  mode,
  devMode,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: PluginConsentData | null;
  busy: boolean;
  mode: 'install' | 'update';
  devMode: boolean;
  onConfirm: (permissions: string[], allowUnsigned: boolean, allowKeyRotation: boolean) => void;
}) {
  const { t } = useTranslation('plugins');
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [allowUnsigned, setAllowUnsigned] = useState(false);
  const [trustedPhrase, setTrustedPhrase] = useState('');
  const [keyPhrase, setKeyPhrase] = useState('');
  const dataRef = useRef(data);
  dataRef.current = data;
  const dataKey = data
    ? `${mode}:${data.id}:${data.version}:${data.signatureStatus}:${data.trusted ? '1' : '0'}:${
        data.keyChanged ? '1' : '0'
      }:${data.permissions.join('|')}:${(data.newPermissions ?? []).join('|')}`
    : '';

  useEffect(() => {
    const current = dataRef.current;
    if (!open || !current) return;
    setChecked(Object.fromEntries(current.permissions.map((permission) => [permission, true])));
    setAllowUnsigned(false);
    setTrustedPhrase('');
    setKeyPhrase('');
    // Reset only when the consent target identity changes (or the dialog opens),
    // never on a busy/parent re-render that happens during confirmation.
  }, [open, dataKey]);
  const keyChanged = Boolean(data?.keyChanged);

  const trusted =
    data?.trusted ||
    data?.permissions.some((permission) =>
      ['unsafe.renderer', 'ui.shell', 'ui.css.global', 'process.spawn', 'secrets.read'].includes(
        pluginPermissionBase(permission),
      ),
    );
  const critical = useMemo(
    () =>
      (data?.permissions ?? []).filter(
        (permission) => pluginPermissionSpec(permission)?.risk === 'critical',
      ),
    [data],
  );
  if (!data) return null;
  const unsigned = data.signatureStatus === 'unsigned';
  const signatureLabel =
    data.signatureStatus === 'verified'
      ? t('signature.verified')
      : data.signatureStatus === 'dev'
        ? t('signature.dev')
        : data.signatureStatus === 'invalid'
          ? t('signature.invalid')
          : t('signature.unsigned');
  const selected = Object.entries(checked)
    .filter(([, value]) => value)
    .map(([permission]) => permission);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[620px] max-w-[calc(100vw-2rem)] p-0" aria-describedby={undefined}>
        <DialogHeader className="border-b border-border/70 px-5 pb-3 pr-12 pt-5">
          <div className="flex items-start gap-3">
            <AgentIconTile
              icon={data.signatureStatus === 'verified' ? ShieldCheck : ShieldQuestion}
              tone={
                data.signatureStatus === 'verified'
                  ? 'success'
                  : data.signatureStatus === 'dev'
                    ? 'accent'
                    : 'warning'
              }
              size="md"
            />
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-[16px]">
                {mode === 'update'
                  ? t('consent.updateTitle', { name: data.name })
                  : t('consent.installTitle', { name: data.name })}
              </DialogTitle>
              <DialogDescription className="mt-1 text-[12px] leading-relaxed text-foreground-muted">
                {t('consent.description', {
                  version: data.version,
                  publisher: data.publisher,
                })}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <ScrollArea className="max-h-[52vh]">
          <div className="flex flex-col gap-4 px-5 py-4">
            <section className="ui-info-card rounded-2xl bg-surface/80 p-3.5">
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <span className="text-foreground-muted">{t('consent.publisher')}</span>
                <span className="font-medium text-foreground">{data.publisher}</span>
                <span className="text-foreground-subtle">·</span>
                <span className="text-foreground-muted">{t('consent.version')}</span>
                <span className="font-mono text-foreground">{data.version}</span>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <Badge
                  tone={
                    data.signatureStatus === 'verified'
                      ? 'success'
                      : data.signatureStatus === 'dev'
                        ? 'accent'
                        : 'warning'
                  }
                  size="md"
                >
                  {data.signatureStatus === 'verified' ? (
                    <ShieldCheck aria-hidden="true" className="size-3" />
                  ) : (
                    <ShieldQuestion aria-hidden="true" className="size-3" />
                  )}
                  {signatureLabel}
                </Badge>
                {data.trusted ? (
                  <Badge tone="danger" size="md">
                    <AlertTriangle aria-hidden="true" className="size-3" />
                    {t('signature.trusted')}
                  </Badge>
                ) : null}
                {data.engineOk === false ? (
                  <Badge tone="danger" size="md">
                    {t('consent.engineMismatch')}
                  </Badge>
                ) : null}
              </div>
            </section>

            {trusted ? (
              <div className="ui-info-card flex items-start gap-3 rounded-2xl bg-surface/80 px-3.5 py-3">
                <AgentIconTile icon={AlertTriangle} tone="danger" size="md" />
                <div className="min-w-0 flex-1 text-[12px]">
                  <p className="font-semibold text-foreground">
                    {t('consent.trustedWarningTitle')}
                  </p>
                  <p className="mt-1 leading-relaxed text-foreground-muted">
                    {t('consent.trustedWarningBody')}
                  </p>
                  <label className="mt-3 block text-[11.5px] font-medium text-foreground">
                    {t('consent.trustedConfirmLabel', { id: data.id })}
                    <Input
                      value={trustedPhrase}
                      onChange={(event) => setTrustedPhrase(event.target.value)}
                      placeholder={data.id}
                      autoComplete="off"
                      spellCheck={false}
                      className="mt-1 h-9 bg-background/60 font-mono text-[12px]"
                    />
                  </label>
                  {trustedPhrase.trim().length > 0 &&
                  trustedPhrase.trim() !== data.id ? (
                    <p className="mt-1 text-[11px] text-danger">
                      {t('consent.trustedConfirmMismatch')}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}

            {keyChanged ? (
              <div className="ui-info-card flex items-start gap-3 rounded-2xl bg-surface/80 px-3.5 py-3">
                <AgentIconTile icon={KeyRound} tone="danger" size="md" />
                <div className="min-w-0 flex-1 text-[12px]">
                  <p className="font-semibold text-foreground">
                    {t('consent.keyChangedTitle')}
                  </p>
                  <p className="mt-1 leading-relaxed text-foreground-muted">
                    {t('consent.keyChangedBody')}
                  </p>
                  <code className="mt-2 block break-all rounded-lg bg-surface-hover/40 px-2.5 py-1.5 font-mono text-[10.5px] text-foreground-muted ring-1 ring-inset ring-border/45">
                    {data.previousKeyFingerprint?.slice(0, 24) ?? '—'} →{' '}
                    {data.keyFingerprint?.slice(0, 24) ?? '—'}
                  </code>
                  <label className="mt-3 block text-[11.5px] font-medium text-foreground">
                    {t('consent.keyConfirmLabel', { id: data.id })}
                    <Input
                      value={keyPhrase}
                      onChange={(event) => setKeyPhrase(event.target.value)}
                      placeholder={data.id}
                      autoComplete="off"
                      spellCheck={false}
                      className="mt-1 h-9 bg-background/60 font-mono text-[12px]"
                    />
                  </label>
                  {keyPhrase.trim().length > 0 && keyPhrase.trim() !== data.id ? (
                    <p className="mt-1 text-[11px] text-danger">
                      {t('consent.keyConfirmMismatch')}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}

            <section>
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[12px] font-semibold text-foreground">
                  {t('consent.permissionsTitle', { count: data.permissions.length })}
                </h3>
                <span className="inline-flex items-center gap-1 text-[11px] text-foreground-subtle">
                  <KeyRound aria-hidden="true" className="size-3" />
                  {t('consent.permissionsHint')}
                </span>
              </div>
              {data.permissions.length === 0 ? (
                <p className="ui-info-card rounded-2xl bg-surface/80 px-3.5 py-2.5 text-[12px] text-foreground-muted">
                  {t('consent.noPermissions')}
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {data.permissions.map((permission) => {
                    const spec = pluginPermissionSpec(permission);
                    const base = pluginPermissionBase(permission);
                    const risk = (spec?.risk ?? 'critical') as PluginRisk;
                    const isNew = data.newPermissions?.includes(permission);
                    return (
                      <li key={permission}>
                        <label
                          className={cn(
                            'flex cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2.5 ring-1 ring-inset transition-colors',
                            isNew
                              ? 'bg-accent-soft/40 ring-accent/25'
                              : 'bg-surface-hover/40 ring-border/45 hover:bg-surface-hover/60',
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked[permission] ?? false}
                            onChange={(event) =>
                              setChecked((current) => ({
                                ...current,
                                [permission]: event.target.checked,
                              }))
                            }
                            className="mt-0.5"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <code className="text-[11px] font-medium text-foreground">
                                {base}
                              </code>
                              {permission !== base ? (
                                <span className="text-[10.5px] text-foreground-subtle">
                                  {permission.slice(base.length + 1)}
                                </span>
                              ) : null}
                              <Badge tone={RISK_BADGE_TONE[risk]}>{t(`risk.${risk}`)}</Badge>
                              {isNew ? (
                                <Badge tone="accent">{t('consent.newPermission')}</Badge>
                              ) : null}
                            </span>
                            <span className="mt-0.5 block text-[11px] leading-relaxed text-foreground-muted">
                              {spec?.description ?? t('consent.unknownPermission')}
                            </span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {unsigned && devMode ? (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl bg-warning-soft/30 px-3.5 py-3 text-[12px] text-warning ring-1 ring-inset ring-warning/20">
                <input
                  type="checkbox"
                  checked={allowUnsigned}
                  onChange={(event) => setAllowUnsigned(event.target.checked)}
                  className="mt-0.5"
                />
                <span className="min-w-0">
                  <span className="font-semibold">{t('consent.allowUnsigned')}</span>
                  <span className="mt-0.5 block text-[11px] leading-relaxed text-foreground-muted">
                    {t('consent.allowUnsignedHint')}
                  </span>
                </span>
              </label>
            ) : null}

            {critical.length > 0 ? (
              <p className="flex items-start gap-2 rounded-2xl bg-danger-soft/25 px-3.5 py-2.5 text-[11px] leading-relaxed text-danger ring-1 ring-inset ring-danger/20">
                <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{t('consent.criticalHint', { count: critical.length })}</span>
              </p>
            ) : null}
          </div>
        </ScrollArea>

        <DialogFooter className="border-t border-border/70 px-5 py-3">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
            {t('consent.cancel')}
          </Button>
          <Button
            size="sm"
            variant="primary"
            loading={busy}
            onClick={() =>
              onConfirm(
                selected,
                allowUnsigned,
                keyChanged && keyPhrase.trim() === data.id,
              )
            }
            disabled={
              busy ||
              (unsigned && !allowUnsigned) ||
              (trusted && trustedPhrase.trim() !== data.id) ||
              (keyChanged && keyPhrase.trim() !== data.id)
            }
          >
            {busy
              ? t('consent.installing')
              : mode === 'update'
                ? t('consent.update')
                : t('consent.install')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function consentFromInspection(
  inspection: PluginPackageInspection,
  newPermissions: string[] = [],
  installed?: PluginRecord,
): PluginConsentData {
  const keyChanged = Boolean(
    installed?.keyFingerprint &&
      inspection.keyFingerprint &&
      installed.keyFingerprint !== inspection.keyFingerprint,
  );
  return {
    id: inspection.manifest.id,
    name: inspection.manifest.name,
    version: inspection.manifest.version,
    publisher: inspection.manifest.publisher.name,
    signatureStatus: inspection.signatureStatus,
    permissions: inspection.permissions,
    newPermissions,
    trusted: inspection.manifest.trusted,
    warnings: inspection.warnings,
    engineOk: inspection.engineOk,
    keyChanged,
    keyFingerprint: inspection.keyFingerprint,
    previousKeyFingerprint: installed?.keyFingerprint,
  };
}
