// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import type { Artifact } from '@/lib/types';
import { useUiStore } from '@/lib/store';
import { AgentBubbleContent } from './AgentBubbleContent';

function artifact(overrides: Partial<Artifact> = {}): Artifact {
  return {
    id: 'art-1',
    conversationId: 'conv-1',
    messageId: 'msg-1',
    name: 'relatorio.md',
    mimeType: 'text/markdown',
    kind: 'markdown',
    language: 'markdown',
    size: 1024,
    createdAt: 1,
    ...overrides,
  };
}

beforeEach(() => {
  useUiStore.setState({ layoutMode: 'agent' });
});

afterEach(() => {
  cleanup();
  useUiStore.setState({ layoutMode: 'chat' });
});

describe('AgentBubbleContent', () => {
  it('renders Markdown inside a bounded agent bubble and keeps progress updates as separate bubbles', () => {
    const { container } = render(
      <AgentBubbleContent
        narration={['Vou revisar os dados.']}
        progressUpdates={[{ id: 'p-1', text: '**Etapa 1** concluída.' }]}
        content={'**Pronto.**\n\nResposta final com [link](https://example.com).'}
      />,
    );
    const bubbles = [...container.querySelectorAll('[data-agent-bubble-kind]')];
    expect(bubbles.map((bubble) => bubble.getAttribute('data-agent-bubble-kind'))).toEqual([
      'narration',
      'progress',
      'answer',
    ]);
    for (const bubble of bubbles) {
      expect(bubble.className).toContain('ui-agent-message-bubble');
      expect(bubble.className).toContain('max-w-[80%]');
    }
    expect(container.querySelector('[data-agent-bubble-kind="answer"] strong')?.textContent).toBe(
      'Pronto.',
    );
    expect(container.querySelector('[data-agent-bubble-kind="progress"] strong')?.textContent).toBe(
      'Etapa 1',
    );
    expect(container.textContent).not.toContain('**Pronto.**');
    expect(container.querySelector('[data-agent-bubble-kind="answer"] a')?.textContent).toBe('link');
    expect(container.querySelector('[data-agent-bubble-kind="answer"]')?.textContent).toContain(
      'Resposta final com link.',
    );
  });

  it('renders a top-level ui fence as a standalone GenUI card outside the text bubble', () => {
    const source = [
      'Tarefa criada.',
      '',
      '```ui',
      '{"components":[{"type":"agentActionCard","props":{"eyebrow":"Tarefa programada","title":"Alerta vermelho do INMET","description":"Avisa quando houver alerta.","icon":"calendar"},"children":[{"type":"actions","props":{"items":[{"label":"Ver tarefa programada","prompt":"Mostre a tarefa."}]}}]}]}',
      '```',
    ].join('\n');
    const { container } = render(<AgentBubbleContent content={source} />);

    expect(screen.getByText('Tarefa criada.').closest('[data-agent-bubble-kind="answer"]')).toBeTruthy();
    const card = container.querySelector('[data-agent-ui-card="true"]');
    expect(card).toBeTruthy();
    expect(card?.querySelector('[data-agent-bubble-kind]')).toBeNull();
    expect(card?.textContent).toContain('Alerta vermelho do INMET');
    expect(card?.textContent).toContain('Tarefa programada');
  });

  it('renders real artifacts as attachment cards below the answer bubble', () => {
    const { container } = render(
      <AgentBubbleContent content="Segue o arquivo." artifacts={[artifact()]} />,
    );
    expect(screen.getByText('Segue o arquivo.')).toBeTruthy();
    expect(screen.getByText('relatorio.md')).toBeTruthy();
    expect(container.querySelector('[data-agent-attachment="true"]')).toBeTruthy();
    expect(
      container.querySelector('[data-agent-attachment="true"]')?.closest('[data-agent-bubble-kind]'),
    ).toBeNull();
  });

  it('returns nothing when there is no content, update or artifact', () => {
    const { container } = render(<AgentBubbleContent content="   " />);
    expect(container.firstChild).toBeNull();
  });
});
