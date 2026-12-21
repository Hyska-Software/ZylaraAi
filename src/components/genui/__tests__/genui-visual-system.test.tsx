// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { GenUISpec } from '@/lib/genui';
import { GenUIRenderer } from '../GenUIRenderer';
import { testRunTone } from '../genuiTone';
import { cardRole, numericColumns } from '../genuiVariants';

afterEach(() => {
  cleanup();
});

const statSpec: GenUISpec = {
  components: [
    {
      type: 'card',
      props: { title: 'Painel' },
      children: [{ type: 'stat', props: { label: 'Receita', value: 'R$ 10', trend: 'up' } }],
    },
  ],
};

describe('GenUI — sistema visual e variações inteligentes', () => {
  it('deriva papel do card, colunas numéricas e tom de testRun dos dados', () => {
    expect(
      cardRole({
        type: 'card',
        children: [{ type: 'grid', children: [{ type: 'stat' }, { type: 'stat' }] }],
      }),
    ).toBe('kpi');
    expect(cardRole({ type: 'card', children: [{ type: 'chart' }] })).toBe('data');
    expect(cardRole({ type: 'card', children: [{ type: 'actions' }] })).toBe('actionable');
    expect(cardRole({ type: 'card', children: [{ type: 'taskCard' }] })).toBe('agent');
    expect(cardRole({ type: 'card', children: [{ type: 'text' }] })).toBe('default');

    expect(numericColumns([['Direto', 'R$ 6,2 mi'], ['Parceiro', 'R$ 3,1 mi']], 2)).toEqual([false, true]);
    expect(testRunTone(3, 0)).toBe('success');
    expect(testRunTone(3, 1)).toBe('danger');
  });

  it('expõe o perfil de superfície chat/code/agent na raiz do renderer', () => {
    const view = render(<GenUIRenderer spec={statSpec} surface="chat" />);
    const root = () => view.container.querySelector('.genui-root');
    expect(root()?.getAttribute('data-genui-surface')).toBe('chat');
    view.rerender(<GenUIRenderer spec={statSpec} surface="code" />);
    expect(root()?.getAttribute('data-genui-surface')).toBe('code');
    view.rerender(<GenUIRenderer spec={statSpec} surface="agent" />);
    expect(root()?.getAttribute('data-genui-surface')).toBe('agent');
  });

  it('marca papel, variante e presença de ações no card', () => {
    render(
      <GenUIRenderer
        surface="chat"
        spec={{
          components: [
            {
              type: 'card',
              props: { title: 'Resumo', variant: 'accent' },
              children: [
                {
                  type: 'grid',
                  props: { columns: 2 },
                  children: [
                    { type: 'stat', props: { label: 'Receita', value: 'R$ 10' } },
                    { type: 'stat', props: { label: 'Churn', value: '2%' } },
                  ],
                },
                {
                  type: 'actions',
                  props: { items: [{ label: 'Ver detalhes', prompt: 'Detalhe o resultado' }] },
                },
              ],
            },
          ],
        }}
      />,
    );

    const card = document.querySelector('.genui-card');
    expect(card?.getAttribute('data-genui-role')).toBe('kpi');
    expect(card?.getAttribute('data-variant')).toBe('accent');
    expect(card?.getAttribute('data-genui-actions')).toBe('true');
    expect(card?.className).toContain('genui-reveal');
  });

  it('destaca comparação recomendada, tom de testRun e tabela numérica', () => {
    render(
      <GenUIRenderer
        surface="code"
        spec={{
          components: [
            {
              type: 'section',
              props: { title: 'Avaliação' },
              children: [
                {
                  type: 'comparison',
                  props: {
                    title: 'Opções',
                    items: [
                      { name: 'Plano A', recommended: true },
                      { name: 'Plano B' },
                    ],
                  },
                },
                { type: 'testRun', props: { passed: 3, failed: 1, failures: [{ name: 'teste x' }] } },
                {
                  type: 'table',
                  props: {
                    columns: ['Canal', 'Valor'],
                    rows: [
                      ['Direto', 'R$ 6,2 mi'],
                      ['Parceiro', 'R$ 3,1 mi'],
                    ],
                  },
                },
              ],
            },
          ],
        }}
      />,
    );

    const recommended = document.querySelector('[data-recommended="true"]');
    expect(recommended?.classList.contains('genui-card')).toBe(true);
    expect(recommended?.getAttribute('data-variant')).toBe('accent');

    const dangerCard = document.querySelector('.genui-card[data-tone="danger"]');
    expect(dangerCard).toBeTruthy();

    const table = screen.getByRole('table');
    const headers = within(table).getAllByRole('columnheader');
    expect(headers[1].className).toContain('text-right');
    expect(headers[0].className).not.toContain('text-right');
    const cells = within(table).getAllByRole('cell');
    expect(cells[1].className).toContain('tabular-nums');
  });

  it('aplica ganchos de animação nos gráficos e mantém o indicador deslizante das escolhas', () => {
    const { container } = render(
      <GenUIRenderer
        surface="chat"
        spec={{
          components: [
            {
              type: 'chart',
              props: {
                type: 'bar',
                title: 'Vendas',
                data: [
                  { label: 'A', value: 1 },
                  { label: 'B', value: 3 },
                ],
              },
            },
            {
              type: 'choices',
              props: {
                label: 'Prioridade',
                layout: 'segmented',
                submitLabel: 'Aplicar',
                options: [{ label: 'Alta' }, { label: 'Baixa' }],
              },
            },
          ],
        }}
      />,
    );

    const svg = screen.getByRole('img', { name: 'Vendas' });
    expect(svg.querySelectorAll('[data-genui-anim="grow-y"]').length).toBe(2);
    expect(svg.querySelector('linearGradient')).toBeTruthy();

    const indicator = container.querySelector('.genui-segmented-indicator');
    expect(indicator).toBeTruthy();
    const low = screen.getByRole('radio', { name: 'Baixa' });
    expect(low.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(low);
    expect(low.getAttribute('aria-checked')).toBe('true');
  });

  it('tabs usa o rail compacto com indicador deslizante e painel direcional', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <GenUIRenderer
        surface="chat"
        spec={{
          components: [
            {
              type: 'tabs',
              children: [
                {
                  type: 'stack',
                  props: { label: 'Visão geral' },
                  children: [{ type: 'text', props: { text: 'Painel A' } }],
                },
                {
                  type: 'stack',
                  props: { label: 'Detalhes' },
                  children: [{ type: 'text', props: { text: 'Painel B' } }],
                },
              ],
            },
          ],
        }}
      />,
    );

    expect(container.querySelector('.genui-tabs')).toBeTruthy();
    const list = screen.getByRole('tablist');
    expect(list.className).toContain('genui-tabs-list');
    expect(list.className).not.toContain('flex-wrap');
    expect(list.querySelector('.ui-tabs-indicator')).toBeTruthy();

    const first = screen.getByRole('tab', { name: 'Visão geral' });
    const second = screen.getByRole('tab', { name: 'Detalhes' });
    expect(first.className).toContain('genui-tab-trigger');
    expect(first.className).toContain('h-8');
    expect(first.getAttribute('aria-selected')).toBe('true');

    await user.click(second);
    expect(second.getAttribute('aria-selected')).toBe('true');
    const panel = await screen.findByRole('tabpanel');
    expect(panel.className).toContain('genui-tab-panel');
    expect(panel.getAttribute('data-tab-direction')).toBe('right');
  });
});
