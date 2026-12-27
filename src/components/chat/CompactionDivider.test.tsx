// @vitest-environment jsdom
/**
 * Divisor de compactação: colocação pura das marcas no transcript e
 * apresentação acessível dos estados ativo/sucesso/falha.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ChatMessage, CompactionMark } from '@/lib/types';
import { CompactionDivider, placeCompactionMarks } from './CompactionDivider';

function message(id: string, role: ChatMessage['role'] = 'user'): ChatMessage {
  return {
    id,
    conversationId: 'conv-1',
    role,
    content: `Mensagem ${id}`,
    status: 'complete',
    toolCalls: [],
    citations: [],
    attachments: [],
    createdAt: 1,
  };
}

function mark(overrides: Partial<CompactionMark> = {}): CompactionMark {
  return {
    id: 'compaction-1',
    messages: 2,
    tokensFreed: 3_400,
    method: 'local',
    afterMessageId: 'u2',
    createdAt: 10,
    ...overrides,
  };
}

afterEach(cleanup);

describe('placeCompactionMarks — colocação no transcript', () => {
  const messages = [
    message('u1'),
    message('a1', 'assistant'),
    message('u2'),
    message('a2', 'assistant'),
  ];

  it('ancora pelo afterMessageId quando a mensagem existe', () => {
    const placed = placeCompactionMarks(messages, [mark()]);
    expect(placed.get('u2')?.map((entry) => entry.id)).toEqual(['compaction-1']);
    expect(placed.get('a1')).toBeUndefined();
  });

  it('evento legado sem âncora cai para o ordinal de mensagens cobertas', () => {
    const placed = placeCompactionMarks(messages, [
      mark({ afterMessageId: null, messages: 2 }),
    ]);
    expect(placed.get('a1')?.map((entry) => entry.id)).toEqual(['compaction-1']);
  });

  it('ignora âncora removida, contagem fora do transcript e marcas inválidas', () => {
    const placed = placeCompactionMarks(messages, [
      mark({ id: 'compaction-1', afterMessageId: 'apagada' }),
      mark({ id: 'compaction-2', afterMessageId: null, messages: 99 }),
      mark({ id: 'compaction-3', afterMessageId: 'u1', messages: 0 }),
      mark({ id: 'compaction-4', afterMessageId: 'u2' }),
      mark({ id: 'compaction-4', afterMessageId: 'u1' }),
    ]);
    expect([...placed.keys()]).toEqual(['u2']);
    expect(placed.get('u2')?.map((entry) => entry.id)).toEqual(['compaction-4']);
  });

  it('ordena marcas da mesma âncora por createdAt e id numérico', () => {
    const placed = placeCompactionMarks(messages, [
      mark({ id: 'compaction-10', afterMessageId: 'u2', createdAt: 20 }),
      mark({ id: 'compaction-2', afterMessageId: 'u2', createdAt: 20 }),
      mark({ id: 'compaction-3', afterMessageId: 'u2', createdAt: 10 }),
    ]);
    expect(placed.get('u2')?.map((entry) => entry.id)).toEqual([
      'compaction-3',
      'compaction-2',
      'compaction-10',
    ]);
  });

  it('sem marcas ou sem mensagens devolve mapa vazio', () => {
    expect(placeCompactionMarks(messages, undefined).size).toBe(0);
    expect(placeCompactionMarks([], [mark()]).size).toBe(0);
  });
});

describe('CompactionDivider — apresentação', () => {
  it('sucesso mostra divisor, métricas, método e rótulo ARIA completo', () => {
    const { container } = render(<CompactionDivider state="done" mark={mark({ messages: 12 })} />);

    const divider = screen.getByRole('separator', {
      name: 'Contexto compactado — 12 mensagens resumidas · ~3.4K tokens liberados · Resumo local',
    });
    expect(divider.getAttribute('title')).toContain('12 mensagens resumidas');
    expect(divider.textContent).toContain('Contexto compactado');
    expect(divider.textContent).toContain('12 mensagens resumidas');
    expect(divider.textContent).toContain('~3.4K tokens liberados');
    expect(divider.textContent).toContain('Resumo local');
    expect(divider.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.textContent).not.toContain('Fallback');
  });

  it('sucesso singular sem tokens e sem método (legado) omite as partes ausentes', () => {
    render(
      <CompactionDivider
        state="done"
        mark={mark({ messages: 1, tokensFreed: 0, method: undefined })}
      />,
    );

    const divider = screen.getByRole('separator', {
      name: 'Contexto compactado — 1 mensagem resumida',
    });
    expect(divider.textContent).not.toContain('tokens liberados');
    expect(divider.textContent).not.toContain('Resumo local');
    expect(divider.textContent).not.toContain('Compactação do provedor');
  });

  it('sucesso com lane nativa e fallback explica o método e o fallback visivelmente', () => {
    render(
      <CompactionDivider
        state="done"
        mark={mark({
          method: 'anthropic',
          fallbackFrom: 'openai-responses',
          tokensFreed: 30_000,
        })}
      />,
    );

    const divider = screen.getByRole('separator', {
      name: /Contexto compactado — 2 mensagens resumidas · ~30K tokens liberados · Compactação do provedor · Fallback local após falha do provedor/,
    });
    expect(divider.textContent).toContain('Compactação do provedor');
    expect(divider.textContent).toContain('Fallback local após falha do provedor');
  });

  it('sucesso sem marca não renderiza nada', () => {
    const { container } = render(<CompactionDivider state="done" />);
    expect(container.firstChild).toBeNull();
  });

  it('ativo usa status, aria-busy, spinner e dica sem virar separator', () => {
    render(<CompactionDivider state="active" />);

    const status = screen.getByRole('status', { name: 'Compactando contexto' });
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toContain('Compactando contexto…');
    expect(status.textContent).toContain('Resumindo mensagens antigas para liberar espaço');
    expect(status.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('falha usa status com a mensagem e mantém a dica de continuidade', () => {
    render(<CompactionDivider state="failed" message="  provedor indisponível  " />);

    const status = screen.getByRole('status', {
      name: 'Falha ao compactar o contexto: provedor indisponível',
    });
    expect(status.getAttribute('title')).toBe('provedor indisponível');
    expect(status.textContent).toContain('Falha ao compactar o contexto');
    expect(status.textContent).toContain('provedor indisponível');
    expect(status.textContent).toContain('O agente continua com o histórico completo');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('falha sem mensagem usa o rótulo padrão', () => {
    render(<CompactionDivider state="failed" message={null} />);

    const status = screen.getByRole('status', { name: 'Falha ao compactar o contexto' });
    expect(status.textContent).toContain('Falha ao compactar o contexto');
    expect(status.textContent).toContain('O agente continua com o histórico completo');
  });

  it('falha sem turno ativo avisa que o histórico não mudou', () => {
    render(<CompactionDivider state="failed" message="nada a compactar" turnActive={false} />);

    const status = screen.getByRole('status', {
      name: 'Falha ao compactar o contexto: nada a compactar',
    });
    expect(status.textContent).toContain('nada a compactar');
    expect(status.textContent).toContain('O histórico não foi alterado');
    expect(status.textContent).not.toContain('O agente continua com o histórico completo');
  });
});
