// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { GenUISpec } from '@/lib/genui';
import { useUiStore } from '@/lib/store';
import { GenUIBlock } from '../GenUIBlock';
import { GenUIRenderer } from '../GenUIRenderer';

const spec: GenUISpec = {
  components: [
    {
      type: 'card',
      props: { title: 'Painel dos agentes' },
      children: [
    { type: 'taskCard', props: { title: 'Revisar relatório', status: 'review', owner: 'Revisor' } },
    {
      type: 'taskBoard',
      props: { items: [{ title: 'Publicar notas', status: 'queued', owner: 'Escritor' }] },
    },
    { type: 'handoffCard', props: { from: 'Líder', to: 'Revisor', status: 'pending' } },
    { type: 'agentMessage', props: { from: 'Revisor', content: 'Dois erros encontrados' } },
    { type: 'routineCard', props: { title: 'Resumo diário', schedule: 'daily', lastStatus: 'ok' } },
    {
      type: 'routineRuns',
      props: { runs: [{ at: '09:00', status: 'ok' }, { at: 'ontem', status: 'error' }] },
    },
    { type: 'appCall', props: { app: 'Gmail', tool: 'SEARCH', status: 'done' } },
    { type: 'teamPulse', props: { agents: [{ name: 'Líder', status: 'running' }, { name: 'Revisor' }] } },
      ],
    },
  ],
};

afterEach(() => {
  cleanup();
  useUiStore.setState({ layoutMode: 'chat' });
});

describe('GenUI exclusivo do layout de Agentes', () => {
  it('renderiza os oito componentes quando o layout ativo é Agentes', () => {
    useUiStore.setState({ layoutMode: 'agent' });
    render(<GenUIBlock source={JSON.stringify(spec)} />);
    expect(screen.getAllByText('Revisar relatório').length).toBeGreaterThan(0);
    expect(screen.getByText('Publicar notas')).toBeTruthy();
    expect(screen.getByText('Dois erros encontrados')).toBeTruthy();
    expect(screen.getByText('Resumo diário')).toBeTruthy();
    expect(screen.getByText('Gmail')).toBeTruthy();
    expect(screen.getAllByText('Líder').length).toBeGreaterThan(0);
  });

  it('degrada para código com diagnóstico fora do layout de Agentes', () => {
    useUiStore.setState({ layoutMode: 'code' });
    render(<GenUIBlock source={JSON.stringify(spec)} />);
    expect(screen.getAllByText(/ui\.surface-unavailable/).length).toBeGreaterThan(0);
    expect(screen.queryByText('Dois erros encontrados')).toBeNull();
  });

  it('barra componentes de Agentes mesmo em um spec construído fora do parser', () => {
    const direct: GenUISpec = {
      components: [{ type: 'appCall', props: { app: 'Gmail', status: 'done' } }],
    };
    render(<GenUIRenderer spec={direct} surface="chat" />);
    expect(screen.getByText(/só funciona no layout de Agentes/)).toBeTruthy();
    expect(screen.queryByText('Gmail')).toBeNull();
  });
});
