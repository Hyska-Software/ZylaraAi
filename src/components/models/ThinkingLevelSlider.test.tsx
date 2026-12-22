// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { thinkingOptions, type ThinkingOption } from '@/lib/modelMenu';
import type { ModelInfo, ReasoningSelection } from '@/lib/types';
import { ThinkingLevelSlider, reasoningLevelColor } from './ThinkingLevelSlider';

afterEach(() => cleanup());

const model: ModelInfo = {
  id: 'level-test',
  name: 'Level Test',
  family: 'test',
  protocols: ['openai-chat'],
  reasoning: true,
  reasoningOptions: [
    { type: 'toggle' },
    { type: 'effort', values: ['low', 'medium', 'high', 'max'] },
  ],
  attachment: false,
  modalities: { input: ['text'], output: ['text'] },
  contextWindow: 8_192,
  maxOutput: 1_024,
  openWeights: false,
  tags: [],
  status: 'stable',
};

const medium: ReasoningSelection = { mode: 'effort', effort: 'medium' };

function optionFor(selection: ReasoningSelection, effort?: string): ThinkingOption {
  const id = effort ? `effort:${effort}` : 'off';
  const option = thinkingOptions(model, selection).find((entry) => entry.id === id);
  if (!option) throw new Error(`missing option ${id}`);
  return option;
}

describe('ThinkingLevelSlider', () => {
  it('previews while dragging and commits only on release', () => {
    const onSelect = vi.fn();
    const { container, rerender } = render(
      <ThinkingLevelSlider model={model} value={medium} onSelect={onSelect} />,
    );

    const slider = screen.getByRole('slider', { name: 'Nível de pensamento' });
    expect(slider).toHaveProperty('value', '2');
    expect(slider.getAttribute('aria-valuetext')).toBe('Médio');

    // Only the track carries the level color; the card and title keep their tokens.
    const track = container.querySelector('[data-level-color]');
    expect(track?.getAttribute('data-level-color')).toBe('var(--accent)');
    expect(container.firstElementChild?.getAttribute('style')).toBeNull();
    expect(screen.getByText('Médio').getAttribute('style')).toBeNull();
    expect(screen.getByText('Médio').className).toContain('text-foreground');

    fireEvent.change(slider, { target: { value: '4' } });
    expect(onSelect).not.toHaveBeenCalled();
    expect(slider.getAttribute('aria-valuetext')).toBe('Máximo');

    fireEvent.pointerUp(slider);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'effort:max' }));

    // The parent re-renders with the new selection; verify the new ramp color.
    rerender(
      <ThinkingLevelSlider
        model={model}
        value={{ mode: 'effort', effort: 'max' }}
        onSelect={onSelect}
      />,
    );
    expect(container.querySelector('[data-level-color]')?.getAttribute('data-level-color')).toBe(
      'var(--danger)',
    );
    expect(container.firstElementChild?.getAttribute('style')).toBeNull();
  });

  it('puts the focus ring on the card and animates level changes', () => {
    const { container } = render(
      <ThinkingLevelSlider model={model} value={medium} onSelect={vi.fn()} />,
    );

    const card = container.firstElementChild as HTMLElement;
    const track = container.querySelector('[data-level-color]') as HTMLElement;
    expect(card.className).toContain('bg-surface');
    expect(card.className).toContain('ring-1');
    expect(card.className).toContain('focus-within:ring-2');
    expect(card.className).toContain('focus-within:ring-accent/40');
    expect(card.className).toContain('focus-within:ring-offset-background');
    expect(track.className).not.toContain('focus-within:ring');

    const fill = track.firstElementChild?.firstElementChild as HTMLElement;
    expect(fill.className).toContain('transition-[width,background-color]');
    expect(fill.className).toContain('motion-reduce:transition-none');

    const thumb = container.querySelector('.z-10') as HTMLElement;
    expect(thumb.className).toContain('transition-[left,box-shadow]');
    expect(thumb.className).toContain('motion-reduce:transition-none');

    const dots = track.querySelectorAll('span[aria-hidden]');
    expect(dots.length).toBeGreaterThan(0);
    expect(dots[0].className).toContain('transition-colors');
  });

  it('resets to the model default', () => {
    const onSelect = vi.fn();
    render(
      <ThinkingLevelSlider
        model={model}
        value={{ mode: 'effort', effort: 'max' }}
        onSelect={onSelect}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Redefinir o nível/ }));

    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'effort:medium' }));
  });

  it('exposes the back action when provided', () => {
    const onBack = vi.fn();
    render(
      <ThinkingLevelSlider model={model} value={medium} onSelect={vi.fn()} onBack={onBack} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Voltar para a lista de modelos' }));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('maps every level to a distinct themed color', () => {
    const colors = ['low', 'medium', 'high', 'max'].map((effort) =>
      reasoningLevelColor(optionFor(medium, effort)),
    );
    expect(colors).toEqual([
      'var(--success)',
      'var(--accent)',
      'var(--warning)',
      'var(--danger)',
    ]);
    expect(new Set(colors).size).toBe(colors.length);
    expect(reasoningLevelColor(optionFor({ mode: 'off' }))).toBe('var(--border-strong)');
  });
});
