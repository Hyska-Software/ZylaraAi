/**
 * Sandboxed plugin frame host.
 *
 * The iframe is loaded from `zplugin://`/`zplugin.localhost` with
 * `sandbox="allow-scripts"` (no same-origin, no popups). Communication is
 * `postMessage` with a per-frame nonce; every RPC is mediated by the Rust
 * broker, so the iframe never receives Tauri APIs or provider secrets.
 */
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';

import { api } from '@/lib/api';
import { useUiStore } from '@/lib/store/uiStore';
import { PLUGIN_LIMITS } from './contract';
import { useThemeRevision } from '@/lib/theme/useThemeRevision';
import { cn } from '@/lib/utils';
import { usePluginStore } from './store';
import type { PluginRecord, PluginToolCallEvent, PluginToolResult } from './types';
import { pluginAssetUrl } from './urls';

export type PluginFrameKind =
  | 'view'
  | 'panel'
  | 'dock'
  | 'slot'
  | 'backend'
  | 'artifact'
  | 'settings'
  | 'genui';

const FRAME_LOAD_TIMEOUT_MS = 12_000;
/** Consecutive failures before the host disables a plugin on its own. */
const FAILURES_BEFORE_DISABLE = 3;
/**
 * Slot frames are mounted once per message, so a long conversation would create
 * hundreds of iframes. The budget keeps at most this many live slot frames per
 * plugin and renders a placeholder for the rest.
 */
const MAX_SLOT_FRAMES_PER_PLUGIN = 8;
const failures = new Map<string, number>();
const slotFrames = new Map<string, number>();

/** Reserves a slot-frame slot for a plugin; returns `null` when over budget. */
function reserveSlotFrame(pluginId: string): (() => void) | null {
  const current = slotFrames.get(pluginId) ?? 0;
  if (current >= MAX_SLOT_FRAMES_PER_PLUGIN) return null;
  slotFrames.set(pluginId, current + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = (slotFrames.get(pluginId) ?? 1) - 1;
    if (next <= 0) slotFrames.delete(pluginId);
    else slotFrames.set(pluginId, next);
  };
}

const liveFrames = new Set<{
  pluginId: string;
  isReady: () => boolean;
  send: (message: Record<string, unknown>) => void;
}>();

/** Delivers a normalized host event to every sandboxed frame of a plugin. */
export function emitPluginFrameEvent(
  pluginId: string,
  name: string,
  detail: unknown,
): void {
  for (const frame of liveFrames) {
    if (frame.pluginId !== pluginId || !frame.isReady()) continue;
    frame.send({ type: 'event', name, detail });
  }
}

/**
 * Records a sandboxed contribution failure and disables the plugin after three
 * failures in the current process. Keeps the app usable when a plugin crash
 * loops on mount. The user can re-enable it after fixing the plugin.
 */
export function reportPluginFailure(plugin: PluginRecord, message: string): void {
  void api
    .pluginRpc(plugin.id, 'log', { level: 'error', message })
    .catch(() => {});
  const count = (failures.get(plugin.id) ?? 0) + 1;
  failures.set(plugin.id, count);
  // `>= 3` (not `=== 3`) so a plugin re-enabled after its third failure is
  // disabled again on the next one instead of looping forever.
  if (count < FAILURES_BEFORE_DISABLE) return;
  failures.delete(plugin.id);
  void api
    .setPluginEnabled(plugin.id, false)
    .then(() => usePluginStore.getState().reload())
    .catch(() => {});
}

export interface PluginFrameHandle {
  invokeTool: (event: PluginToolCallEvent) => Promise<PluginToolResult>;
  send: (message: Record<string, unknown>) => void;
}

interface PluginFrameProps {
  plugin: PluginRecord;
  entry: string;
  kind: PluginFrameKind;
  context?: Record<string, unknown>;
  slot?: string;
  className?: string;
  style?: CSSProperties;
  title?: string;
  minHeight?: number;
  maxHeight?: number;
  onReady?: () => void;
  onError?: (message: string) => void;
  onHostAction?: (action: string, params: Record<string, unknown>) => unknown | Promise<unknown>;
}

