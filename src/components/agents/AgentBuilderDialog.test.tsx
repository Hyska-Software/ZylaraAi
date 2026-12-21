// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

import { useAppStore, useUiStore } from '@/lib/store';
import { AgentBuilderDialog } from './AgentBuilderDialog';

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ selection: { providerId: '', modelId: '', reasoning: null } });
  useUiStore.setState({ agentEditor: null });
});

afterEach(() => cleanup());

describe('AgentBuilderDialog — Clesson surfaces', () => {
  it('renders the dialog with a framed header, info hint and primary loading CTA', () => {
    render(<AgentBuilderDialog open onOpenChange={vi.fn()} />);

    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('ui-card');
    const title = screen.getByRole('heading', { name: 'Criar agente com IA' });
    expect(title.closest('.border-b')).not.toBeNull();

    const hint = screen
      .getByText('Usa o modelo selecionado no composer. Você poderá ajustar tudo antes de salvar.')
      .closest('.ui-info-card');
    expect(hint).toBeTruthy();
    expect(dialog.querySelector('.agent-frame')).toBeNull();

    const submit = screen.getByRole('button', { name: 'Montar agente' });
    expect(submit.className).toContain('ui-btn-primary');
    expect(submit.hasAttribute('disabled')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /Um revisor de código rigoroso/ }));
    expect((screen.getByLabelText('Descrição do agente') as HTMLTextAreaElement).value).toContain(
      'revisor de código rigoroso',
    );
    expect(submit.hasAttribute('disabled')).toBe(false);
  });
});
