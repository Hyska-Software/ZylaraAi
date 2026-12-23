// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DiffStat } from './diff-stat';

afterEach(() => cleanup());

describe('DiffStat', () => {
  it('renders the canonical mono pill with added and removed counters', () => {
    render(<DiffStat added={1178} removed={142} />);

    const root = screen.getByText('+1178').parentElement as HTMLElement;
    expect(root.textContent).toBe('+1178 −142');
    expect(root.className).toContain('rounded-full');
    expect(root.className).toContain('bg-surface-hover/60');
    expect(root.className).toContain('font-mono');
    expect(root.className).toContain('text-[10px]');
    expect(root.className).toContain('tabular-nums');
    expect(screen.getByText('+1178').className).toContain('text-success');
    expect(screen.getByText('−142').className).toContain('text-danger');
  });

  it('formats counters and forwards title and className', () => {
    render(
      <DiffStat
        added={1234}
        removed={98}
        format={(value) => value.toLocaleString('pt-BR')}
        title="Linhas adicionadas e removidas"
        className="ml-auto"
      />,
    );

    expect(screen.getByText('+1.234')).toBeTruthy();
    expect(screen.getByText('−98')).toBeTruthy();
    const root = screen.getByTitle('Linhas adicionadas e removidas');
    expect(root.className).toContain('ml-auto');
    expect(root.textContent).toBe('+1.234 −98');
  });

  it('marks the visual counters decorative when an accessible label is given', () => {
    const { container } = render(
      <DiffStat added={2} removed={1} ariaLabel="2 linhas adicionadas, 1 removida" />,
    );

    const root = container.querySelector(
      '[aria-label="2 linhas adicionadas, 1 removida"]',
    ) as HTMLElement;
    expect(root).toBeTruthy();
    expect(root.textContent).toBe('+2 −1');
    expect(root.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2);
  });
});