const THEME_TOKENS = [
  '--background',
  '--surface',
  '--surface-raised',
  '--surface-hover',
  '--surface-active',
  '--foreground',
  '--foreground-muted',
  '--foreground-subtle',
  '--border',
  '--border-strong',
  '--accent',
  '--accent-hover',
  '--accent-soft',
  '--accent-foreground',
  '--danger',
  '--danger-soft',
  '--success',
  '--success-soft',
  '--warning',
  '--warning-soft',
  '--radius-xs',
  '--radius-sm',
  '--radius-md',
  '--radius-lg',
  '--radius-xl',
  '--font-sans',
  '--font-mono',
];

function readTheme(): {
  tokens: Record<string, string>;
  dark: boolean;
  locale: string;
  reduceMotion: boolean;
} {
  const tokens: Record<string, string> = {};
  if (typeof document !== 'undefined') {
    const style = getComputedStyle(document.documentElement);
    for (const token of THEME_TOKENS) {
      const value = style.getPropertyValue(token).trim();
      if (value) tokens[token] = value;
    }
  }
  return {
    tokens,
    dark: typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
    locale: usePluginStore.getState().snapshot.configFingerprint
      ? (typeof window !== 'undefined'
          ? localStorage.getItem('zylara.locale') ?? 'en'
          : 'en')
      : 'en',
    reduceMotion:
      typeof document !== 'undefined' &&
      (document.documentElement.classList.contains('reduce-motion') ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches),
  };
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  // The renderer targets ES2023 (Safari 18/Chrome 130 do not share a stable
  // Promise.withResolvers typing in this build).
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((inner) => {
    resolve = inner;
  });
  return { promise, resolve };
}

