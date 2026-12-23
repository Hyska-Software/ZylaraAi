// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  pluginRpc: vi.fn(async () => ({})),
  setPluginEnabled: vi.fn(async () => ({})),
}));

vi.mock('@/lib/api', () => ({
  api: {
    pluginRpc: mocks.pluginRpc,
    setPluginEnabled: mocks.setPluginEnabled,
  },
}));

import { PluginFrame, type PluginFrameHandle } from '@/lib/plugins/frame';
import { usePluginStore } from '@/lib/plugins/store';
import { i18n, setLanguage } from '@/lib/i18n';
import type { PluginRecord } from '@/lib/plugins/types';

function plugin(): PluginRecord {
  return {
    id: 'com.acme.frame',
    name: 'Frame',
    version: '1.0.0',
    apiVersion: 2,
    description: '',
    author: 'Acme',
    root: 'C:/plugins/frame',
    enabled: true,
    active: true,
    trusted: false,
    source: 'file',
    signatureStatus: 'verified',
    publisherId: 'acme',
    publisherName: 'Acme',
    installedAt: 1,
    updatedAt: 1,
    autoUpdate: false,
    sizeBytes: 1,
    permissions: [],
    tools: [],
    promptChars: 0,
    prompt: '',
    skillRoots: [],
    locales: [],
    hasBackend: false,
    mainScript: null,
    manifest: {
      schemaVersion: 2,
      id: 'com.acme.frame',
      name: 'Frame',
      version: '1.0.0',
      description: '',
      author: 'Acme',
      apiVersion: 2,
      engines: {},
      publisher: { id: 'acme', name: 'Acme' },
      permissions: [],
      contributes: {
        ui: {
          slots: [],
          views: [],
          nav: [],
          panels: [],
          commands: [],
          settingsTabs: [],
          themes: [],
          variants: [],
          presets: [],
          css: [],
          genui: { components: [] },
        },
        promptSections: [],
        skills: [],
        locales: [],
        providers: [],
        artifactViewers: [],
      },
      runtime: { ui: 'sandbox' },
      trusted: false,
    },
  } as unknown as PluginRecord;
}

function fakeIframe(container: HTMLElement) {
  const iframe = container.querySelector('iframe') as HTMLIFrameElement;
  expect(iframe).toBeTruthy();
  const postMessage = vi.fn();
  const fakeWindow = { postMessage };
  Object.defineProperty(iframe, 'contentWindow', {
    configurable: true,
    value: fakeWindow,
  });
  const src = iframe.getAttribute('src') ?? '';
  const nonce = decodeURIComponent(/zylaraNonce=([^&]+)/.exec(src)?.[1] ?? '');
  return { iframe, postMessage, fakeWindow, token: `zylara-plugin-${nonce}` };
}

function messages(postMessage: ReturnType<typeof vi.fn>): Record<string, unknown>[] {
  return postMessage.mock.calls.map((call) => call[0] as Record<string, unknown>);
}

function emit(fakeWindow: { postMessage: ReturnType<typeof vi.fn> }, data: Record<string, unknown>) {
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data,
        origin: 'null',
        source: fakeWindow as unknown as MessageEventSource,
      }),
    );
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  usePluginStore.setState({ localeBundle: { entries: {} } });
});

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  await setLanguage('pt-BR', { persist: false });
});

