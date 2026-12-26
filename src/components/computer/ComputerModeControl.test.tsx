// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

import { ComputerModeControl } from './ComputerModeControl';

function baseProps() {
  return {
    mode: 'ask' as const,
    explicit: false,
    available: true,
    canInteract: true,
    disabledReason: null,
    autoDisabledReason: null,
    onModeChange: vi.fn().mockResolvedValue(undefined),
  };
}

afterEach(cleanup);

describe('ComputerModeControl', () => {
  it('renders the three modes as a radiogroup and marks the current mode', () => {
    render(<ComputerModeControl {...baseProps()} />);

    const group = screen.getByRole('radiogroup', { name: 'Modo do computador' });
    expect(within(group).getAllByRole('radio')).toHaveLength(3);
    expect(within(group).getByRole('radio', { name: 'Perguntar a cada ação' }).getAttribute('aria-checked')).toBe('true');
    expect(within(group).getByRole('radio', { name: 'Observar' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('Herdado')).toBeTruthy();
  });

  it('changes to Observe immediately without confirmation', async () => {
    const props = baseProps();
    render(<ComputerModeControl {...props} />);

    fireEvent.click(screen.getByRole('radio', { name: 'Observar' }));
    await waitFor(() => expect(props.onModeChange).toHaveBeenCalledWith('observe'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('requires explicit confirmation before enabling Automatic', async () => {
    const props = baseProps();
    render(<ComputerModeControl {...props} />);

    fireEvent.click(screen.getByRole('radio', { name: 'Automático' }));
    expect(props.onModeChange).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Ativar controle automático do computador?')).toBeTruthy();
    expect(within(dialog).getByText(/sem pedir aprovação a cada ação/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(props.onModeChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('radio', { name: 'Automático' }));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Ativar automático' }),
    );
    await waitFor(() => expect(props.onModeChange).toHaveBeenCalledWith('auto'));
  });

  it('disables input modes without interaction capability but keeps Observe available', () => {
    render(<ComputerModeControl {...baseProps()} canInteract={false} />);

    expect((screen.getByRole('radio', { name: 'Observar' }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('radio', { name: 'Perguntar a cada ação' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('radio', { name: 'Automático' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText(/Ative o controle de computador ou navegador/).length).toBeGreaterThan(0);
  });

  it('shows the read-only reason and disables Automatic only', () => {
    render(
      <ComputerModeControl
        {...baseProps()}
        autoDisabledReason="O modo de permissão somente leitura não permite controle automático do computador."
      />,
    );

    expect((screen.getByRole('radio', { name: 'Observar' }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('radio', { name: 'Perguntar a cada ação' }) as HTMLButtonElement).disabled).toBe(false);
    const auto = screen.getByRole('radio', { name: 'Automático' }) as HTMLButtonElement;
    expect(auto.disabled).toBe(true);
    expect(auto.textContent).toContain('somente leitura');
  });

  it('disables every option with an explicit availability reason', () => {
    render(
      <ComputerModeControl
        {...baseProps()}
        available={false}
        disabledReason="Abra uma conversa para escolher como o agente pode usar o computador."
      />,
    );

    for (const radio of screen.getAllByRole('radio') as HTMLButtonElement[]) {
      expect(radio.disabled).toBe(true);
    }
    expect(screen.getAllByText(/Abra uma conversa/).length).toBeGreaterThan(0);
  });
});