export const PluginFrame = forwardRef<PluginFrameHandle, PluginFrameProps>(
  function PluginFrame(
    {
      plugin,
      entry,
      kind,
      context,
      slot,
      className,
      style,
      title,
      minHeight = 24,
      maxHeight = 900,
      onReady,
      onError,
      onHostAction,
    },
    ref,
  ) {
    const { i18n } = useTranslation();
    const themeRevision = useThemeRevision();
    const frameRef = useRef<HTMLIFrameElement>(null);
    const nonce = useMemo(() => crypto.randomUUID().replace(/-/g, ''), []);
    const token = `zylara-plugin-${nonce}`;
    const [armed, setArmed] = useState(false);
    const [ready, setReady] = useState(false);
    const [failed, setFailed] = useState<string | null>(null);
    const [height, setHeight] = useState<number | null>(null);
    const pendingTools = useRef(
      new Map<string, { resolve: (result: PluginToolResult) => void; nonce: string }>(),
    );
    const pluginRef = useRef(plugin);
    pluginRef.current = plugin;
    const entryRef = useRef(entry);
    entryRef.current = entry;
    const kindRef = useRef(kind);
    kindRef.current = kind;
    const onHostActionRef = useRef(onHostAction);
    onHostActionRef.current = onHostAction;
    const minHeightRef = useRef(minHeight);
    minHeightRef.current = minHeight;
    const maxHeightRef = useRef(maxHeight);
    maxHeightRef.current = maxHeight;
    const contextRef = useRef(context);
    contextRef.current = context;
    const readyRef = useRef(false);
    readyRef.current = ready;
    const contextKey = useMemo(() => {
      try {
        return JSON.stringify(context ?? {});
      } catch {
        // A circular context must not crash the frame (and the boundary around
        // it): the value still reaches the plugin through `contextRef`.
        return '';
      }
    }, [context]);
    const callbackRef = useRef({ onReady, onError });
    callbackRef.current = { onReady, onError };
    const backend = kind === 'backend';
    // Reserve after commit instead of during render: a render that React
    // discards/aborts must not leak a slot-frame unit from the module budget.
    // Owning the reservation in a layout effect keeps mount/unmount counts exact.
    const [slotReservation, setSlotReservation] = useState<'pending' | 'allowed' | 'over'>(() =>
      kind === 'slot' ? 'pending' : 'allowed',
    );
    useLayoutEffect(() => {
      if (kind !== 'slot') {
        setSlotReservation('allowed');
        return;
      }
      const release = reserveSlotFrame(plugin.id);
      if (!release) {
        setSlotReservation('over');
        return;
      }
      setSlotReservation('allowed');
      return release;
    }, [kind, plugin.id]);
    const overBudget = kind === 'slot' && slotReservation === 'over';
    const waitingSlot = kind === 'slot' && slotReservation === 'pending';

    const send = (message: Record<string, unknown>) => {
      // `targetOrigin` must stay '*' while the frame has an opaque origin
      // (`sandbox="allow-scripts"` without `allow-same-origin`): the receiver
      // validates origin, source and the per-frame token instead.
      frameRef.current?.contentWindow?.postMessage({ ...message, token }, '*');
    };

    // A frame can post messages in a loop. Resize and host actions are the two
    // that reach host state, so they share a small per-frame budget (60/s).
    const budget = useRef({ windowStart: 0, count: 0 });
    const allowMessage = (): boolean => {
      const now = Date.now();
      if (now - budget.current.windowStart >= 1_000) {
        budget.current = { windowStart: now, count: 0 };
      }
      if (budget.current.count >= 60) return false;
      budget.current.count += 1;
      return true;
    };
    // `host-action` is replayable: the same id must run once.
    const executedHostActions = useRef(new Set<string>());
    const rememberHostAction = (id: string): boolean => {
      if (!id) return true;
      const executed = executedHostActions.current;
      if (executed.has(id)) return false;
      if (executed.size >= 200) executed.clear();
      executed.add(id);
      return true;
    };

    function localePayload(): { locale: string; localeBundle: Record<string, unknown> } {
      const locale = i18n.language || readTheme().locale || 'en';
      const entries = usePluginStore.getState().localeBundle.entries[pluginRef.current.id];
      const pick = (value: unknown): Record<string, unknown> | null =>
        value && typeof value === 'object' && !Array.isArray(value)
          ? (value as Record<string, unknown>)
          : null;
      const base = locale.split('-')[0];
      const bundle =
        pick(entries?.[locale]) ??
        (base !== locale ? pick(entries?.[base]) : null) ??
        pick(entries?.en) ??
        {};
      return { locale, localeBundle: bundle };
    }

    function genuiPropsMessage(): Record<string, unknown> {
      const raw = contextRef.current?.props;
      return {
        type: 'genui-props',
        props:
          raw && typeof raw === 'object' && !Array.isArray(raw)
            ? (raw as Record<string, unknown>)
            : {},
      };
    }

    function initMessage(): Record<string, unknown> {
      const theme = readTheme();
      const { locale, localeBundle } = localePayload();
      return {
        type: 'init',
        pluginId: pluginRef.current.id,
        locale,
        theme,
        localeBundle,
        context: contextRef.current ?? {},
        kind: kindRef.current,
        slot: slot ?? null,
        layout: useUiStore.getState().layoutMode,
      };
    }

    // A sandboxed frame without `allow-same-origin` reports the opaque origin
    // "null"; a few webviews serialize the asset URL origin instead. Anything
    // else means the frame navigated away and must not reach the host
    // protocol, even if it somehow learned the nonce.
    const frameOrigin = (() => {
      try {
        return new URL(pluginAssetUrl(plugin.id, entry)).origin;
      } catch {
        return null;
      }
    })();
    const frameOriginRef = useRef(frameOrigin);
    frameOriginRef.current = frameOrigin;

    useEffect(() => {
      const onMessage = (event: MessageEvent) => {
        if (event.source !== frameRef.current?.contentWindow) return;
        const origin = frameOriginRef.current;
        if (event.origin !== 'null' && (origin === null || event.origin !== origin)) return;
        const data = event.data as Record<string, unknown> | null;
        if (!data || data.token !== token || typeof data.type !== 'string') return;
        const currentPlugin = pluginRef.current;
        if (data.type === 'ready') {
          const first = !readyRef.current;
          readyRef.current = true;
          setReady(true);
          // The crash counter is *not* reset here: a frame that crashes, reloads
          // and replays `ready` used to reset itself and never reached the
          // 3-failure limit. `loadTrustedPlugin` clears it after a real load.
          send(initMessage());
          if (kindRef.current === 'genui') send(genuiPropsMessage());
          // `ready` is replayable by the frame (it may re-init after its own
          // reload) but the host callback must run once per mount.
          if (first) callbackRef.current.onReady?.();
          return;
        }
        // Everything below requires the handshake: a frame that has not sent
        // `ready` cannot call RPC, answer tool calls or drive host actions.
        if (!readyRef.current) return;
        if (data.type === 'resize') {
          if (backend) return;
          if (!allowMessage()) return;
          const next = Number(data.height);
          if (Number.isFinite(next)) {
            setHeight(
              Math.max(
                minHeightRef.current,
                Math.min(maxHeightRef.current, Math.round(next)),
              ),
            );
          }
          return;
        }
        if (data.type === 'notify') {
          // Notifications are mediated by `plugin_rpc`; a raw postMessage can
          // never show host UI or bypass the notification permission.
          return;
        }
        if (!backend && data.type === 'openView' && typeof data.viewId === 'string') {
          // Legacy raw message from frames that bypass the SDK helper. Route it
          // through the same permission-checked host action; never open a page
          // directly from the frame message.
          if (!allowMessage()) return;
          const handler = onHostActionRef.current;
          if (handler) {
            void Promise.resolve()
              .then(() => handler('openPage', { page: data.viewId, layout: null }))
              .catch(() => {});
          }
          return;
        }
        if (!backend && data.type === 'openPanel' && typeof data.panelId === 'string') {
          if (!allowMessage()) return;
          const handler = onHostActionRef.current;
          if (handler) {
            void Promise.resolve()
              .then(() => handler('openPanelTab', { tab: data.panelId, layout: null }))
              .catch(() => {});
          }
          return;
        }
        if (!backend && data.type === 'closeOverlays') {
          if (!allowMessage()) return;
          const handler = onHostActionRef.current;
          if (handler) {
            void Promise.resolve()
              .then(() => handler('closeOverlays', {}))
              .catch(() => {});
          } else {
            useUiStore.getState().closePluginPage();
            useUiStore.getState().closePluginDockTab();
          }
          return;
        }
        if (!backend && data.type === 'host-action') {
          const id = typeof data.id === 'string' ? data.id : '';
          const action = typeof data.action === 'string' ? data.action : '';
          if (!allowMessage() || !rememberHostAction(id)) return;
          const params =
            typeof data.params === 'object' && data.params
              ? (data.params as Record<string, unknown>)
              : {};
          const handler = onHostActionRef.current;
          if (!handler) {
            send({ type: 'host-action-result', id, error: 'PLUGIN_HOST_ACTION_UNSUPPORTED' });
            return;
          }
          // `Promise.resolve().then(...)` turns a synchronous throw from the
          // handler into the same error result as a rejected promise.
          void Promise.resolve()
            .then(() => handler(action, params))
            .then((result) => send({ type: 'host-action-result', id, result }))
            .catch((error) =>
              send({
                type: 'host-action-result',
                id,
                error: error instanceof Error ? error.message : String(error),
              }),
            );
          return;
        }
        if (data.type === 'tool-result') {
          const callId = typeof data.callId === 'string' ? data.callId : '';
          const pending = pendingTools.current.get(callId);
          if (!pending) return;
          pendingTools.current.delete(callId);
          // Field by field: the frame may only supply the payload, never the
          // identity of the call (the backend also checks `pluginId` + nonce).
          const raw =
            typeof data.result === 'object' && data.result
              ? (data.result as Record<string, unknown>)
              : {};
          const content =
            typeof raw.content === 'string'
              ? raw.content.slice(0, PLUGIN_LIMITS.toolResultChars)
              : '';
          const images = Array.isArray(raw.images)
            ? (raw.images.slice(0, 4) as PluginToolResult['images'])
            : undefined;
          pending.resolve({
            pluginId: currentPlugin.id,
            callId,
            nonce: pending.nonce,
            content,
            isError: raw.isError === true,
            summary: typeof raw.summary === 'string' ? raw.summary : undefined,
            presentation: raw.presentation,
            images,
          });
          return;
        }
        if (data.type === 'rpc') {
          const id = typeof data.id === 'string' ? data.id : '';
          const method = typeof data.method === 'string' ? data.method : '';
          let paramsSize = 0;
          try {
            paramsSize = JSON.stringify(data.params ?? {}).length;
          } catch {
            paramsSize = Number.MAX_SAFE_INTEGER;
          }
          if (paramsSize > PLUGIN_LIMITS.rpcBytes) {
            send({
              type: 'rpc-result',
              id,
              pluginId: currentPlugin.id,
              error: 'PLUGIN_RPC_TOO_LARGE',
            });
            return;
          }
          void api
            .pluginRpc(currentPlugin.id, method, data.params ?? {})
            .then((result) => send({ type: 'rpc-result', id, pluginId: currentPlugin.id, result }))
            .catch((error) =>
              send({
                type: 'rpc-result',
                id,
                pluginId: currentPlugin.id,
                error: error instanceof Error ? error.message : String(error),
              }),
            );
        }
      };
      window.addEventListener('message', onMessage);
      return () => window.removeEventListener('message', onMessage);
      // `token`/`backend` are the only stable coupling; plugin/entry/context and
      // callbacks are read through refs so a theme/context/language change does
      // not recreate the listener.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token, backend]);

    useEffect(() => {
      if (!ready) return;
      const { locale, localeBundle } = localePayload();
      send({
        type: 'theme',
        theme: readTheme(),
        locale,
        localeBundle,
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [themeRevision, i18n.language, ready]);

    useEffect(() => {
      if (!ready) return;
      send({ type: 'context', context: contextRef.current ?? {} });
      if (kindRef.current === 'genui') send(genuiPropsMessage());
      // `contextKey` is the serialized context; the frame receives the latest
      // props without re-sending locale/theme or remounting.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [contextKey, ready]);

    useEffect(() => {
      setArmed(true);
      const record = {
        pluginId: pluginRef.current.id,
        isReady: () => readyRef.current,
        send,
      };
      liveFrames.add(record);
      return () => {
        liveFrames.delete(record);
        setArmed(false);
        const pluginId = pluginRef.current.id;
        for (const [callId, { resolve, nonce }] of pendingTools.current) {
          resolve({
            pluginId,
            callId,
            nonce,
            content: 'PLUGIN_FRAME_UNMOUNTED: the plugin view was closed',
            isError: true,
          });
        }
        pendingTools.current.clear();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      if (!armed || ready || failed) return;
      const timer = window.setTimeout(() => {
        const current = pluginRef.current;
        const message = `PLUGIN_FRAME_TIMEOUT: ${current.name} did not initialize ${entryRef.current}`;
        setFailed(message);
        reportPluginFailure(current, message);
        callbackRef.current.onError?.(message);
      }, FRAME_LOAD_TIMEOUT_MS);
      return () => window.clearTimeout(timer);
      // `armed` flips after mount; `ready` cancels the watchdog.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [armed, ready, failed, plugin.id, entry]);

    useImperativeHandle(ref, () => ({
      send,
      invokeTool: (toolEvent) => {
        const { promise, resolve } = deferred<PluginToolResult>();
        const current = pluginRef.current;
        if (!readyRef.current) {
          resolve({
            pluginId: current.id,
            callId: toolEvent.callId,
            nonce: toolEvent.nonce,
            content: 'PLUGIN_BACKEND_NOT_READY: plugin backend is still loading',
            isError: true,
          });
          return promise;
        }
        pendingTools.current.set(toolEvent.callId, { resolve, nonce: toolEvent.nonce });
        send({
          type: 'tool',
          callId: toolEvent.callId,
          tool: toolEvent.tool,
          arguments: toolEvent.arguments,
        });
        window.setTimeout(() => {
          const pending = pendingTools.current.get(toolEvent.callId);
          if (!pending) return;
          pendingTools.current.delete(toolEvent.callId);
          pending.resolve({
            pluginId: current.id,
            callId: toolEvent.callId,
            nonce: toolEvent.nonce,
            content: 'PLUGIN_BACKEND_TIMEOUT: no answer from the plugin backend',
            isError: true,
          });
        }, Math.min(120_000, Math.max(5_000, toolEvent.timeoutSecs * 1_000 + 2_000)));
        return promise;
      },
    }));

    if (failed) {
      return (
        <div
          className={cn(
            'rounded-lg bg-danger-soft/40 px-3 py-2 text-[12px] text-danger',
            className,
          )}
          role="alert"
        >
          {failed}
        </div>
      );
    }

    if (overBudget) {
      return (
        <div
          className={cn('text-[11px] text-foreground-subtle', className)}
          data-plugin-frame-budget={plugin.id}
        >
          {plugin.name}
        </div>
      );
    }
    if (waitingSlot) {
      return (
        <div
          aria-hidden="true"
          className={cn('w-full', className)}
          style={{ minHeight }}
          data-plugin-frame-pending={plugin.id}
        />
      );
    }

    const src = armed
      ? `${pluginAssetUrl(pluginRef.current.id, entryRef.current)}?zylaraNonce=${encodeURIComponent(nonce)}&zylaraPlugin=${encodeURIComponent(pluginRef.current.id)}`
      : undefined;
    return (
      <iframe
        ref={frameRef}
        src={src}
        title={title ?? plugin.name}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        onError={() => {
          const message = `PLUGIN_FRAME_ERROR: ${plugin.name} could not load ${entry}`;
          setFailed(message);
          reportPluginFailure(plugin, message);
          callbackRef.current.onError?.(message);
        }}
        className={cn(backend ? 'hidden' : 'w-full border-0 bg-transparent', className)}
        style={{
          ...style,
          ...(backend
            ? { width: 0, height: 0 }
            : height != null
              ? { height }
              : { minHeight }),
        }}
        data-plugin-id={plugin.id}
        data-plugin-frame={kind}
      />
    );
  },
);

/* ------------------------------------------------------------------ */
/* Backend frame registry                                              */
/* ------------------------------------------------------------------ */

const backendFrames = new Map<string, PluginFrameHandle>();

export function hasBackendFrame(pluginId: string): boolean {
  return backendFrames.has(pluginId);
}

export function invokeBackendTool(
  pluginId: string,
  event: PluginToolCallEvent,
): Promise<PluginToolResult> {
  const frame = backendFrames.get(pluginId);
  if (!frame) {
    return Promise.resolve({
      pluginId,
      callId: event.callId,
      nonce: event.nonce,
      content: 'PLUGIN_BACKEND_UNAVAILABLE: no backend frame is mounted for this plugin',
      isError: true,
    });
  }
  return frame.invokeTool(event);
}

export function sendToBackendFrames(
  pluginId: string,
  message: Record<string, unknown>,
): boolean {
  const frame = backendFrames.get(pluginId);
  if (!frame) return false;
  frame.send(message);
  return true;
}

export function PluginBackendFrame({
  plugin,
  onReady,
}: {
  plugin: PluginRecord;
  onReady?: () => void;
}) {
  const entry = plugin.manifest.runtime.backend?.entry;
  const handle = useRef<PluginFrameHandle | null>(null);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!ready || !handle.current) return;
    backendFrames.set(plugin.id, handle.current);
    onReadyRef.current?.();
    return () => {
      if (backendFrames.get(plugin.id) === handle.current) {
        backendFrames.delete(plugin.id);
      }
    };
  }, [plugin.id, ready, handle]);

  if (!entry) return null;
  return (
    <PluginFrame
      ref={handle}
      plugin={plugin}
      entry={entry}
      kind="backend"
      title={`${plugin.name} backend`}
      onReady={() => setReady(true)}
    />
  );
}

export function PluginFrameFallback({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg bg-surface-raised/60 px-3 py-2 text-[12px] text-foreground-muted">
      {children}
    </div>
  );
}
