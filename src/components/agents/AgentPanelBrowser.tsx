import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  ArrowRight,
  Expand,
  ExternalLink,
  Globe2,
  Lock,
  Minimize2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Square,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

import type { AgentPanelContext } from './AgentPanel';
import { inputFromAgent } from './agentUtils';
import { ComputerActivity } from './ComputerActivity';
import { ComputerActionOverlay } from '@/components/computer/ComputerActionOverlay';
import { useComputerLiveActivity } from '@/components/computer/useComputerLiveActivity';
import { useComputerControlEvents } from './useComputerControlEvents';
import { AgentWorkspaceNotice } from './AgentWorkspaceNotice';
import {
  RightPanelEmptyState,
  RightPanelHeading,
  RightPanelIconTile,
} from '@/components/layout/RightPanelPrimitives';
import { Badge, Button, IconButton, Input, Spinner, Switch } from '@/components/ui';
import { api } from '@/lib/api';
import { useAgentStore } from '@/lib/store';
import type { BrowserFrame, BrowserStatus } from '@/lib/types';
import { cn } from '@/lib/utils';

/**
 * Local CDP browser surface: tabs, address bar, live page frame and human
 * take-over. The backend owns the isolated Chromium process; this panel only
 * mirrors it and never shares the app origin.
 */
