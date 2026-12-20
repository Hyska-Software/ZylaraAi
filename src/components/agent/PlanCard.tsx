import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ChevronDown, ChevronRight, ListChecks, Target } from 'lucide-react';
import { Markdown } from '@/components/chat/Markdown';
import { Badge, Button, Spinner, Textarea } from '@/components/ui';
import type { PlanView } from '@/lib/types';
import { cn, relativeTime } from '@/lib/utils';
import {
  AGENT_INFO_BODY,
  AGENT_INFO_CARD,
  AGENT_INFO_HEADER_DIVIDER,
  AGENT_INFO_NOTE,
  AGENT_INFO_SUBTLE,
  AGENT_INFO_TILE,
  AGENT_INFO_TILE_TONES,
  AGENT_INFO_TITLE,
} from './agentInfoStyles';

/** Saídas do card de plano (WORKBENCH §5.4). */
export type PlanAction = 'approve_run' | 'approve_review' | 'approve_goal' | 'keep_planning';

/** A partir deste tamanho o conteúdo é recolhido/rolável (WORKBENCH §5.2). */
const LONG_PLAN_CHARS = 1_200;

export interface PlanCardProps {
  /** Nunca `undefined`: payload inválido degrada para uma linha curta. */
  plan: PlanView | null;
  /**
   * Callback do gate interativo. `feedback` acompanha apenas
   * `keep_planning`; aprovações não carregam mais markdown editado.
   */
  onAction?: (action: PlanAction, feedback?: string) => void;
  /** Somente leitura (timeline/histórico e popover): nunca mostra ações mortas. */
  readOnly?: boolean;
  /**
   * Quando presente, o botão "Ver plano" do estado aprovado abre o plano em
   * outra superfície (aba central do Code) em vez de expandir inline.
   */
  onViewPlan?: (plan: PlanView) => void;
  /** Enquanto o host envia a decisão: desabilita as ações e marca `aria-busy`. */
  busy?: boolean;
  /**
   * Pré-condição que impede "Executar como Objetivo" (objetivo ativo/pausado/
   * bloqueado). O botão fica desabilitado e o motivo é anunciado pelo card.
   */
  goalBlockedReason?: string | null;
  /**
   * `true` (default) caps the Markdown body with its own scroll in the
   * transcript. `false` renders the full body and lets the host own the only
   * scroll surface (composer popover), avoiding nested wheel traps.
   */
  scrollable?: boolean;
  className?: string;
}

/**
 * Card do modo Plano no padrão Clesson: superfície com glint de topo, tile de
 * ícone, tipografia compacta e estados semânticos tokenizados.
 *
 * - Interativo (gate ao vivo): `role="alertdialog"`, foco no botão primário,
 *   `Esc` fecha o feedback ou devolve o plano (`keep_planning`),
 *   `aria-busy`/`disabled` durante o envio e anúncio `aria-live` curto.
 * - `readOnly` (timeline/popover): mesmas informações, **sem** botões — um
 *   card histórico não pode prometer ações que não existem.
 * - "Executar como Objetivo" aprova/persiste o plano via o mesmo gate e cria
 *   um Goal no backend; a primeira rodada roda ao fim do turno.
 */
