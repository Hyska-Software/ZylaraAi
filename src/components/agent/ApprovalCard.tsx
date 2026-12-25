import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  Check,
  ChevronDown,
  Eye,
  FilePenLine,
  Flame,
  FolderLock,
  Globe,
  KeyRound,
  MousePointerClick,
  ShieldQuestion,
  SquareTerminal,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { api } from '@/lib/api';
import { parseMcpWireName } from '@/lib/mcp';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Textarea,
  type BadgeVariant,
} from '@/components/ui';
import type {
  ApprovalDecision,
  ApprovalOption,
  ApprovalRequest,
  ApprovalScope,
  RiskClass,
} from '@/lib/types';
import { cn } from '@/lib/utils';

/** Opções extras devolvidas junto da decisão (espelha `api.respondApproval`). */
export interface ApprovalDecisionOptions {
  /** Escopo escolhido em "Sempre permitir". */
  scope?: ApprovalScope | null;
  /** Motivo da negação (volta para o agente). */
  feedback?: string | null;
  /** Id da opção do pedido escolhida (quando o backend manda `options`). */
  optionId?: string;
}

/** Resolução já conhecida pelo host (replay, decisão otimista ou timeout). */
export interface ApprovalResolution {
  decision: ApprovalDecision;
  scope?: ApprovalScope | null;
  feedback?: string | null;
}

export interface ApprovalCardProps {
  approval: ApprovalRequest;
  onDecide: (decision: ApprovalDecision, options?: ApprovalDecisionOptions) => void;
  /** Quando o host já resolveu o pedido, renderiza a linha compacta. */
  resolution?: ApprovalResolution | null;
  /** Desabilita as ações enquanto o host aguarda o backend. */
  responding?: boolean;
  /** Escopo de uma regra já salva para esta tool (mostrado no menu), se houver. */
  savedScope?: ApprovalScope | null;
  className?: string;
}

interface RiskMeta {
  labelKey: string;
  tone: BadgeVariant;
  Icon: LucideIcon;
  /** Título humano do card quando o backend manda um título vazio. */
  askKey: string;
}

/** Rótulos e cores (sempre acompanhados de texto — nunca só cor) por classe de risco. */
const RISK: Record<RiskClass, RiskMeta> = {
  read: { labelKey: 'approval.risk.read', tone: 'neutral', Icon: Eye, askKey: 'approval.ask.read' },
  write: {
    labelKey: 'approval.risk.write',
    tone: 'outline',
    Icon: FilePenLine,
    askKey: 'approval.ask.write',
  },
  shell: {
    labelKey: 'approval.risk.shell',
    tone: 'warning',
    Icon: SquareTerminal,
    askKey: 'approval.ask.shell',
  },
  outside: {
    labelKey: 'approval.risk.outside',
    tone: 'warning',
    Icon: FolderLock,
    askKey: 'approval.ask.outside',
  },
  secret: {
    labelKey: 'approval.risk.secret',
    tone: 'warning',
    Icon: KeyRound,
    askKey: 'approval.ask.secret',
  },
  destroy: {
    labelKey: 'approval.risk.destroy',
    tone: 'danger',
    Icon: Flame,
    askKey: 'approval.ask.destroy',
  },
  network: {
    labelKey: 'approval.risk.network',
    tone: 'warning',
    Icon: Globe,
    askKey: 'approval.ask.network',
  },
  computer: {
    labelKey: 'approval.risk.computer',
    tone: 'warning',
    Icon: MousePointerClick,
    askKey: 'approval.ask.computer',
  },
  ask: {
    labelKey: 'approval.risk.ask',
    tone: 'accent',
    Icon: ShieldQuestion,
    askKey: 'approval.ask.ask',
  },
};

const SCOPE_LABEL: Record<ApprovalScope, string> = {
  session: 'approval.scope.session',
  agent: 'approval.scope.agent',
  workspace: 'approval.scope.workspace',
  global: 'approval.scope.global',
};

const SCOPE_SHORT: Record<ApprovalScope, string> = {
  session: 'approval.scopeShort.session',
  agent: 'approval.scopeShort.agent',
  workspace: 'approval.scopeShort.workspace',
  global: 'approval.scopeShort.global',
};

const SCOPE_ORDER: ApprovalScope[] = ['session', 'agent', 'workspace', 'global'];

