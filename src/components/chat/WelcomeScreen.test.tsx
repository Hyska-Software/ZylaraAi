// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { WelcomeScreen } from './WelcomeScreen';

afterEach(() => cleanup());

describe('WelcomeScreen', () => {
  it('menciona OpenAI e o uso do plano ChatGPT na copy (não só OpenCode)', () => {
    render(<WelcomeScreen />);

    expect(screen.getByRole('heading', { name: 'Como posso ajudar?' })).toBeTruthy();
    const copy = screen.getByText(/modelos OpenCode e OpenAI/);
    expect(copy.textContent).toMatch(/plano ChatGPT/i);
    expect(screen.queryByText(/OpenCode Go e Zen/)).toBeNull();
  });

  it('mantém as sugestões e o rodapé de atalhos', () => {
    render(<WelcomeScreen />);

    expect(screen.getByRole('button', { name: /Pesquisar na web/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Analisar documento/ })).toBeTruthy();
    expect(screen.getByText('Comandos')).toBeTruthy();
    expect(screen.getByText('Enviar')).toBeTruthy();
  });

  it('agrupa as sugestões em uma seção rotulada e preenche o composer ao clicar', () => {
    const received: string[] = [];
    const listener = (event: Event) => {
      received.push((event as CustomEvent<string>).detail);
    };
    window.addEventListener('zylara:suggest', listener);
    try {
      render(<WelcomeScreen />);

      expect(screen.getByRole('heading', { name: 'Sugestões' })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /Analisar documento/ }));
      expect(received).toEqual([
        'Analise o documento em anexo e faça um resumo com os pontos principais.',
      ]);
    } finally {
      window.removeEventListener('zylara:suggest', listener);
    }
  });

  it('mantém apenas o grid decorativo no fundo, sem camadas de glow', () => {
    const { container } = render(<WelcomeScreen />);

    const grid = container.querySelector('.agent-grid');
    expect(grid?.closest('[aria-hidden="true"]')).toBeTruthy();
    expect(container.querySelector('.agent-ambient')).toBeNull();
    expect(container.querySelector('.agent-blob')).toBeNull();
    expect(container.querySelector('.agent-halo')).toBeNull();
  });
});