export function PlanCard({
  plan,
  onAction,
  readOnly = false,
  onViewPlan,
  busy = false,
  goalBlockedReason = null,
  scrollable = true,
  className,
}: PlanCardProps) {
  const { t } = useTranslation('agents');
  const titleId = useId();
  const contentId = useId();
  const feedbackId = useId();
  const goalBlockedId = useId();
  const primaryRef = useRef<HTMLButtonElement>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedback, setFeedback] = useState('');
  // Recolhido por padrão no histórico quando o plano é longo.
  const [expanded, setExpanded] = useState(false);

  const markdown = plan?.markdown?.trim() ?? '';
  const persistedFeedback = plan?.feedback?.trim() ?? '';
  const state = plan?.state ?? 'inactive';
  const reviewing = state === 'reviewing';
  const approved = state === 'approved';
  const planning = state === 'planning';
  const interactive = reviewing && !readOnly;
  const long = markdown.length > LONG_PLAN_CHARS;
  const goalBlocked = Boolean(goalBlockedReason);

  // Foco inicial no primário (WORKBENCH §10). Roda ao montar o gate; não
  // rouba o foco de novo quando `busy` alterna.
  useEffect(() => {
    if (!interactive) return;
    primaryRef.current?.focus();
  }, [interactive, state]);

  if (!plan) {
    return (
      <p role="status" className={cn(AGENT_INFO_NOTE, 'text-[12px]', className)}>
        {t('plan.unavailable')}
      </p>
    );
  }

  if (state === 'inactive' && !markdown && !persistedFeedback) return null;

  const act = (action: PlanAction, feedbackValue?: string) => {
    if (!onAction || busy) return;
    // Preserva a assinatura curta do card quando não há feedback.
    if (feedbackValue === undefined) onAction(action);
    else onAction(action, feedbackValue);
  };

  const approve = (action: 'approve_run' | 'approve_review' | 'approve_goal') => {
    if (busy) return;
    act(action);
  };

  const submitFeedback = () => {
    if (busy) return;
    const value = feedback.trim();
    setFeedbackOpen(false);
    setFeedback('');
    act('keep_planning', value ? value : undefined);
  };

  const handleFeedbackKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      submitFeedback();
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!interactive || event.key !== 'Escape' || busy) return;
    // Esc nunca aprova/nega por acidente: fecha o feedback ou devolve o plano
    // para o agente continuar planejando.
    event.preventDefault();
    event.stopPropagation();
    if (feedbackOpen) {
      setFeedbackOpen(false);
      setFeedback('');
      return;
    }
    act('keep_planning');
  };

  const announcement = busy
    ? t('plan.announce.sending')
    : interactive
      ? t('plan.announce.waiting')
      : '';

  if (approved) {
    return (
      <div className={cn(AGENT_INFO_CARD, className)}>
        <div className="flex flex-wrap items-center gap-2.5 px-3.5 py-3">
          <span
            aria-hidden
            className={cn(AGENT_INFO_TILE, AGENT_INFO_TILE_TONES.success)}
          >
            <CheckCircle2 className="size-4" strokeWidth={1.75} />
          </span>
          <div className="min-w-0 flex-1">
            <p className={AGENT_INFO_TITLE}>{t('plan.approved')}</p>
            <p className={cn(AGENT_INFO_SUBTLE, 'mt-0.5 tabular-nums')}>
              {relativeTime(plan.updatedAt)}
            </p>
          </div>
          {markdown ? (
            onViewPlan ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onViewPlan(plan)}
                rightIcon={<ChevronRight className="size-3.5" />}
              >
                {t('plan.view')}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                aria-expanded={expanded}
                aria-controls={contentId}
                onClick={() => setExpanded((value) => !value)}
                rightIcon={
                  expanded ? (
                    <ChevronDown className="size-3.5" />
                  ) : (
                    <ChevronRight className="size-3.5" />
                  )
                }
              >
                {t('plan.view')}
              </Button>
            )
          ) : null}
        </div>
        {expanded && markdown ? (
          <div
            id={contentId}
            tabIndex={scrollable ? 0 : undefined}
            className={cn(
              'border-t border-border/70 px-3.5 py-3',
              scrollable &&
                'max-h-72 overflow-y-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
            )}
          >
            <PlanMarkdown markdown={markdown} />
          </div>
        ) : null}
      </div>
    );
  }

  const headerTone = planning
    ? 'accent'
    : reviewing && persistedFeedback
      ? 'warning'
      : reviewing
        ? 'accent'
        : 'neutral';

  return (
    <section
      role={interactive ? 'alertdialog' : undefined}
      aria-label={interactive ? undefined : t('plan.aria')}
      aria-labelledby={interactive ? titleId : undefined}
      aria-busy={busy || undefined}
      onKeyDown={handleKeyDown}
      className={cn(AGENT_INFO_CARD, className)}
    >
      {interactive ? (
        <p aria-live="assertive" className="sr-only">
          {announcement}
        </p>
      ) : null}

      <header className={AGENT_INFO_HEADER_DIVIDER}>
        <span
          aria-hidden
          className={cn(AGENT_INFO_TILE, AGENT_INFO_TILE_TONES[headerTone])}
        >
          <ListChecks className="size-4" strokeWidth={1.75} />
        </span>
        <h3 id={titleId} className={cn(AGENT_INFO_TITLE, 'flex-1')}>
          {planning
            ? t('plan.title.planning')
            : persistedFeedback
              ? t('plan.title.returned')
              : t('plan.title.proposed')}
        </h3>
        {planning ? <Spinner size="xs" label={t('plan.planningAria')} /> : null}
        {reviewing ? (
          <Badge variant={persistedFeedback ? 'warning' : 'accent'}>
            {persistedFeedback ? t('plan.badge.notApproved') : t('plan.badge.waiting')}
          </Badge>
        ) : null}
        {readOnly && reviewing ? <Badge variant="outline">{t('plan.readOnly')}</Badge> : null}
        <span className={cn(AGENT_INFO_SUBTLE, 'shrink-0 tabular-nums')}>
          {relativeTime(plan.updatedAt)}
        </span>
      </header>

      <div className={AGENT_INFO_BODY}>
        {persistedFeedback ? (
          <div className="flex min-w-0 flex-col gap-1 rounded-xl bg-warning-soft/70 px-3 py-2 ring-1 ring-inset ring-warning/20">
            <p className="text-[11px] font-semibold text-warning">
              {t('plan.previousFeedback')}
            </p>
            <p className="min-w-0 break-words text-[12px] leading-relaxed text-foreground-muted">
              {persistedFeedback}
            </p>
          </div>
        ) : null}

        <div id={contentId} className="min-w-0">
          {markdown ? (
            <div
              tabIndex={scrollable ? 0 : undefined}
              className={cn(
                'min-w-0',
                scrollable &&
                  'rounded-xl bg-background/40 p-2.5 ring-1 ring-inset ring-border/50 overflow-y-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                scrollable && (interactive ? 'max-h-80' : expanded ? 'max-h-72' : 'max-h-32'),
              )}
            >
              <PlanMarkdown markdown={markdown} />
            </div>
          ) : (
            <p className="text-[12px] leading-relaxed text-foreground-muted">
              {planning ? t('plan.empty.preparing') : t('plan.empty.noContent')}
            </p>
          )}
          {!interactive && long && scrollable ? (
            <Button
              size="sm"
              variant="ghost"
              className="mt-1.5"
              aria-expanded={expanded}
              aria-controls={contentId}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? t('plan.collapse') : t('plan.expand')}
            </Button>
          ) : null}
        </div>

        {interactive ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                ref={primaryRef}
                size="sm"
                variant="primary"
                disabled={busy}
                onClick={() => approve('approve_run')}
              >
                {t('plan.actions.approveRun')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => approve('approve_review')}
              >
                {t('plan.actions.approveReview')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-expanded={feedbackOpen}
                aria-controls={feedbackId}
                disabled={busy}
                onClick={() => setFeedbackOpen((value) => !value)}
              >
                {t('plan.actions.keepPlanning')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy || goalBlocked}
                aria-describedby={goalBlocked ? goalBlockedId : undefined}
                title={t('plan.actions.approveGoalTitle')}
                leftIcon={<Target aria-hidden className="size-3.5" />}
                onClick={() => approve('approve_goal')}
              >
                {t('plan.actions.approveGoal')}
              </Button>
            </div>

            {goalBlocked ? (
              <p id={goalBlockedId} className="text-[11px] leading-relaxed text-foreground-muted">
                {goalBlockedReason}
              </p>
            ) : null}

            {feedbackOpen ? (
              <div className="flex flex-col gap-2.5 rounded-xl bg-background/60 p-3 ring-1 ring-inset ring-border/70">
                <label
                  htmlFor={feedbackId}
                  className="text-[11px] font-semibold text-foreground-muted"
                >
                  {t('plan.feedbackLabel')}
                </label>
                <Textarea
                  id={feedbackId}
                  rows={3}
                  autoFocus
                  value={feedback}
                  placeholder={t('plan.feedbackPlaceholder')}
                  onChange={(event) => setFeedback(event.target.value)}
                  onKeyDown={handleFeedbackKeyDown}
                />
                <div className="flex items-center justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setFeedbackOpen(false)}>
                    {t('common:actions.cancel')}
                  </Button>
                  <Button size="sm" variant="secondary" disabled={busy} onClick={submitFeedback}>
                    {t('plan.sendFeedback')}
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}

function PlanMarkdown({ markdown }: { markdown: string }) {
  const { t } = useTranslation('agents');
  if (!markdown) {
    return (
      <p className="text-[12px] leading-relaxed text-foreground-muted">
        {t('plan.empty.noContent')}
      </p>
    );
  }
  return <Markdown content={markdown} className="text-[13px]" />;
}