const MAX_LISTED_PATHS = 5;

type Translate = TFunction<'agents'>;

function resolutionText(resolution: ApprovalResolution, t: Translate): string {
  switch (resolution.decision) {
    case 'approved':
      return resolution.scope
        ? t('approval.resolved.allowedWithScope', { scope: t(SCOPE_SHORT[resolution.scope]) })
        : t('approval.resolved.allowed');
    case 'denied': {
      const reason = resolution.feedback?.trim();
      return reason
        ? t('approval.resolved.deniedWithReason', { reason })
        : t('approval.resolved.denied');
    }
    case 'cancelled':
      return t('approval.resolved.cancelled');
    case 'expired':
      return t('approval.resolved.expired');
    default:
      return t('approval.resolved.resolved');
  }
}

/**
 * Aprovação inline da timeline (WORKBENCH §5.3): mostra o alvo exato (comando,
 * paths, segredo, path externo), a classe de risco e as três saídas — permitir,
 * negar (com motivo opcional) e "sempre permitir" em um escopo. Puramente
 * apresentacional: a decisão sobe via `onDecide`.
 */
export function ApprovalCard({
  approval,
  onDecide,
  resolution,
  responding = false,
  savedScope = null,
  className,
}: ApprovalCardProps) {
  const { t } = useTranslation('agents');
  const titleId = useId();
  const descriptionId = useId();
  const reasonId = useId();
  const allowRef = useRef<HTMLButtonElement>(null);
  const [denying, setDenying] = useState(false);
  const [reason, setReason] = useState('');
  const [ownResolution, setOwnResolution] = useState<ApprovalResolution | null>(null);

  // A resolução do host manda; sem ela vale a decisão otimista local.
  useEffect(() => {
    if (resolution) setOwnResolution(resolution);
  }, [resolution]);

  const resolved = resolution ?? ownResolution;
  const busy = responding;

  // Foco inicial no primário (WORKBENCH §10). Roda no mount de cada pedido.
  useEffect(() => {
    if (!resolved) allowRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- foco só no mount/novo pedido
  }, [approval.id]);

  const risk = RISK[approval.risk] ?? RISK.ask;
  const riskLabel = t(risk.labelKey as never);
  const riskAsk = t(risk.askKey as never);
  const RiskIcon = risk.Icon;
  const parsedMcpTool = parseMcpWireName(approval.tool);
  const toolLabel = parsedMcpTool
    ? `${parsedMcpTool.server} · ${parsedMcpTool.tool}`
    : approval.tool;

  const allowOption: ApprovalOption | null =
    approval.options.find((option) => !option.scope) ?? approval.options[0] ?? null;

  // Prefer the scopes the backend offered for this risk class: computer use
  // supports session/persona grants, never workspace/global. Older fixtures
  // without explicit options keep the full fallback list.
  const scopeItems = SCOPE_ORDER.flatMap((scope) => {
    const option = approval.options.find((candidate) => candidate.scope === scope);
    if (!option && approval.options.length > 0) return [];
    return [{ scope, option, label: option?.label ?? t(SCOPE_LABEL[scope]) }];
  });

  const decide = (decision: ApprovalDecision, options?: ApprovalDecisionOptions) => {
    if (busy || resolved) return;
    setOwnResolution({
      decision,
      scope: options?.scope ?? null,
      feedback: options?.feedback ?? null,
    });
    setDenying(false);
    onDecide(decision, options);
  };

  const deny = () => {
    const feedback = reason.trim();
    decide('denied', feedback ? { feedback } : undefined);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || resolved || busy) return;
    event.preventDefault();
    event.stopPropagation();
    if (denying) {
      // Esc fecha o campo de motivo sem negar por acidente.
      setDenying(false);
      setReason('');
      return;
    }
    decide('denied');
  };

  const announcement = resolved
    ? t('approval.announce.resolved', { status: resolutionText(resolved, t) })
    : t('approval.announce.needed', {
        title: approval.title || riskAsk,
        risk: riskLabel,
      });

  return (
    <div
      role={resolved ? undefined : 'alertdialog'}
      aria-labelledby={resolved ? undefined : titleId}
      aria-describedby={resolved ? undefined : descriptionId}
      aria-busy={busy || undefined}
      onKeyDown={handleKeyDown}
      className={cn(
        'rounded-xl bg-surface',
        resolved ? 'px-3 py-2' : 'p-3',
        !resolved && dangerRing(approval.risk),
        className,
      )}
    >
      <p aria-live="assertive" className="sr-only">
        {announcement}
      </p>

      {resolved ? (
        <ResolvedLine resolution={resolved} />
      ) : (
        <>
          <div className="flex min-w-0 items-start gap-2">
            <RiskIcon
              aria-hidden
              className={cn('mt-0.5 size-4 shrink-0', riskColor(approval.risk))}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 id={titleId} className="min-w-0 flex-1 text-[13px] font-medium leading-snug text-foreground">
                  {approval.title || riskAsk}
                </h3>
                <Badge variant={risk.tone}>{riskLabel}</Badge>
                <span
                  title={approval.tool}
                  className="font-mono text-[11px] text-foreground-muted"
                >
                  {toolLabel}
                </span>
              </div>
              <div id={descriptionId} className="mt-2 flex flex-col gap-2">
                <ApprovalDetailView
                  title={approval.title || riskAsk}
                  detail={approval.detail}
                  preview={approval.preview}
                />
              </div>
            </div>
          </div>

          {denying ? (
            <div className="mt-3 flex flex-col gap-2">
              <label htmlFor={reasonId} className="text-[11px] font-medium text-foreground-muted">
                {t('approval.reasonLabel')}
              </label>
              <Textarea
                id={reasonId}
                value={reason}
                rows={2}
                autoFocus
                placeholder={t('approval.reasonPlaceholder')}
                onChange={(event) => setReason(event.target.value)}
              />
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => { setDenying(false); setReason(''); }}>
                  {t('common:actions.cancel')}
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  disabled={busy}
                  onClick={deny}
                  leftIcon={<X className="size-4" />}
                >
                  {t('approval.deny')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                ref={allowRef}
                size="sm"
                variant="primary"
                disabled={busy}
                loading={busy}
                onClick={() => decide('approved', { optionId: allowOption?.id })}
                leftIcon={<Check className="size-4" />}
              >
                {allowOption?.label ?? t('approval.allow')}
              </Button>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => setDenying(true)}>
                {t('approval.deny')}
              </Button>
              {scopeItems.length > 0 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      rightIcon={<ChevronDown className="size-3.5" />}
                    >
                      {t('approval.allowAlways')}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuLabel>{t('approval.rememberFor')}</DropdownMenuLabel>
                    {savedScope ? (
                      <p className="px-2 pb-1 text-[11px] leading-snug text-foreground-muted">
                        {t('approval.savedRule', { scope: t(SCOPE_SHORT[savedScope]) })}
                      </p>
                    ) : null}
                    {scopeItems.map(({ scope, option, label }) => (
                      <DropdownMenuItem
                        key={scope}
                        checked={savedScope === scope}
                        onSelect={() => decide('approved', { scope, optionId: option?.id })}
                      >
                        {label}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    <p className="px-2 py-1 text-[11px] leading-snug text-foreground-muted">
                      {t('approval.ruleOnlyFor', { tool: toolLabel })}
                    </p>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ResolvedLine({ resolution }: { resolution: ApprovalResolution }) {
  const { t } = useTranslation('agents');
  const approved = resolution.decision === 'approved';
  return (
    <div className="flex items-center gap-2 text-[12px] text-foreground-muted" role="status">
      {approved ? (
        <Check aria-hidden className="size-3.5 shrink-0 text-success" />
      ) : (
        <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-warning" />
      )}
      <span className="min-w-0 break-words">{resolutionText(resolution, t)}</span>
    </div>
  );
}

function riskColor(risk: RiskClass): string {
  switch (risk) {
    case 'destroy':
      return 'text-danger';
    case 'shell':
    case 'secret':
    case 'outside':
    case 'network':
    case 'computer':
      return 'text-warning';
    case 'read':
      return 'text-foreground-muted';
    default:
      return 'text-foreground-muted';
  }
}

function dangerRing(risk: RiskClass): string {
  return risk === 'destroy' ? 'bg-danger-soft/60' : '';
}

function ComputerActionDetail({
  detail,
}: {
  detail: Extract<ApprovalRequest['detail'], { kind: 'computer_action' }>;
}) {
  const { t } = useTranslation('agents');
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let disposed = false;
    if (!detail.screenshotPath) return;
    void api
      .computerScreenshotPreview(detail.screenshotPath)
      .then((value) => {
        if (!disposed) setSrc(value);
      })
      .catch(() => {
        if (!disposed) setError(true);
      });
    return () => {
      disposed = true;
    };
  }, [detail.screenshotPath]);

  return (
    <div className="flex flex-col gap-2">
      <p className="text-[12px] text-foreground">
        {t('approval.computer.action', { action: detail.action })}
      </p>
      <p className="break-words font-mono text-[11px] text-foreground-muted">
        {detail.target}
      </p>
      {detail.textLength != null ? (
        <p className="text-[11px] text-foreground-muted">
          {t('approval.computer.textLength', { count: detail.textLength })}
        </p>
      ) : null}
      {detail.sensitive ? (
        <p className="rounded-lg bg-warning-soft px-2 py-1 text-[11px] text-warning">
          {t('approval.computer.sensitive')}
        </p>
      ) : null}
      {src ? (
        <img
          src={src}
          alt={t('approval.computer.screenshotAlt')}
          className="max-h-72 w-full rounded-lg object-contain"
        />
      ) : detail.screenshotPath && !error ? (
        <p className="text-[11px] text-foreground-subtle">{t('approval.computer.loadingScreenshot')}</p>
      ) : (
        <p className="text-[11px] text-foreground-subtle">
          {t('approval.computer.noScreenshot')}
        </p>
      )}
    </div>
  );
}

function ApprovalDetailView({
  detail,
  preview,
  title,
}: {
  detail: ApprovalRequest['detail'];
  preview?: string | null;
  title: string;
}): ReactNode {
  const { t } = useTranslation('agents');
  switch (detail.kind) {
    case 'command':
      return (
        <div className="flex flex-col gap-1">
          <p className="text-[11px] text-foreground-muted">
            cwd: <span className="font-mono text-foreground-muted">{detail.workdir}</span>
          </p>
          <pre
            aria-label={t('approval.commandAria', { title })}
            tabIndex={0}
            className="max-h-40 overflow-auto rounded-lg bg-background px-2.5 py-2 font-mono text-[12px] leading-relaxed text-foreground [overflow-wrap:anywhere]"
          >
            {detail.command}
          </pre>
        </div>
      );
    case 'paths': {
      const visible = detail.paths.slice(0, MAX_LISTED_PATHS);
      const hidden = detail.paths.length - visible.length;
      return (
        <div className="flex flex-col gap-1">
          <p className="text-[11px] text-foreground-muted">
            {detail.change || t('approval.paths.change')}
          </p>
          <ul aria-label={t('approval.paths.listAria')} className="flex flex-col gap-0.5">
            {visible.map((path) => (
              <li key={path} className="truncate font-mono text-[12px] text-foreground-muted" title={path}>
                {path}
              </li>
            ))}
            {hidden > 0 ? (
              <li className="text-[11px] text-foreground-muted">
                {t('approval.paths.more', { count: hidden })}
              </li>
            ) : null}
          </ul>
          {preview ? (
            <pre
              aria-label={t('approval.paths.previewAria')}
              tabIndex={0}
              className="max-h-40 overflow-auto rounded-lg bg-background px-2.5 py-2 font-mono text-[11px] leading-relaxed text-foreground-muted [overflow-wrap:anywhere]"
            >
              {preview}
            </pre>
          ) : null}
        </div>
      );
    }
    case 'secret':
      return (
        <div className="flex flex-col gap-1">
          <p className="text-[11px] text-foreground-muted">{t('approval.secret.title')}</p>
          <p className="break-all font-mono text-[12px] text-foreground-muted">{detail.path}</p>
          <p className="text-[11px] leading-snug text-warning">
            {t('approval.secret.note')}
          </p>
        </div>
      );
    case 'outside':
      return (
        <div className="flex flex-col gap-1">
          <p className="break-all font-mono text-[12px] text-foreground-muted">{detail.path}</p>
          <p className="text-[11px] leading-snug text-warning">
            {t('approval.outside.note')}
          </p>
        </div>
      );
    case 'computer_action':
      return <ComputerActionDetail detail={detail} />;
    case 'other':
      return (
        <p className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-foreground-muted">
          {detail.text}
        </p>
      );
    default:
      return null;
  }
}