describe('PluginFrame host bridge', () => {
  it('reports a synchronous host-action throw as an error result and keeps the latest callback', async () => {
    const pluginRecord = plugin();
    const syncThrow = vi.fn(() => {
      throw new Error('sync boom');
    });
    const { container, rerender } = render(
      <PluginFrame
        plugin={pluginRecord}
        entry="ui/page.html"
        kind="view"
        onHostAction={syncThrow}
      />,
    );
    const { postMessage, fakeWindow, token } = fakeIframe(container);
    emit(fakeWindow, { type: 'ready', token });
    await act(async () => {});
    postMessage.mockClear();

    emit(fakeWindow, {
      type: 'host-action',
      token,
      id: 'action-1',
      action: 'boom',
      params: {},
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'host-action-result',
        id: 'action-1',
        error: 'sync boom',
      }),
      '*',
    );

    const latest = vi.fn(() => ({ ok: true }));
    rerender(
      <PluginFrame
        plugin={pluginRecord}
        entry="ui/page.html"
        kind="view"
        onHostAction={latest}
      />,
    );
    postMessage.mockClear();
    emit(fakeWindow, {
      type: 'host-action',
      token,
      id: 'action-2',
      action: 'ok',
      params: { value: 1 },
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(latest).toHaveBeenCalledWith('ok', { value: 1 });
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'host-action-result',
        id: 'action-2',
        result: { ok: true },
      }),
      '*',
    );
  });

  it('includes pluginId/callId/nonce on not-ready, timeout and unmount tool errors', async () => {
    const pluginRecord = plugin();
    const ref = createRef<PluginFrameHandle>();
    const toolCall = (callId: string) => ({
      callId,
      nonce: `nonce-${callId}`,
      pluginId: pluginRecord.id,
      pluginName: pluginRecord.name,
      tool: 'run',
      wireName: 'run',
      arguments: {},
      timeoutSecs: 1,
      conversationId: 'conv-1',
      turnId: 'turn-1',
    });

    const { container } = render(
      <PluginFrame ref={ref} plugin={pluginRecord} entry="ui/page.html" kind="view" />,
    );
    const notReady = await ref.current!.invokeTool(toolCall('call-not-ready'));
    expect(notReady).toMatchObject({
      pluginId: pluginRecord.id,
      callId: 'call-not-ready',
      nonce: 'nonce-call-not-ready',
      isError: true,
    });

    const { postMessage, fakeWindow, token } = fakeIframe(container);
    emit(fakeWindow, { type: 'ready', token });
    await act(async () => {});

    vi.useFakeTimers();
    const pending = ref.current!.invokeTool(toolCall('call-timeout'));
    await act(async () => {
      vi.advanceTimersByTime(5_000);
    });
    const timedOut = await pending;
    expect(timedOut).toMatchObject({
      pluginId: pluginRecord.id,
      callId: 'call-timeout',
      nonce: 'nonce-call-timeout',
      isError: true,
    });
    expect(messages(postMessage).some((entry) => entry.type === 'tool')).toBe(true);

    const pendingUnmount = ref.current!.invokeTool(toolCall('call-unmount'));
    cleanup();
    const unmounted = await pendingUnmount;
    expect(unmounted).toMatchObject({
      pluginId: pluginRecord.id,
      callId: 'call-unmount',
      nonce: 'nonce-call-unmount',
      isError: true,
    });
  });

  it('sends locale bundles with en fallback on init and on language change', async () => {
    const pluginRecord = plugin();
    usePluginStore.setState({
      localeBundle: {
        entries: { [pluginRecord.id]: { en: { greeting: 'Hello' } } },
      },
    });
    const { container } = render(
      <PluginFrame plugin={pluginRecord} entry="ui/page.html" kind="view" />,
    );
    const { postMessage, fakeWindow, token } = fakeIframe(container);
    emit(fakeWindow, { type: 'ready', token });
    await act(async () => {});

    const init = messages(postMessage).find((entry) => entry.type === 'init');
    expect(init?.locale).toBe('pt-BR');
    expect(init?.localeBundle).toEqual({ greeting: 'Hello' });

    postMessage.mockClear();
    await act(async () => {
      await i18n.changeLanguage('es');
    });
    const themes = messages(postMessage).filter((entry) => entry.type === 'theme');
    expect(themes.at(-1)).toMatchObject({
      locale: 'es',
      localeBundle: { greeting: 'Hello' },
    });
  });

  it('sends genui-props after ready and whenever context props change', async () => {
    const pluginRecord = plugin();
    const { container, rerender } = render(
      <PluginFrame
        plugin={pluginRecord}
        entry="ui/genui.html"
        kind="genui"
        context={{ props: { title: 'One' } }}
      />,
    );
    const { postMessage, fakeWindow, token } = fakeIframe(container);
    emit(fakeWindow, { type: 'ready', token });
    await act(async () => {});

    expect(
      messages(postMessage).find(
        (entry) =>
          entry.type === 'genui-props' &&
          (entry.props as { title?: string }).title === 'One',
      ),
    ).toBeTruthy();

    postMessage.mockClear();
    rerender(
      <PluginFrame
        plugin={pluginRecord}
        entry="ui/genui.html"
        kind="genui"
        context={{ props: { title: 'Two' } }}
      />,
    );
    await act(async () => {});
    expect(
      messages(postMessage).find(
        (entry) =>
          entry.type === 'genui-props' &&
          (entry.props as { title?: string }).title === 'Two',
      ),
    ).toBeTruthy();
  });
});
