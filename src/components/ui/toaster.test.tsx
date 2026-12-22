// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { toast } from 'sonner';

import { AppToaster } from './toaster';

afterEach(() => {
  act(() => {
    toast.dismiss();
  });
  cleanup();
});

describe('AppToaster', () => {
  it('aplica o tema resolvido e a classe do design system no toaster', async () => {
    const { container } = render(<AppToaster theme="dark" dismissLabel="Fechar notificação" />);
    act(() => {
      toast.success('Agente criado');
    });

    await screen.findByText('Agente criado');
    const toaster = container.querySelector<HTMLElement>('[data-sonner-toaster]');
    expect(toaster?.className).toContain('zylara-toaster');
    expect(toaster?.getAttribute('data-sonner-theme')).toBe('dark');
  });

  it('usa ícones Lucide decorativos, ação e fechamento acessível', async () => {
    const onUndo = vi.fn();
    const { container } = render(<AppToaster theme="light" dismissLabel="Fechar notificação" />);
    act(() => {
      toast.success('Agente arquivado', {
        description: 'Irineu',
        action: { label: 'Desfazer', onClick: onUndo },
      });
    });

    expect(await screen.findByText('Agente arquivado')).toBeTruthy();
    const toastElement = container.querySelector<HTMLElement>('[data-sonner-toast]');
    expect(toastElement?.getAttribute('data-type')).toBe('success');
    expect(toastElement?.getAttribute('data-styled')).toBe('true');

    const icon = toastElement?.querySelector('[data-icon] svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.getAttribute('stroke-width')).toBe('1.75');
    expect(icon?.getAttribute('class')).toContain('size-4');

    const close = screen.getByRole('button', { name: 'Fechar notificação' });
    const closeIcon = close.querySelector('svg');
    expect(closeIcon?.getAttribute('aria-hidden')).toBe('true');
    expect(closeIcon?.getAttribute('stroke-width')).toBe('1.75');

    const action = within(toastElement as HTMLElement).getByRole('button', { name: 'Desfazer' });
    expect(action.getAttribute('data-action')).not.toBeNull();
    fireEvent.click(action);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('mapeia ícones Lucide para todos os tipos de toast', async () => {
    const { container } = render(<AppToaster theme="dark" dismissLabel="Fechar notificação" />);
    act(() => {
      toast.success('Sucesso');
      toast.error('Falha');
      toast.warning('Atenção');
      toast.info('Informação');
      toast.loading('Carregando');
    });

    await screen.findByText('Sucesso');
    for (const type of ['success', 'error', 'warning', 'info', 'loading'] as const) {
      const element = container.querySelector<HTMLElement>(
        `[data-sonner-toast][data-type='${type}']`,
      );
      expect(element, type).not.toBeNull();
      const svg = element?.querySelector('[data-icon] svg');
      expect(svg?.getAttribute('aria-hidden'), type).toBe('true');
      expect(svg?.getAttribute('stroke-width'), type).toBe('1.75');
    }

    const loadingIcon = container.querySelector("[data-type='loading'] [data-icon] svg");
    expect(loadingIcon?.getAttribute('class')).toContain('animate-spin');
    expect(loadingIcon?.getAttribute('class')).toContain('motion-reduce:animate-none');
  });
});