export function AgentPanelBrowser({ context }: { context: AgentPanelContext }) {
  const { t } = useTranslation('agents');
  const { agent, conversation } = context;
  const updateAgent = useAgentStore((state) => state.update);
  const [status, setStatus] = useState<BrowserStatus | null>(null);
  const [frame, setFrame] = useState<BrowserFrame | null>(null);
  const [frameError, setFrameError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tabBusy, setTabBusy] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const [paused, setPaused] = useState(false);
  const [otherControl, setOtherControl] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const frameBusy = useRef(false);
  const inputQueue = useRef<Promise<void>>(Promise.resolve());
  const movePending = useRef(false);
  const controlRevision = useRef(0);
  const controlGeneration = useRef<{ conversationId: string; value: string } | null>(null);
  const keyboardTarget = useRef<HTMLTextAreaElement>(null);
  const controlButton = useRef<HTMLButtonElement>(null);
  const expandedControlButton = useRef<HTMLButtonElement>(null);
  const pressedKeys = useRef(new Map<string, Record<string, string | number | boolean>>());
  const pressedMouse = useRef<{ x: number; y: number; button: string } | null>(null);
  const conversationId = conversation?.id ?? null;
  const currentConversation = useRef(conversationId);
  currentConversation.current = conversationId;
  const currentTab = useRef<string | null>(null);
  currentTab.current = status?.activeTab ?? null;
  const activeTab = status?.tabs.find((tab) => tab.id === status.activeTab) ?? null;
  const enabled = agent.capabilities.browserUse;
  const hasWorkspace = Boolean(conversation ? conversation.workspaceId : agent.workspaceId);
  const liveActivity = useComputerLiveActivity(conversationId, enabled);
  useComputerControlEvents(conversationId, (control) => {
    controlRevision.current += 1;
    controlGeneration.current = control.paused && control.takenOver && control.target === 'browser' && control.generation
      ? { conversationId: control.conversationId, value: control.generation }
      : null;
    setPaused(control.paused && control.takenOver && control.target === 'browser');
    setOtherControl(control.paused && control.takenOver && control.target === 'desktop');
  });

  const loadStatus = useCallback(async () => {
    if (!conversationId || !enabled) {
      setStatus(null);
      return;
    }
    try {
      const next = await api.browserSessionStatus(conversationId);
      if (currentConversation.current === conversationId) setStatus(next);
    } catch (error) {
      if (currentConversation.current === conversationId) {
        setStatus(null);
        setFrameError(String(error));
      }
    }
  }, [conversationId, enabled]);

  const loadFrame = useCallback(async () => {
    if (!conversationId || !status?.running || frameBusy.current) return;
    frameBusy.current = true;
    const tab = status.activeTab;
    try {
      const next = await api.browserFrame(conversationId, tab);
      if (currentConversation.current === conversationId && currentTab.current === tab) {
        setFrame((current) => !current || next.capturedAt >= current.capturedAt ? next : current);
        setFrameError(null);
      }
    } catch (error) {
      if (currentConversation.current === conversationId && currentTab.current === tab) {
        setFrame(null);
        setFrameError(String(error));
      }
    } finally {
      frameBusy.current = false;
    }
  }, [conversationId, status?.running, status?.activeTab]);

  useEffect(() => {
    setFrame(null);
    setFrameError(null);
    setStatus(null);
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (!conversationId || !enabled) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadStatus();
    }, 2000);
    return () => window.clearInterval(interval);
  }, [conversationId, enabled, loadStatus]);

  useEffect(() => {
    if (!status?.running) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [status?.running]);

  useEffect(() => {
    if (!urlDraft || document.activeElement?.id !== 'agent-browser-address') {
      setUrlDraft(activeTab?.url ?? '');
    }
  }, [activeTab?.url]);

  useEffect(() => {
    if (!conversationId || !status?.running) return;
    let disposed = false;
    const streamId = crypto.randomUUID();
    void loadFrame();
    void api.browserStartStream(conversationId, status.activeTab, streamId, (next) => {
      if (!disposed) {
        setFrame((current) => !current || next.capturedAt >= current.capturedAt ? next : current);
        setFrameError(null);
      }
    }).then(() => {
      if (disposed) void api.browserStopStream(streamId).catch(() => undefined);
    }).catch((error) => { if (!disposed) setFrameError(String(error)); });
    // A low-frequency fallback also recovers when an inactive browser produces no frames.
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadFrame();
    }, 5000);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      void api.browserStopStream(streamId).catch(() => undefined);
    };
  }, [conversationId, status?.running, status?.activeTab, loadFrame]);

  useEffect(() => {
    setPaused(false);
    setOtherControl(false);
    controlGeneration.current = null;
    if (!conversationId || !enabled) return;
    let disposed = false;
    const refresh = async () => {
      const revision = controlRevision.current;
      try {
        const control = await api.computerControlStatus(conversationId);
        if (!disposed && revision === controlRevision.current) {
          controlGeneration.current = control.paused && control.takenOver && control.target === 'browser' && control.generation
            ? { conversationId, value: control.generation }
            : null;
          setPaused(control.paused && control.takenOver && control.target === 'browser');
          setOtherControl(control.paused && control.takenOver && control.target === 'desktop');
        }
      } catch {
        if (!disposed) setPaused(false);
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 1000);
    return () => { disposed = true; window.clearInterval(interval); };
  }, [conversationId, enabled]);

  const toggleBrowser = async (next: boolean) => {
    setBusy(true);
    try {
      const input = inputFromAgent(agent);
      input.capabilities = { ...input.capabilities, browserUse: next };
      if (next && input.computerEnvironment === 'off') {
        input.computerEnvironment = 'auto';
      }
      await updateAgent(agent.id, input);
      if (!next && conversationId) {
        await api.browserSessionClose(conversationId).catch(() => undefined);
      }
      setStatus(null);
      toast.success(next ? t('browser.enabled') : t('browser.disabled'));
    } catch (error) {
      toast.error(t('browser.toggleError'), { description: String(error) });
    } finally {
      setBusy(false);
    }
  };

  const openSession = async () => {
    if (!conversationId) return;
    setBusy(true);
    try {
      const next = await api.browserSessionOpen(
        conversationId,
        !paused && urlDraft.trim() && urlDraft.trim() !== 'about:blank' ? urlDraft.trim() : null,
      );
      setStatus(next);
      toast.success(t('browser.opened'), {
        description: t('browser.openedHint'),
      });
    } catch (error) {
      toast.error(t('browser.openError'), { description: String(error) });
    } finally {
      setBusy(false);
    }
  };

  const closeSession = async () => {
    if (!conversationId) return;
    setBusy(true);
    try {
      await api.browserSessionClose(conversationId);
      setStatus(null);
      setFrame(null);
      toast.success(t('browser.closed'));
    } catch (error) {
      toast.error(t('browser.closeError'), { description: String(error) });
    } finally {
      setBusy(false);
    }
  };

  const navigate = async () => {
    const generation = controlGeneration.current;
    if (!conversationId || !urlDraft.trim() || generation?.conversationId !== conversationId) return;
    setTabBusy(true);
    try {
      await api.browserNavigate(conversationId, urlDraft.trim(), generation.value, status?.activeTab);
      await loadStatus();
      window.setTimeout(() => void loadFrame(), 250);
    } catch (error) {
      toast.error(t('browser.invalidUrl'), { description: String(error) });
    } finally {
      setTabBusy(false);
    }
  };

  const history = async (action: 'back' | 'forward' | 'reload') => {
    const generation = controlGeneration.current;
    if (!conversationId || generation?.conversationId !== conversationId) return;
    setTabBusy(true);
    try {
      await api.browserHistory(conversationId, action, generation.value, status?.activeTab);
      await loadStatus();
      window.setTimeout(() => void loadFrame(), 250);
    } catch (error) {
      toast.error(t('browser.navigateError'), { description: String(error) });
    } finally {
      setTabBusy(false);
    }
  };

  const newTab = async () => {
    const generation = controlGeneration.current;
    if (!conversationId || generation?.conversationId !== conversationId) return;
    setTabBusy(true);
    try {
      await api.browserNewTab(conversationId, generation.value, 'about:blank');
      await loadStatus();
    } catch (error) {
      toast.error(t('browser.newTabError'), { description: String(error) });
    } finally {
      setTabBusy(false);
    }
  };

  const closeTab = async (tabId: string) => {
    const generation = controlGeneration.current;
    if (!conversationId || generation?.conversationId !== conversationId) return;
    setTabBusy(true);
    try {
      await api.browserCloseTab(conversationId, tabId, generation.value);
      await loadStatus();
    } catch (error) {
      toast.error(t('browser.closeTabError'), { description: String(error) });
    } finally {
      setTabBusy(false);
    }
  };

  const activateTab = async (tabId: string) => {
    const generation = controlGeneration.current;
    if (!conversationId || generation?.conversationId !== conversationId) return;
    try {
      await api.browserActivateTab(conversationId, tabId, generation.value);
      await loadStatus();
    } catch (error) {
      toast.error(t('browser.activateTabError'), { description: String(error) });
    }
  };

  const takeControl = async () => {
    if (!conversationId) return;
    setBusy(true);
    try {
      const result = await api.browserTakeControl(conversationId);
      if (!result.generation) throw new Error(t('browser.controlGenerationUnavailable'));
      if (currentConversation.current !== conversationId) return;
      controlGeneration.current = { conversationId, value: result.generation };
      setPaused(true);
      toast.info(t('screen.youControl'), {
        description: t('browser.agentPausedHint'),
      });
    } catch (error) {
      toast.error(t('screen.takeControlError'), { description: String(error) });
    } finally {
      setBusy(false);
    }
  };

  const releaseControl = async () => {
    if (!conversationId) return;
    setBusy(true);
    try {
      const generation = controlGeneration.current;
      if (!generation || generation.conversationId !== conversationId) {
        throw new Error(t('browser.controlGenerationUnavailable'));
      }
      releasePressedInputs();
      await inputQueue.current;
      await api.releaseComputerControl(conversationId, 'browser', generation.value);
      if (controlGeneration.current?.value === generation.value) controlGeneration.current = null;
      setPaused(false);
      toast.success(t('screen.controlReleased'));
    } catch (error) {
      toast.error(t('screen.releaseError'), { description: String(error) });
    } finally {
      setBusy(false);
    }
  };

  const coordinates = (element: HTMLImageElement, clientX: number, clientY: number, clamp = false) => {
    if (!frame) return null;
    const rect = element.getBoundingClientRect();
    const scale = Math.min(rect.width / frame.width, rect.height / frame.height);
    if (!Number.isFinite(scale) || scale <= 0) return null;
    const displayWidth = frame.width * scale;
    const displayHeight = frame.height * scale;
    const offsetX = (rect.width - displayWidth) / 2;
    const offsetY = (rect.height - displayHeight) / 2;
    const x = (clientX - rect.left - offsetX) / scale;
    const y = (clientY - rect.top - offsetY) / scale;
    if (!clamp && (x < 0 || y < 0 || x >= frame.width || y >= frame.height)) return null;
    return { x: Math.min(frame.width - 1, Math.max(0, x)), y: Math.min(frame.height - 1, Math.max(0, y)) };
  };

  const enqueueInput = (kind: 'mouse' | 'key', params: Record<string, string | number | boolean>) => {
    if (!conversationId || !paused) return;
    const generation = controlGeneration.current;
    if (!generation || generation.conversationId !== conversationId) return;
    const move = params.type === 'mouseMoved';
    if (move && movePending.current) return;
    if (move) movePending.current = true;
    const tabId = status?.activeTab ?? null;
    inputQueue.current = inputQueue.current.then(async () => {
      try { await api.browserHumanInput(conversationId, tabId, kind, params, generation.value); }
      catch (error) { if (!move) toast.error(t('browser.inputError'), { description: String(error) }); }
      finally { if (move) movePending.current = false; }
    });
  };

  const enqueueText = (text: string) => {
    if (!conversationId || !paused || !text) return;
    const generation = controlGeneration.current;
    if (!generation || generation.conversationId !== conversationId) return;
    const tabId = status?.activeTab ?? null;
    inputQueue.current = inputQueue.current.then(async () => {
      try { await api.browserInsertText(conversationId, text, generation.value, tabId); }
      catch (error) { toast.error(t('browser.textError'), { description: String(error) }); }
    });
  };

  const releasePressedInputs = () => {
    for (const params of pressedKeys.current.values()) enqueueInput('key', { ...params, type: 'keyUp', autoRepeat: false });
    pressedKeys.current.clear();
    const mouse = pressedMouse.current;
    if (mouse) enqueueInput('mouse', { type: 'mouseReleased', ...mouse, buttons: 0, clickCount: 1 });
    pressedMouse.current = null;
  };

  const pointerPreview = (event: ReactPointerEvent<HTMLImageElement>, type: 'mouseMoved' | 'mousePressed' | 'mouseReleased') => {
    if (!paused) return;
    const point = coordinates(event.currentTarget, event.clientX, event.clientY, type === 'mouseReleased' || event.buttons !== 0);
    if (!point) return;
    event.preventDefault();
    if (type === 'mousePressed') {
      keyboardTarget.current?.focus();
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    const button = type === 'mouseMoved' && event.buttons === 0 ? 'none' : event.button === 2 ? 'right' : event.button === 1 ? 'middle' : 'left';
    if (type === 'mousePressed') pressedMouse.current = { ...point, button };
    if (type === 'mouseMoved' && pressedMouse.current) pressedMouse.current = { ...pressedMouse.current, ...point };
    if (type === 'mouseReleased') pressedMouse.current = null;
    enqueueInput('mouse', { type, ...point, button, buttons: event.buttons, clickCount: type === 'mouseMoved' ? 0 : event.detail || 1 });
  };

  const wheelPreview = (event: ReactWheelEvent<HTMLImageElement>) => {
    if (!paused) return;
    const point = coordinates(event.currentTarget, event.clientX, event.clientY);
    if (!point) return;
    event.preventDefault();
    enqueueInput('mouse', { type: 'mouseWheel', ...point, deltaX: event.deltaX, deltaY: event.deltaY });
  };

  const keyPreview = (event: ReactKeyboardEvent<HTMLTextAreaElement>, type: 'keyDown' | 'keyUp') => {
    if (!paused || event.nativeEvent.isComposing) return;
    if (type === 'keyDown' && event.ctrlKey && event.altKey && event.shiftKey && event.code === 'KeyQ') {
      event.preventDefault();
      releasePressedInputs();
      (expanded ? expandedControlButton.current : controlButton.current)?.focus();
      return;
    }
    event.preventDefault();
    const modifiers = (event.altKey ? 1 : 0) | (event.ctrlKey ? 2 : 0) | (event.metaKey ? 4 : 0) | (event.shiftKey ? 8 : 0);
    const params: Record<string, string | number | boolean> = {
      type, key: event.key, code: event.code, windowsVirtualKeyCode: event.keyCode, modifiers,
      autoRepeat: event.repeat,
    };
    if (type === 'keyDown' && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) params.text = event.key;
    if (type === 'keyDown') pressedKeys.current.set(event.code || event.key, params);
    else pressedKeys.current.delete(event.code || event.key);
    enqueueInput('key', params);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto @container">
      <div className="flex min-w-0 flex-col gap-3 p-2.5 @min-[28rem]:gap-4 @min-[28rem]:p-3">
        <section
          aria-labelledby="agent-browser-heading"
          className="ui-card overflow-hidden rounded-2xl bg-surface"
        >
          <div className="flex min-w-0 items-center gap-2 px-3 py-2.5">
            <RightPanelHeading
              icon={Globe2}
              tone={enabled ? 'accent' : 'neutral'}
              titleId="agent-browser-heading"
              title={t('panel.tabs.browser')}
              meta={
                <span className="truncate">
                  {status?.running
                    ? t('browser.tabsSummary', {
                        count: status.tabs.length,
                        executable: status.executable ?? 'Chromium/Edge',
                      })
                    : t('browser.enableHint', { name: agent.name })}
                </span>
              }
              actions={
                <Switch
                  checked={enabled}
                  onCheckedChange={(checked) => void toggleBrowser(checked)}
                  disabled={busy}
                  aria-label={t('browser.toggleAria', { name: agent.name })}
                />
              }
            />
          </div>

          {!hasWorkspace || enabled ? (
            <div className="flex flex-col gap-2 p-2.5 @min-[28rem]:p-3">
              {!hasWorkspace ? (
                <div className="rounded-xl bg-surface/60 px-3 py-2 text-[11.5px] leading-relaxed text-foreground-muted">
                  <AgentWorkspaceNotice agent={agent} conversation={conversation} />
                </div>
              ) : null}

              {enabled ? (
                <>
                  <div className="flex items-center gap-1 rounded-xl bg-surface/60 p-1.5 ring-1 ring-inset ring-border/40">
                    <IconButton
                      label={t('browser.back')}
                      size="sm"
                      disabled={!status?.running || tabBusy || !paused}
                      onClick={() => void history('back')}
                    >
                      <ArrowLeft aria-hidden="true" className="size-3.5" />
                    </IconButton>
                    <IconButton
                      label={t('browser.forward')}
                      size="sm"
                      disabled={!status?.running || tabBusy || !paused}
                      onClick={() => void history('forward')}
                    >
                      <ArrowRight aria-hidden="true" className="size-3.5" />
                    </IconButton>
                    <IconButton
                      label={t('browser.reload')}
                      size="sm"
                      disabled={!status?.running || tabBusy || !paused}
                      onClick={() => void history('reload')}
                    >
                      <RefreshCw
                        aria-hidden="true"
                        className={cn('size-3.5', tabBusy && 'animate-spin')}
                      />
                    </IconButton>
                    <Input
                      id="agent-browser-address"
                      value={urlDraft}
                      disabled={Boolean(status?.running && !paused)}
                      onChange={(event) => setUrlDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          void navigate();
                        }
                      }}
                      placeholder={status?.running ? t('browser.addressPlaceholder') : 'https://…'}
                      aria-label={t('browser.addressAria')}
                      className="h-8 min-w-0 flex-1 text-[11px]"
                    />
                    <IconButton
                      label={t('browser.goAria')}
                      size="sm"
                      loading={tabBusy}
                      disabled={!status?.running || tabBusy || !paused || !urlDraft.trim()}
                      onClick={() => void navigate()}
                    >
                      <ExternalLink aria-hidden="true" className="size-3.5" />
                    </IconButton>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {status?.tabs.map((tab) => (
                      <span
                        key={tab.id}
                        className={cn(
                          'group inline-flex max-w-44 items-center gap-1 rounded-lg px-2 py-1 text-[10.5px] ring-1 ring-inset transition-colors',
                          tab.active
                            ? 'bg-accent-soft text-accent ring-accent/20'
                            : 'bg-surface/60 text-foreground-muted ring-border/50 hover:bg-surface-hover/70',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => void activateTab(tab.id)}
                          disabled={!paused}
                          className="min-w-0 truncate rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                          title={tab.title}
                        >
                          {tab.title || t('browser.newTab')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void closeTab(tab.id)}
                          disabled={tabBusy || !paused}
                          aria-label={t('browser.closeTabAria', {
                            title: tab.title || t('browser.tabFallback'),
                          })}
                          className="shrink-0 rounded p-0.5 hover:bg-surface-active focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                        >
                          <X aria-hidden="true" className="size-2.5" />
                        </button>
                      </span>
                    ))}
                    <IconButton
                      label={t('browser.newTab')}
                      size="sm"
                      disabled={!status?.running || tabBusy || !paused}
                      onClick={() => void newTab()}
                    >
                      <Plus aria-hidden="true" className="size-3.5" />
                    </IconButton>
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
        </section>

        {!conversationId ? (
          <RightPanelEmptyState
            icon={Globe2}
            title={t('browser.openConversation', { name: agent.name })}
          />
        ) : !enabled ? (
          <RightPanelEmptyState
            icon={ShieldAlert}
            title={t('browser.disabledHint')}
            action={
              <Button
                size="sm"
                variant="primary"
                disabled={busy}
                onClick={() => void toggleBrowser(true)}
              >
                {t('browser.enable')}
              </Button>
            }
          />
        ) : !status?.running ? (
          <RightPanelEmptyState
            icon={Globe2}
            title={t('browser.noSession')}
            description={t('browser.noSessionHint')}
            action={
              <Button
                size="sm"
                variant="primary"
                loading={busy}
                leftIcon={<Globe2 aria-hidden="true" className="size-3.5" />}
                onClick={() => void openSession()}
              >
                {t('browser.open')}
              </Button>
            }
          />
        ) : (
          <>
            <section
              aria-label={t('panel.tabs.browser')}
              className={cn(
                'ui-card overflow-hidden rounded-2xl bg-surface',
                expanded && 'fixed inset-2 z-[100] flex flex-col shadow-2xl',
              )}
            >
              {expanded ? (
                <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 px-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate text-[12px] font-semibold tracking-tight text-foreground">
                    {t('browser.expandedTitle', { name: agent.name })}
                  </span>
                  <span className="text-[11px] text-foreground-muted">
                    {t('browser.expandedStatus', {
                      control: paused ? t('screen.youControl') : t('browser.viewOnly'),
                      live:
                        frame && clock - frame.capturedAt < 8000
                          ? t('screen.live')
                          : t('screen.staleFrame'),
                    })}
                  </span>
                  <Button
                    ref={expandedControlButton}
                    size="sm"
                    variant="secondary"
                    disabled={busy || otherControl}
                    onClick={() => (paused ? void releaseControl() : void takeControl())}
                  >
                    {paused ? t('screen.giveBack') : t('screen.takeControl')}
                  </Button>
                  <IconButton
                    label={t('screen.exitExpanded')}
                    size="sm"
                    onClick={() => setExpanded(false)}
                  >
                    <Minimize2 aria-hidden="true" className="size-4" />
                  </IconButton>
                </div>
              ) : null}

              <div className={cn('p-2.5', expanded && 'flex min-h-0 flex-1 flex-col')}>
                <div
                  className={cn(
                    'relative flex items-center justify-center overflow-hidden rounded-xl bg-background ring-1 ring-inset ring-border/60',
                    expanded ? 'min-h-0 flex-1 flex-col' : 'min-h-52',
                    paused && 'focus-within:ring-2 focus-within:ring-accent',
                  )}
                >
                  {frame ? (
                    <img
                      src={frame.dataUrl}
                      alt={t('browser.frameAlt', { name: agent.name, title: frame.title })}
                      onPointerDown={(event) => pointerPreview(event, 'mousePressed')}
                      onPointerMove={(event) => pointerPreview(event, 'mouseMoved')}
                      onPointerUp={(event) => pointerPreview(event, 'mouseReleased')}
                      onContextMenu={(event) => {
                        if (paused) event.preventDefault();
                      }}
                      onWheel={wheelPreview}
                      tabIndex={-1}
                      className={cn(
                        'w-full object-contain',
                        expanded ? 'min-h-0 flex-1' : 'aspect-video',
                        paused &&
                          'cursor-crosshair focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                      )}
                    />
                  ) : frameError ? (
                    <div className="flex flex-col items-center gap-1.5 p-5 text-center">
                      <RightPanelIconTile
                        icon={ShieldAlert}
                        tone="warning"
                        className="size-9 rounded-xl"
                      />
                      <p className="max-w-64 text-[12px] font-medium text-foreground">
                        {t('browser.noFrame')}
                      </p>
                      <p className="max-w-full break-words text-[10px] leading-relaxed text-danger">
                        {frameError}
                      </p>
                      <Button size="sm" variant="secondary" onClick={() => void loadFrame()}>
                        {t('common:actions.retry')}
                      </Button>
                    </div>
                  ) : (
                    <Spinner size="md" className="text-accent" />
                  )}
                  <ComputerActionOverlay
                    activity={liveActivity}
                    target="browser"
                    frame={frame ? { width: frame.width, height: frame.height } : null}
                  />
                  <textarea
                    ref={keyboardTarget}
                    aria-label={t('browser.keyboardAria')}
                    tabIndex={paused ? 0 : -1}
                    className="absolute bottom-0 left-0 size-px opacity-0"
                    onKeyDown={(event) => keyPreview(event, 'keyDown')}
                    onKeyUp={(event) => keyPreview(event, 'keyUp')}
                    onCompositionEnd={(event) => {
                      enqueueText(event.data);
                      event.currentTarget.value = '';
                    }}
                    onPaste={(event) => {
                      event.preventDefault();
                      enqueueText(event.clipboardData.getData('text'));
                    }}
                    onBlur={releasePressedInputs}
                  />
                  {paused ? (
                    <Badge
                      tone="warning"
                      className="pointer-events-none absolute left-2 top-2 z-20 shadow-sm"
                    >
                      <Lock aria-hidden="true" className="size-2.5" />
                      {t('browser.humanControl')}
                    </Badge>
                  ) : null}
                  {!expanded ? (
                    <IconButton
                      label={t('browser.expand')}
                      size="sm"
                      variant="secondary"
                      className="absolute right-2 top-2 z-20"
                      onClick={() => setExpanded(true)}
                    >
                      <Expand aria-hidden="true" className="size-3.5" />
                    </IconButton>
                  ) : null}
                </div>
              </div>

              <footer className="flex shrink-0 flex-col gap-2 border-t border-border/60 px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span role="status">
                    <Badge
                      tone={frame && clock - frame.capturedAt < 8000 ? 'success' : 'warning'}
                    >
                      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                      {frame && clock - frame.capturedAt < 8000
                        ? t('screen.live')
                        : t('screen.staleFrame')}
                    </Badge>
                  </span>
                  <Badge tone="neutral">
                    {activeTab?.title || frame?.title || t('browser.newTab')}
                  </Badge>
                  <span className="min-w-0 flex-1 truncate text-[10.5px] text-foreground-subtle">
                    {activeTab?.url ?? frame?.url ?? ''}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    ref={controlButton}
                    size="sm"
                    variant={paused ? 'secondary' : 'primary'}
                    disabled={busy || otherControl}
                    loading={busy}
                    leftIcon={
                      paused ? (
                        <RefreshCw aria-hidden="true" className="size-3.5" />
                      ) : (
                        <Lock aria-hidden="true" className="size-3.5" />
                      )
                    }
                    onClick={() => (paused ? void releaseControl() : void takeControl())}
                  >
                    {paused ? t('screen.giveBack') : t('screen.takeControl')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    leftIcon={<Square aria-hidden="true" className="size-3.5" />}
                    onClick={() => void closeSession()}
                  >
                    {t('browser.end')}
                  </Button>
                </div>
                <p className="text-[10.5px] leading-relaxed text-foreground-subtle">
                  {otherControl
                    ? t('browser.releaseDesktopFirst')
                    : paused
                      ? t('browser.humanControlHint')
                      : status.downloadDir
                        ? t('browser.downloads', { dir: status.downloadDir })
                        : null}
                </p>
              </footer>
            </section>
            <ComputerActivity conversationId={conversationId} />
          </>
        )}
      </div>
    </div>
  );
}
