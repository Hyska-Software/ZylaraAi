import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  CalendarClock,
  Check,
  ChevronRight,
  Expand,
  Globe2,
  Laptop,
  Minimize2,
  Monitor,
  MonitorCog,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Square,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';

import type { AgentPanelContext } from './AgentPanel';
import { AgentConfirmDialog } from './AgentConfirmDialog';
import { inputFromAgent } from './agentUtils';
import { ComputerDockerHelp, isComputerDockerError } from './ComputerDockerHelp';
import { PrivateDesktopViewer } from './PrivateDesktopViewer';
import { ComputerActivity } from './ComputerActivity';
import { useComputerControlEvents } from './useComputerControlEvents';
import { AgentWorkspaceNotice } from './AgentWorkspaceNotice';
import {
  RightPanelHeading,
  RightPanelIconTile,
} from '@/components/layout/RightPanelPrimitives';
import { Badge, Button, IconButton, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAgentStore, useChatStore, useUiStore } from '@/lib/store';
import type { ComputerEnvironment, ComputerPreview } from '@/lib/types';
import { cn } from '@/lib/utils';

type Translate = TFunction<'agents'>;

const ENVIRONMENTS: Array<{
  id: ComputerEnvironment;
  titleKey: string;
  descriptionKey: string;
  icon: typeof Monitor;
  disabled?: boolean;
  badgeKey?: string;
}> = [
  {
    id: 'auto',
    titleKey: 'screen.environments.auto.title',
    descriptionKey: 'screen.environments.auto.description',
    icon: Sparkles,
  },
  {
    id: 'private_desktop',
    titleKey: 'screen.environments.privateDesktop.title',
    descriptionKey: 'screen.environments.privateDesktop.description',
    icon: Monitor,
  },
  {
    id: 'this_computer',
    titleKey: 'screen.environments.thisComputer.title',
    descriptionKey: 'screen.environments.thisComputer.description',
    icon: Laptop,
  },
  {
    id: 'browser',
    titleKey: 'screen.environments.browser.title',
    descriptionKey: 'screen.environments.browser.description',
    icon: Globe2,
  },
  {
    id: 'off',
    titleKey: 'screen.environments.off.title',
    descriptionKey: 'screen.environments.off.description',
    icon: Square,
  },
];

function environmentTitle(value: string, t: Translate): string {
  const entry = ENVIRONMENTS.find((candidate) => candidate.id === value);
  return entry ? t(entry.titleKey as never) : value;
}

function EnvironmentOption({
  entry,
  selected,
  disabled,
  onSelect,
  className,
  t,
}: {
  entry: (typeof ENVIRONMENTS)[number];
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  className?: string;
  t: Translate;
}) {
  const Icon = entry.icon;
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'group relative flex min-h-16 w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40',
        selected
          ? 'bg-accent-soft/55 ring-1 ring-inset ring-accent/20'
          : 'bg-surface/60 hover:bg-surface-hover/70 active:bg-surface-active/70',
        disabled && 'cursor-not-allowed opacity-60',
        className,
      )}
    >
      {selected ? (
        <span
          aria-hidden="true"
          className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-accent"
        />
      ) : null}
      <RightPanelIconTile
        icon={Icon}
        tone={selected ? 'accent' : 'neutral'}
        className="size-8 rounded-lg"
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[12.5px] font-medium leading-snug text-foreground">
          {t(entry.titleKey as never)}
          {entry.badgeKey ? (
            <Badge tone="neutral">{t(entry.badgeKey as never)}</Badge>
          ) : null}
        </span>
        <span className="mt-0.5 block text-[11px] leading-relaxed text-foreground-muted">
          {t(entry.descriptionKey as never)}
        </span>
      </span>
      <span
        aria-hidden="true"
        className={cn(
          'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full ring-1 ring-inset',
          selected
            ? 'bg-accent text-accent-foreground ring-accent/30'
            : 'text-transparent ring-border-strong',
        )}
      >
        <Check className="size-3" strokeWidth={2.5} />
      </span>
    </button>
  );
}

