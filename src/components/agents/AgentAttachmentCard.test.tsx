// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  getArtifactThumbnail: vi.fn(),
  getArtifactContent: vi.fn(),
  saveArtifact: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  api: {
    getArtifactThumbnail: mocks.getArtifactThumbnail,
    getArtifactContent: mocks.getArtifactContent,
    saveArtifact: mocks.saveArtifact,
  },
}));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { useUiStore } from '@/lib/store';
import type { Artifact } from '@/lib/types';
import { AgentAttachmentCard } from './AgentAttachmentCard';

function artifact(overrides: Partial<Artifact> = {}): Artifact {
  return {
    id: 'art-1',
    conversationId: 'conv-1',
    messageId: 'msg-1',
    name: 'foto.png',
    mimeType: 'image/png',
    kind: 'image',
    size: 2048,
    createdAt: 1,
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getArtifactThumbnail.mockResolvedValue({
    mime: 'image/png',
    dataBase64: 'iVBORw0KGgo=',
    width: 64,
    height: 64,
  });
  mocks.getArtifactContent.mockResolvedValue(null);
  mocks.saveArtifact.mockResolvedValue('C:\\tmp\\foto.png');
  useUiStore.setState({ artifactPanelOpen: false, activeArtifactId: null });
});

afterEach(() => cleanup());

describe('AgentAttachmentCard', () => {
  it('shows the image thumbnail, opens the artifact panel and saves the file', async () => {
    render(<AgentAttachmentCard artifact={artifact()} />);

    const image = await screen.findByRole('img', { name: 'Prévia de foto.png' });
    expect(image.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
    expect(screen.getByText('foto.png')).toBeTruthy();
    expect(screen.getByText(/Imagem · 2 KB/)).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: /foto\.png/ })[0]);
    expect(useUiStore.getState().activeArtifactId).toBe('art-1');

    fireEvent.click(screen.getByRole('button', { name: /Salvar foto\.png/ }));
    await waitFor(() => expect(mocks.saveArtifact).toHaveBeenCalledWith('art-1', 'foto.png'));
  });

  it('falls back to the kind icon when a thumbnail is unavailable', async () => {
    mocks.getArtifactThumbnail.mockResolvedValue(null);
    render(<AgentAttachmentCard artifact={artifact()} />);

    expect(screen.getByText('foto.png')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('img')).toBeNull());
    expect(document.querySelector('svg.lucide-file-image')).not.toBeNull();
  });

  it('does not request a thumbnail for non-image artifacts', () => {
    render(
      <AgentAttachmentCard
        artifact={artifact({ id: 'doc-1', name: 'relatorio.pdf', mimeType: 'application/pdf', kind: 'pdf' })}
      />,
    );
    expect(mocks.getArtifactThumbnail).not.toHaveBeenCalled();
  });
});
