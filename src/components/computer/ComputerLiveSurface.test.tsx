// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  computerPreview: vi.fn(),
  computerStartLocalStream: vi.fn(),
  computerStopLocalStream: vi.fn(),
  computerLiveState: vi.fn(),
  browserSessionStatus: vi.fn(),
  browserStartStream: vi.fn(),
  browserStopStream: vi.fn(),
  browserFrame: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: mocks }));
vi.mock('@/components/agents/PrivateDesktopViewer', () => ({
  PrivateDesktopViewer: ({
    interactive,
    overlay,
  }: {
    interactive: boolean;
    overlay?: ReactNode;
  }) => (
    <div data-testid="rfb-viewer" data-interactive={String(interactive)}>
      {overlay}
    </div>
  ),
}));

import { ComputerLiveSurface } from './ComputerLiveSurface';

const basePreview = {
  dataUrl: 'data:image/png;base64,Zmlyc3Q=',
  width: 1280,
  height: 720,
  backend: 'local' as const,
  activeWindow: 'Editor',
  paused: false,
  takenOver: false,
  controlTarget: '',
  sessionId: 'session-1',
  capturedAt: Date.now(),
};

const browserStatus = (running: boolean) => ({
  running,
  port: running ? 9222 : null,
  executable: running ? 'msedge' : null,
  profileDir: null,
  downloadDir: null,
  tabs: running ? [{ id: 'tab-1', title: 'Example', url: 'https://example.com', active: true }] : [],
  activeTab: running ? 'tab-1' : null,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.computerLiveState.mockResolvedValue(null);
  mocks.computerPreview.mockResolvedValue(basePreview);
  mocks.computerStartLocalStream.mockResolvedValue(undefined);
  mocks.computerStopLocalStream.mockResolvedValue(undefined);
  mocks.browserSessionStatus.mockResolvedValue(browserStatus(false));
  mocks.browserStartStream.mockResolvedValue(undefined);
  mocks.browserStopStream.mockResolvedValue(undefined);
  mocks.browserFrame.mockResolvedValue(null);
});

afterEach(cleanup);

describe('ComputerLiveSurface', () => {
  it('streams local frames, overlays desktop activity and stops the stream on unmount', async () => {
    const view = render(
      <ComputerLiveSurface conversationId="conv-1" agentName="Irineu" target="desktop" onOpenPanel={vi.fn()} />,
    );

    const image = (await screen.findByRole('img', { name: 'Desktop ao vivo de Irineu' })) as HTMLImageElement;
    expect(image.src).toContain('Zmlyc3Q=');
    await waitFor(() => expect(mocks.computerStartLocalStream).toHaveBeenCalledTimes(1));

    const [conversationId, streamId, onFrame] = mocks.computerStartLocalStream.mock.calls[0];
    expect(conversationId).toBe('conv-1');
    expect(typeof streamId).toBe('string');
    act(() => {
      onFrame({
        dataUrl: 'data:image/jpeg;base64,c2Vjb25k',
        width: 1280,
        height: 720,
        capturedAt: Date.now() + 1,
      });
    });
    await waitFor(() => expect(image.src).toContain('c2Vjb25k'));
    expect(screen.getByTestId('computer-action-overlay')).toBeTruthy();

    view.unmount();
    expect(mocks.computerStopLocalStream).toHaveBeenCalledWith(streamId);
  });

  it('uses a read-only RFB connection for Docker desktops', async () => {
    mocks.computerPreview.mockResolvedValue({ ...basePreview, backend: 'docker', dataUrl: '' });
    render(
      <ComputerLiveSurface conversationId="conv-1" agentName="Irineu" target="desktop" onOpenPanel={vi.fn()} />,
    );

    const rfb = await screen.findByTestId('rfb-viewer');
    expect(rfb.getAttribute('data-interactive')).toBe('false');
    expect(screen.getByTestId('computer-action-overlay')).toBeTruthy();
    expect(mocks.computerStartLocalStream).not.toHaveBeenCalled();
  });

  it('shows the browser idle state with an open-panel action and starts no stream', async () => {
    const openPanel = vi.fn();
    render(
      <ComputerLiveSurface conversationId="conv-1" agentName="Irineu" target="browser" onOpenPanel={openPanel} />,
    );

    expect(await screen.findByText('O navegador controlado não está aberto.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir no painel' }));
    expect(openPanel).toHaveBeenCalledOnce();
    expect(mocks.browserStartStream).not.toHaveBeenCalled();
  });

  it('streams browser frames and stops the screencast on unmount', async () => {
    mocks.browserSessionStatus.mockResolvedValue(browserStatus(true));
    const view = render(
      <ComputerLiveSurface conversationId="conv-1" agentName="Irineu" target="browser" onOpenPanel={vi.fn()} />,
    );

    await waitFor(() => expect(mocks.browserStartStream).toHaveBeenCalledTimes(1));
    const [conversationId, tabId, streamId, onFrame] = mocks.browserStartStream.mock.calls[0];
    expect(conversationId).toBe('conv-1');
    expect(tabId).toBe('tab-1');

    act(() => {
      onFrame({
        dataUrl: 'data:image/jpeg;base64,YnJvd3Nlcg==',
        url: 'https://example.com',
        title: 'Example',
        width: 1024,
        height: 768,
        capturedAt: Date.now(),
      });
    });
    const image = (await screen.findByRole('img', { name: 'Página ao vivo controlada por Irineu' })) as HTMLImageElement;
    expect(image.src).toContain('YnJvd3Nlcg==');
    expect(screen.getByTestId('computer-action-overlay')).toBeTruthy();

    view.unmount();
    expect(mocks.browserStopStream).toHaveBeenCalledWith(streamId);
  });
});