function ScreenState({
  icon,
  tone = 'neutral',
  title,
  description,
  descriptionClassName,
  action,
}: {
  icon: LucideIcon;
  tone?: 'neutral' | 'accent' | 'warning' | 'danger';
  title: string;
  description?: string;
  descriptionClassName?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex aspect-video w-full flex-col items-center justify-center gap-2.5 p-5 text-center">
      <RightPanelIconTile icon={icon} tone={tone} className="size-9 rounded-xl" />
      <p className="max-w-64 text-[12.5px] font-medium leading-relaxed text-foreground">
        {title}
      </p>
      {description ? (
        <p
          className={cn(
            'max-w-64 text-[11px] leading-relaxed text-foreground-muted',
            descriptionClassName,
          )}
        >
          {description}
        </p>
      ) : null}
      {action ? (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">{action}</div>
      ) : null}
    </div>
  );
}

export function AgentPanelScreen({ context }: { context: AgentPanelContext }) {
  const { t } = useTranslation('agents');
  const { agent, conversation } = context;
  const conversationId = conversation?.id ?? null;
  const updateAgent = useAgentStore((state) => state.update);
  const startNewConversation = useChatStore((state) => state.startNewConversation);
  const turnActive = useChatStore((state) => Boolean(conversationId && state.streamsByConversation[conversationId]));
  const openSettings = useUiStore((state) => state.openSettings);
  const setAgentPanelTab = useUiStore((state) => state.setAgentPanelTab);
  const [preview, setPreview] = useState<ComputerPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewEnabled, setPreviewEnabled] = useState(true);
  const [environmentBusy, setEnvironmentBusy] = useState(false);
  const [pendingEnvironment, setPendingEnvironment] = useState<ComputerEnvironment | null>(null);
  const [controlBusy, setControlBusy] = useState(false);
  const [routineCount, setRoutineCount] = useState(0);
  const [localExpanded, setLocalExpanded] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const loadingRef = useRef(false);
  const previewGeneration = useRef(0);
  const controlRevision = useRef(0);
  const environment = (agent.computerEnvironment ?? 'auto') as ComputerEnvironment;
  const computerCapable =
    agent.capabilities.computerUse || agent.capabilities.screenCapture;
  const previewAvailable =
    Boolean(conversationId) &&
    environment !== 'off' &&
    environment !== 'browser' &&
    computerCapable;
  const dockerSetupError = Boolean(previewError && isComputerDockerError(previewError));
  const localExpandedActive = Boolean(localExpanded && preview?.backend === 'local');
  const desktopInactive = !computerCapable || environment === 'off' || environment === 'browser';
  const hasWorkspace = Boolean(conversation ? conversation.workspaceId : agent.workspaceId);
  const freshFrame = Boolean(preview && clock - preview.capturedAt < 3000);
  const showControls =
    Boolean(conversationId) &&
    computerCapable &&
    environment !== 'off' &&
    environment !== 'browser';
  useComputerControlEvents(conversationId, (control) => {
    controlRevision.current += 1;
    setPreview((current) => current ? { ...current, paused: control.paused, takenOver: control.takenOver && control.target === 'desktop', controlTarget: control.target } : current);
  });

  const loadPreview = useCallback(async () => {
    if (!conversationId || !previewAvailable || loadingRef.current) return;
    const generation = previewGeneration.current;
    loadingRef.current = true;
    setPreviewLoading(true);
    try {
      const next = await api.computerPreview(conversationId);
      if (generation === previewGeneration.current) {
        setPreview({ ...next, takenOver: next.takenOver && next.controlTarget === 'desktop' });
        setPreviewError(null);
      }
    } catch (error) {
      if (generation === previewGeneration.current) {
        setPreview(null);
        setPreviewError(String(error));
      }
    } finally {
      loadingRef.current = false;
      setPreviewLoading(false);
    }
  }, [conversationId, previewAvailable]);

  useEffect(() => {
    previewGeneration.current += 1;
    setPreview(null);
    setPreviewError(null);
    setPreviewEnabled(true);
    return () => { previewGeneration.current += 1; };
  }, [conversationId, environment, agent.id]);

  useEffect(() => {
    if (!previewEnabled || !previewAvailable || previewError) return;
    if (preview) return;
    void loadPreview();
  }, [previewEnabled, previewAvailable, loadPreview, previewError, preview, previewLoading]);

  useEffect(() => {
    if (!conversationId || !previewEnabled || preview?.backend !== 'local') return;
    let disposed = false;
    const streamId = crypto.randomUUID();
    void api.computerStartLocalStream(conversationId, streamId, (frame) => {
      if (!disposed) setPreview((current) => current?.backend === 'local' ? { ...current, ...frame } : current);
    }).then(() => {
      if (disposed) void api.computerStopLocalStream(streamId).catch(() => undefined);
    }).catch((error) => { if (!disposed) setPreviewError(String(error)); });
    return () => {
      disposed = true;
      void api.computerStopLocalStream(streamId).catch(() => undefined);
    };
  }, [conversationId, previewEnabled, preview?.backend]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!conversationId || !previewAvailable) return;
    let disposed = false;
    const refresh = async () => {
      const revision = controlRevision.current;
      try {
        const control = await api.computerControlStatus(conversationId);
        if (!disposed && revision === controlRevision.current) setPreview((current) => current ? { ...current, paused: control.paused, takenOver: control.takenOver && control.target === 'desktop', controlTarget: control.target } : current);
      } catch {
        // The stream cannot grant input if authoritative state is unavailable.
      }
    };
    const interval = window.setInterval(() => void refresh(), 1000);
    return () => { disposed = true; window.clearInterval(interval); };
  }, [conversationId, previewAvailable]);

  useEffect(() => {
    let disposed = false;
    void api
      .listAgentRoutines(agent.id)
      .then((routines) => {
        if (!disposed) setRoutineCount(routines.length);
      })
      .catch(() => {
        if (!disposed) setRoutineCount(0);
      });
    return () => {
      disposed = true;
    };
  }, [agent.id, agent.updatedAt]);

  const selectEnvironment = (next: ComputerEnvironment) => {
    if (next === environment) return;
    const needsComputer = next === 'this_computer' || next === 'private_desktop';
    const needsBrowser = next === 'browser';
    if (
      (needsComputer && !computerCapable) ||
      (needsBrowser && !agent.capabilities.browserUse)
    ) {
      setPendingEnvironment(next);
      return;
    }
    void applyEnvironment(next);
  };

  const applyEnvironment = async (next: ComputerEnvironment) => {
    setEnvironmentBusy(true);
    try {
      const input = inputFromAgent(agent);
      input.computerEnvironment = next;
      const needsComputer = next === 'this_computer' || next === 'private_desktop';
      const needsBrowser = next === 'browser';
      if (needsComputer) {
        input.capabilities = {
          ...input.capabilities,
          computerUse: true,
          screenCapture: input.capabilities.screenCapture,
        };
      }
      if (needsBrowser) {
        input.capabilities = { ...input.capabilities, browserUse: true };
      }
      await updateAgent(agent.id, input);
      toast.success(t('screen.environmentSaved', { environment: environmentTitle(next, t) }), {
        description: t('screen.nextTurn'),
      });
    } catch (error) {
      toast.error(t('screen.environmentError'), { description: String(error) });
    } finally {
      setEnvironmentBusy(false);
    }
  };

  const takeControl = async () => {
    if (!conversationId) return;
    setControlBusy(true);
    try {
      const target = await api.computerTakeControl(conversationId);
      toast.info(t('screen.youControl'), {
        description: target.kind === 'local'
          ? t('screen.takeControlLocal')
          : t('screen.takeControlRemote'),
      });
      setPreview((current) =>
        current ? { ...current, paused: true, takenOver: true, controlTarget: 'desktop' } : current,
      );
    } catch (error) {
      toast.error(t('screen.takeControlError'), { description: String(error) });
    } finally {
      setControlBusy(false);
    }
  };

  const releaseControl = async () => {
    if (!conversationId) return;
    setControlBusy(true);
    try {
      await api.releaseComputerControl(conversationId, 'desktop');
      setPreview((current) =>
        current ? { ...current, paused: false, takenOver: false, controlTarget: '' } : current,
      );
      toast.success(t('screen.controlReleased'));
    } catch (error) {
      toast.error(t('screen.releaseError'), { description: String(error) });
    } finally {
      setControlBusy(false);
    }
  };

  const stopSession = async () => {
    if (!conversationId) return;
    setControlBusy(true);
    try {
      await api.stopComputerSession(conversationId);
      setPreviewEnabled(false);
      setPreview(null);
      toast.success(t('screen.sessionStopped'));
    } catch (error) {
      toast.error(t('screen.stopError'), { description: String(error) });
    } finally {
      setControlBusy(false);
    }
  };

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto @container">
        <div className="flex min-w-0 flex-col gap-3 p-2.5 @min-[28rem]:gap-4 @min-[28rem]:p-3">
          <section
            aria-label={t('screen.desktopAria')}
            className={cn(
              'ui-card overflow-hidden rounded-2xl bg-surface',
              localExpandedActive && 'fixed inset-2 z-[100] flex flex-col shadow-2xl',
            )}
          >
            <header className="flex min-w-0 shrink-0 items-center gap-2 px-3 py-2.5">
              <RightPanelHeading
                icon={Monitor}
                tone={
                  preview?.paused || preview?.takenOver
                    ? 'warning'
                    : desktopInactive
                      ? 'neutral'
                      : 'accent'
                }
                titleId="agent-screen-heading"
                title={t('screen.screenOf', { name: agent.name })}
                badge={
                  preview?.paused || preview?.takenOver ? (
                    <Badge tone="warning">
                      {preview.takenOver ? t('screen.youControl') : t('screen.paused')}
                    </Badge>
                  ) : null
                }
                meta={
                  <>
                    <span className="truncate">{environmentTitle(environment, t)}</span>
                    {preview?.backend ? <span className="shrink-0">· {preview.backend}</span> : null}
                    {preview?.activeWindow ? (
                      <span className="truncate">· {preview.activeWindow}</span>
                    ) : null}
                  </>
                }
                actions={
                  <>
                    {previewEnabled && preview?.backend === 'local' ? (
                      <IconButton
                        label={localExpanded ? t('screen.exitExpanded') : t('screen.expand')}
                        size="sm"
                        onClick={() => setLocalExpanded((value) => !value)}
                      >
                        {localExpanded ? (
                          <Minimize2 aria-hidden="true" className="size-4" />
                        ) : (
                          <Expand aria-hidden="true" className="size-4" />
                        )}
                      </IconButton>
                    ) : null}
                    <IconButton
                      label={t('screen.refreshPreview')}
                      size="sm"
                      loading={previewLoading}
                      disabled={!previewAvailable || previewLoading}
                      onClick={() => void loadPreview()}
                    >
                      <RefreshCw aria-hidden="true" className="size-4" />
                    </IconButton>
                  </>
                }
              />
            </header>

            <div
              className={cn(
                'px-2.5 pb-2.5',
                localExpandedActive && 'flex min-h-0 flex-1 flex-col',
              )}
            >
              <div
                className={cn(
                  'relative overflow-hidden rounded-xl bg-background ring-1 ring-inset ring-border/60',
                  localExpandedActive && 'flex min-h-0 flex-1 flex-col',
                )}
              >
                {!conversation ? (
                  <ScreenState
                    icon={Monitor}
                    title={t('screen.openConversationToSee', { name: agent.name })}
                    action={
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() =>
                          void startNewConversation('agent', { agentId: agent.id })
                        }
                      >
                        {t('home.newConversation')}
                      </Button>
                    }
                  />
                ) : !computerCapable ? (
                  <ScreenState
                    icon={ShieldAlert}
                    tone="warning"
                    title={t('screen.computerDisabled')}
                    description={t('screen.computerDisabledHint')}
                  />
                ) : environment === 'off' || environment === 'browser' ? (
                  <ScreenState
                    icon={Monitor}
                    title={t('screen.noDesktopInMode', {
                      mode: environmentTitle(environment, t),
                    })}
                  />
                ) : previewEnabled && preview?.backend === 'docker' && conversationId ? (
                  <PrivateDesktopViewer
                    conversationId={conversationId}
                    agentName={agent.name}
                    interactive={preview.takenOver}
                    busy={controlBusy}
                    onTakeControl={() => void takeControl()}
                    onReleaseControl={() => void releaseControl()}
                  />
                ) : previewEnabled && preview ? (
                  <>
                    <img
                      src={preview.dataUrl}
                      alt={t('screen.thisComputerAlt', { name: agent.name })}
                      className={cn(
                        'w-full object-contain',
                        localExpandedActive ? 'min-h-0 flex-1' : 'aspect-video',
                      )}
                    />
                    <Badge
                      tone={freshFrame ? 'success' : 'warning'}
                      className="pointer-events-none absolute left-2 top-2 shadow-sm"
                    >
                      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                      {freshFrame ? t('screen.live') : t('screen.staleFrame')}
                    </Badge>
                  </>
                ) : previewEnabled && previewLoading ? (
                  <div
                    role="status"
                    aria-label={t('screen.desktopAria')}
                    className="flex aspect-video items-center justify-center"
                  >
                    <Spinner size="md" className="text-accent" />
                  </div>
                ) : previewError && dockerSetupError ? (
                  <ComputerDockerHelp
                    error={previewError}
                    onRetry={() => {
                      setPreviewEnabled(true);
                      void loadPreview();
                    }}
                    onOpenSettings={() => openSettings('agents')}
                  />
                ) : (
                  <ScreenState
                    icon={Monitor}
                    tone={previewError ? 'danger' : 'neutral'}
                    title={previewError ? t('screen.captureError') : t('screen.previewPaused')}
                    description={previewError ?? undefined}
                    descriptionClassName="max-w-full break-words text-[10px] text-danger"
                    action={
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          leftIcon={<RefreshCw aria-hidden="true" className="size-3.5" />}
                          onClick={() => {
                            setPreviewEnabled(true);
                            void loadPreview();
                          }}
                        >
                          {t('common:actions.retry')}
                        </Button>
                        {previewEnabled ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setPreviewEnabled(false)}
                          >
                            {t('screen.pause')}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setPreviewEnabled(true)}
                          >
                            {t('screen.resume')}
                          </Button>
                        )}
                      </>
                    }
                  />
                )}
              </div>
              {previewEnabled && preview?.backend === 'local' ? (
                <p className="mt-2 px-1 text-[11px] leading-relaxed text-foreground-muted">
                  {t('screen.localControlHint')}
                </p>
              ) : null}
            </div>

            {showControls ? (
              <div className="flex shrink-0 flex-col gap-2 border-t border-border/60 px-3 py-2.5">
                {preview?.paused && preview.controlTarget === 'browser' ? (
                  <p role="status" className="text-[11px] leading-relaxed text-warning">
                    {t('screen.releaseBrowserFirst')}
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant={preview?.takenOver ? 'secondary' : 'primary'}
                    disabled={
                      controlBusy ||
                      dockerSetupError ||
                      !previewEnabled ||
                      (preview?.paused && preview.controlTarget === 'browser')
                    }
                    title={dockerSetupError ? t('screen.dockerImageTitle') : undefined}
                    onClick={() =>
                      preview?.takenOver ? void releaseControl() : void takeControl()
                    }
                    className="min-w-0 flex-1"
                    loading={controlBusy}
                    leftIcon={
                      preview?.takenOver ? (
                        <Play aria-hidden="true" className="size-3.5" />
                      ) : (
                        <Pause aria-hidden="true" className="size-3.5" />
                      )
                    }
                  >
                    {preview?.takenOver ? t('screen.giveBack') : t('screen.takeControl')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={controlBusy || !previewEnabled}
                    onClick={() => void stopSession()}
                    leftIcon={<Square aria-hidden="true" className="size-3.5" />}
                  >
                    {t('screen.endSession')}
                  </Button>
                </div>
              </div>
            ) : null}
          </section>

          <section
            aria-labelledby="agent-work-environment"
            className="ui-card overflow-hidden rounded-2xl bg-surface"
          >
            <header className="flex flex-wrap items-start gap-3 px-3 pb-3 pt-3.5">
              <RightPanelIconTile icon={MonitorCog} tone="accent" />
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2">
                  <h3
                    id="agent-work-environment"
                    className="min-w-0 flex-1 truncate text-[13px] font-semibold tracking-tight text-foreground"
                  >
                    {t('screen.worksIn')}
                  </h3>
                  <Badge
                    tone={
                      environment === 'off' || environment === 'browser' ? 'neutral' : 'accent'
                    }
                  >
                    {environmentTitle(environment, t)}
                  </Badge>
                </div>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-foreground-muted">
                  {t('screen.worksInHint')}
                </p>
              </div>
            </header>

            <div className="flex flex-col gap-2.5 border-t border-border/60 p-2.5 @min-[28rem]:p-3">
              {turnActive || !hasWorkspace ? (
                <div className="flex flex-col gap-1.5">
                  {turnActive ? (
                    <p
                      role="status"
                      className="rounded-xl bg-surface/60 px-3 py-2 text-[11.5px] leading-relaxed text-foreground-muted"
                    >
                      {t('screen.waitTurn')}
                    </p>
                  ) : null}
                  {!hasWorkspace ? (
                    <div className="rounded-xl bg-surface/60 px-3 py-2 text-[11.5px] leading-relaxed text-foreground-muted">
                      <AgentWorkspaceNotice agent={agent} conversation={conversation} />
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div
                role="group"
                aria-labelledby="agent-work-environment"
                className="grid gap-1.5 @min-[30rem]:grid-cols-2"
              >
                {ENVIRONMENTS.map((entry) => (
                  <EnvironmentOption
                    key={entry.id}
                    entry={entry}
                    t={t}
                    selected={entry.id === environment}
                    disabled={Boolean(entry.disabled) || environmentBusy || turnActive}
                    className={entry.id === 'off' ? '@min-[30rem]:col-span-2' : undefined}
                    onSelect={() => void selectEnvironment(entry.id)}
                  />
                ))}
              </div>
            </div>
          </section>

          {conversationId ? <ComputerActivity conversationId={conversationId} /> : null}

          <button
            type="button"
            onClick={() => setAgentPanelTab('routines')}
            className="ui-card group flex w-full items-center gap-3 rounded-2xl bg-surface px-3 py-2.5 text-left transition-colors hover:bg-surface-hover/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <RightPanelIconTile icon={CalendarClock} tone="accent" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold tracking-tight text-foreground">
                {t('panel.tabs.routines')}
              </span>
              <span className="mt-0.5 block truncate text-[11px] text-foreground-muted">
                {routineCount === 0
                  ? t('screen.noSchedules')
                  : t('screen.schedules', { count: routineCount })}
              </span>
            </span>
            <ChevronRight
              aria-hidden="true"
              className="size-4 shrink-0 text-foreground-subtle transition-transform group-hover:translate-x-0.5"
            />
          </button>
        </div>
      </div>
      <AgentConfirmDialog
        open={pendingEnvironment !== null}
        title={t('screen.confirmEnvironmentTitle')}
        description={
          pendingEnvironment === 'browser'
            ? t('screen.confirmBrowser', { name: agent.name })
            : t('screen.confirmComputer', { name: agent.name })
        }
        confirmLabel={t('common:actions.confirm')}
        cancelLabel={t('common:actions.cancel')}
        onConfirm={() => {
          const next = pendingEnvironment;
          setPendingEnvironment(null);
          if (next) void applyEnvironment(next);
        }}
        onOpenChange={(open) => !open && setPendingEnvironment(null)}
      />
    </>
  );
}
