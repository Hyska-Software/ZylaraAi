import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Expand,
  Globe2,
  Monitor,
  MousePointerClick,
  Pause,
  Play,
  Square,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import { useActiveComputerSessions } from '@/components/computer/useActiveComputerSessions';
import { ComputerLiveSurface } from '@/components/computer/ComputerLiveSurface';
import { useComputerControl } from '@/components/computer/useComputerControl';
import { useComputerLiveActivity } from '@/components/computer/useComputerLiveActivity';
import { Badge, Button, IconButton, Spinner, type BadgeTone } from '@/components/ui';
import { api } from '@/lib/api';
import {
  selectAgent,
  useAgentStore,
  useChatStore,
  useUiStore,
  type AgentPanelTab,
} from '@/lib/store';
import { cn } from '@/lib/utils';

type BusyAction = 'pause' | 'resume' | 'take' | 'release' | 'stop' | null;

function openAgentPanel(tab: AgentPanelTab) {
  useUiStore.setState((state) => ({
    agentPanelOpen: true,
    agentRightPanel: 'agent',
    agentPanelTab: tab,
    artifactPanelOpen: false,
    sourcesPanelOpen: false,
    pluginDockTab: { ...state.pluginDockTab, agent: null },
    pluginPages: { ...state.pluginPages, agent: null },
    pluginDockClosed: { ...state.pluginDockClosed, agent: true },
  }));
}

interface Props {
  /** Only the Agents layout shows the floating live viewer. */
  enabled: boolean;
  /** The right panel is already showing the live Tela/Navegador surface. */
  covered: boolean;
}

/**
 * Floating picture-in-picture live viewer for the active agent thread. It is
 * strictly view-only: docker RFB uses the non-interactive bridge and "Take
 * control" always opens the proper panel tab, preserving input ownership gates.
 */
