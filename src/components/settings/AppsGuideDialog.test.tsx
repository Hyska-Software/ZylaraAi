// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  openExternal: vi.fn(),
}));

vi.mock('@/lib/genui/open-external', () => ({ openExternal: mocks.openExternal }));

import { AppsGuideDialog } from './AppsGuideDialog';

describe('AppsGuideDialog', () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.openExternal.mockResolvedValue(true);
  });

  it('shows the four localized sections and switches tabs', async () => {
    render(<AppsGuideDialog open onOpenChange={vi.fn()} />);

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Guia de apps do Composio')).toBeTruthy();
    for (const label of [
      '1. Configurar a chave',
      '2. Conectar um app',
      '3. Usar apps',
      '4. Gerenciar e corrigir',
    ]) {
      expect(screen.getByRole('tab', { name: label })).toBeTruthy();
    }
    expect(screen.getByText('Configure sua chave do Composio')).toBeTruthy();

    await userEvent.click(screen.getByRole('tab', { name: '2. Conectar um app' }));
    expect(await screen.findByText('Conecte um app')).toBeTruthy();
    expect(screen.queryByText('Configure sua chave do Composio')).toBeNull();
  });

  it('opens the official key settings and docs links in the browser', async () => {
    render(<AppsGuideDialog open onOpenChange={vi.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Abrir configurações de chave de API' }));
    expect(mocks.openExternal).toHaveBeenCalledWith(
      'https://dashboard.composio.dev/~/project/settings/api-keys',
    );

    await userEvent.click(screen.getByRole('tab', { name: '4. Gerenciar e corrigir' }));
    await userEvent.click(screen.getByRole('button', { name: 'Abrir o guia rápido do Composio' }));
    expect(mocks.openExternal).toHaveBeenCalledWith('https://docs.composio.dev/docs/quickstart');

    await userEvent.click(
      screen.getByRole('button', { name: 'Abrir a documentação do Composio Connect' }),
    );
    expect(mocks.openExternal).toHaveBeenCalledWith(
      'https://docs.composio.dev/docs/composio-connect',
    );
  });

  it('asks to close through the standard dialog control', () => {
    const onOpenChange = vi.fn();
    render(<AppsGuideDialog open onOpenChange={onOpenChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
