// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { AgentProgressFeed } from './AgentProgressFeed';

afterEach(cleanup);

describe('AgentProgressFeed', () => {
  it('não renderiza nada sem atualizações', () => {
    const { container } = render(<AgentProgressFeed updates={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('mostra as atualizações em ordem como texto plano acessível', () => {
    render(
      <AgentProgressFeed
        updates={[
          { id: 'u1', text: 'Vou verificar os testes.' },
          { id: 'u2', text: '<b>Não</b> é HTML; é texto.' },
        ]}
      />,
    );

    const list = screen.getByRole('list', { name: 'Atualizações de progresso do agente' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Vou verificar os testes.');
    expect(items[1].textContent).toContain('<b>Não</b> é HTML; é texto.');
    expect(list.querySelector('b')).toBeNull();
    expect(items[0].querySelector('svg')).toBeTruthy();
  });
});