export function ComputerLiveOverlay({ enabled, covered }: Props) {
  const { t } = useTranslation('agents');
  const activeAgentId = useUiStore((state) => state.activeAgentId);
  const activeChannelId = useUiStore((state) => state.activeChannelId);
  const computerLiveOpen = useUiStore((state) => state.computerLiveOpen);
  const setComputerLiveOpen = useUiStore((state) => state.setComputerLiveOpen);
  const agent = useAgentStore((state) => selectAgent(state, activeAgentId));
  const activeConversationId = useChatStore((state) => state.activeId);
  const conversations = useChatStore((state) => state.conversations);
  const { sessions, refresh: refreshSessions } = useActiveComputerSessions();
  const [busy, setBusy] = useState<BusyAction>(null);

  const activeConversation = activeConversationId
    ? conversations.find((entry) => entry.id === activeConversationId) ?? null
    : null;
  const conversation =
    activeConversation
    && activeConversation.mode === 'agent'
    && activeConversation.agentId === agent?.id
    && !activeConversation.channelId
      ? activeConversation
      : null;
  const session = conversation
    ? sessions.find((entry) => entry.conversationId === conversation.id) ?? null
    : null;

  const liveActive = Boolean(
    enabled
    && computerLiveOpen
    && !covered
    && !activeChannelId
    && agent
    && conversation
    && session,
  );
  const conversationId = liveActive && conversation ? conversation.id : null;
  const control = useComputerControl(conversationId, Boolean(conversationId));
  const activity = useComputerLiveActivity(conversationId, Boolean(conversationId));

  if (!liveActive || !agent || !conversation || !session) return null;

  const environment = agent.computerEnvironment ?? 'auto';
  const target: 'desktop' | 'browser' =
    environment === 'browser' || activity?.target === 'browser' ? 'browser' : 'desktop';
  const status = control.status;
  const paused = Boolean(status?.paused);
  const takenOver = Boolean(status?.takenOver);
  const awaiting = !paused && !takenOver && activity?.phase === 'awaiting_approval';
  const observing = !paused && !takenOver && activity?.phase === 'observing';
  const acting = !paused && !takenOver && activity?.phase === 'acting';
  const mode = status?.mode ?? 'ask';
  const TargetIcon = target === 'browser' ? Globe2 : Monitor;

  const statusKey = takenOver
    ? 'screen.youControl'
    : paused
      ? 'screen.paused'
      : awaiting
        ? 'computerLive.status.awaitingApproval'
        : observing
          ? 'computerLive.status.observing'
          : acting
            ? 'computerLive.status.acting'
            : 'computerLive.status.live';
  const statusTone: BadgeTone = takenOver || paused || awaiting ? 'warning' : 'accent';

  const openPanel = () => {
    openAgentPanel(target === 'browser' ? 'browser' : 'screen');
  };

  const takeControl = async () => {
    if (!conversationId) return;
    setBusy('take');
    try {
      if (target === 'browser') {
        await api.browserTakeControl(conversationId);
      } else {
        await api.computerTakeControl(conversationId);
      }
      await control.refresh();
      openPanel();
      toast.info(t('screen.youControl'));
    } catch (error) {
      toast.error(t('screen.takeControlError'), { description: String(error) });
    } finally {
      setBusy(null);
    }
  };

  const releaseControl = async () => {
    if (!conversationId) return;
    setBusy('release');
    try {
      const expectedTarget = status?.target === 'browser' ? 'browser' : 'desktop';
      await control.releaseControl(expectedTarget, status?.generation ?? null);
      toast.success(t('screen.controlReleased'));
    } catch (error) {
      toast.error(t('screen.releaseError'), { description: String(error) });
    } finally {
      setBusy(null);
    }
  };

  const togglePause = async () => {
    setBusy(paused ? 'resume' : 'pause');
    try {
      await control.setPaused(!paused);
    } catch (error) {
      toast.error(t('computerLive.actionError'), { description: String(error) });
    } finally {
      setBusy(null);
    }
  };

  const stopSession = async () => {
    if (!conversationId) return;
    setBusy('stop');
    try {
      await api.stopComputerSession(conversationId);
      await refreshSessions();
      toast.success(t('screen.sessionStopped'));
    } catch (error) {
      toast.error(t('screen.stopError'), { description: String(error) });
    } finally {
      setBusy(null);
    }
  };

  const primaryBusy = busy === 'take' || busy === 'release' || busy === 'resume';
  const anyBusy = busy !== null;

  return (
    <section
      role="region"
      aria-label={t('computerLive.aria', { name: agent.name })}
      data-testid="computer-live-overlay"
      className={cn(
        'fixed bottom-4 right-4 z-40 flex w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden',
        'ui-card rounded-2xl bg-surface shadow-xl ring-1 ring-border/60',
      )}
    >
      <header className="flex min-w-0 shrink-0 items-center gap-2 px-3 py-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <TargetIcon aria-hidden="true" className="size-4" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <h2 className="truncate text-[12.5px] font-semibold tracking-tight text-foreground">
              {t('computerLive.title')}
            </h2>
            <Badge tone={statusTone}>{t(statusKey as never)}</Badge>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-foreground-muted">
            {agent.name} · {t(`screen.computerMode.modes.${mode}.title` as never)}
          </p>
        </div>
        <IconButton
          label={t('computerLive.openInPanel')}
          title={t('computerLive.openInPanel')}
          size="sm"
          disabled={anyBusy}
          onClick={openPanel}
        >
          <Expand aria-hidden="true" className="size-3.5" />
        </IconButton>
        <IconButton
          label={t('computerLive.hide')}
          title={t('computerLive.hide')}
          size="sm"
          onClick={() => setComputerLiveOpen(false)}
        >
          <X aria-hidden="true" className="size-3.5" />
        </IconButton>
      </header>

      <div className="relative min-h-0 overflow-hidden border-y border-border/60 bg-background">
        <ComputerLiveSurface
          conversationId={conversation.id}
          agentName={agent.name}
          target={target}
          onOpenPanel={openPanel}
        />
      </div>

      <footer className="flex shrink-0 items-center gap-1.5 px-2.5 py-2">
        {takenOver ? (
          <Button
            size="sm"
            variant="primary"
            className="min-w-0 flex-1"
            loading={busy === 'release'}
            disabled={anyBusy && busy !== 'release'}
            leftIcon={<Play aria-hidden="true" className="size-3.5" />}
            onClick={() => void releaseControl()}
          >
            {t('desktopViewer.giveBack')}
          </Button>
        ) : paused ? (
          <>
            <Button
              size="sm"
              variant="primary"
              className="min-w-0 flex-1"
              loading={busy === 'resume'}
              disabled={anyBusy && busy !== 'resume'}
              leftIcon={<Play aria-hidden="true" className="size-3.5" />}
              onClick={() => void togglePause()}
            >
              {t('screen.resumeAgent')}
            </Button>
            <IconButton
              label={t('screen.takeControl')}
              title={t('screen.takeControl')}
              size="sm"
              disabled={anyBusy}
              onClick={() => void takeControl()}
            >
              <MousePointerClick aria-hidden="true" className="size-3.5" />
            </IconButton>
          </>
        ) : (
          <>
            <Button
              size="sm"
              variant="primary"
              className="min-w-0 flex-1"
              loading={busy === 'take'}
              disabled={anyBusy && busy !== 'take'}
              leftIcon={<Pause aria-hidden="true" className="size-3.5" />}
              onClick={() => void takeControl()}
            >
              {t('screen.takeControl')}
            </Button>
            <IconButton
              label={t('screen.pauseAgent')}
              title={t('screen.pauseAgent')}
              size="sm"
              disabled={anyBusy}
              loading={busy === 'pause'}
              onClick={() => void togglePause()}
            >
              <Pause aria-hidden="true" className="size-3.5" />
            </IconButton>
          </>
        )}
        <IconButton
          label={t('screen.endSession')}
          title={t('screen.endSession')}
          size="sm"
          variant="danger"
          disabled={anyBusy}
          loading={busy === 'stop'}
          onClick={() => void stopSession()}
        >
          <Square aria-hidden="true" className="size-3.5" />
        </IconButton>
        {control.busy || primaryBusy ? (
          <Spinner size="sm" className="ml-0.5 shrink-0 text-accent" />
        ) : null}
      </footer>
    </section>
  );
}
