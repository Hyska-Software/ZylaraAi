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

    const fill = container.querySelector('.ui-thinking-fill') as HTMLElement;
    const thumb = container.querySelector('.z-10') as HTMLElement;
    expect(fill.style.backgroundColor).toBe('var(--danger)');
    // The fill stops at the thumb center (100% minus half a thumb at the end).
    expect(fill.style.width).toBe('calc(100% - 7px)');
    expect(thumb.style.left).toBe('100%');
    expect(thumb.style.transform).toContain('translate(-100%');
  });

  it('centers the thumb on the fill edge at intermediate stops', () => {
    const { container } = render(
      <ThinkingLevelSlider
        model={model}
        value={{ mode: 'effort', effort: 'high' }}
        onSelect={vi.fn()}
      />,
    );

    // Off + low/medium/high/max: "high" is stop 3 of 4 (75% of the free travel).
    // Fill width = 75% × track + (half thumb − 75% × thumb) = 75% − 3.5px,
    // which is exactly the thumb center (left 75% + 7px − 75% × 14px).
    const fill = container.querySelector('.ui-thinking-fill') as HTMLElement;
    const thumb = container.querySelector('.z-10') as HTMLElement;
    expect(thumb.style.left).toBe('75%');
    expect(thumb.style.transform).toContain('translate(-75%');
    expect(fill.style.width).toBe('calc(75% - 3.5px)');
  });

  it('uses the reference header layout and a chunky dotted track', () => {
    const { container } = render(
      <ThinkingLevelSlider model={model} value={medium} onSelect={vi.fn()} />,
    );

    const label = screen.getByText('Raciocínio');
    const modelName = screen.getByText('Level Test');
    const value = screen.getByText('Médio');
    const header = label.parentElement?.parentElement?.parentElement;

    expect(header?.className).toContain('justify-between');
    expect(header?.contains(value)).toBe(true);
    expect(header?.className).not.toContain('text-center');
    expect(label.className).toContain('text-foreground-muted');
    expect(modelName.className).toContain('text-foreground-subtle');
    expect(value.className).toContain('text-foreground');

    const track = container.querySelector('.ui-thinking-track') as HTMLElement;
    expect(track.className).toContain('h-8');
    expect(track.className).toContain('rounded-xl');
    expect(track.className).toContain('overflow-hidden');

    const fill = container.querySelector('.ui-thinking-fill') as HTMLElement;
    expect(fill.style.backgroundColor).toBe('var(--accent)');
    // Mid-scale: the fill ends at the thumb center, i.e. the 50% stop.
    expect(fill.style.width).toBe('calc(50% + 0px)');
    expect(fill.querySelector('.ui-thinking-pattern')).toBeTruthy();

    const thumb = container.querySelector('.z-10') as HTMLElement;
    expect(thumb.className).toContain('h-6');
    expect(thumb.className).toContain('w-3.5');
    expect(thumb.className).toContain('rounded-md');
    expect(thumb.className).toContain('bg-foreground');
    expect(thumb.style.left).toBe('50%');
    expect(thumb.style.transform).toContain('translate(-50%');

    const slider = screen.getByRole('slider', { name: 'Nível de pensamento' });
    expect(slider.className).toContain('inset-0');
    expect(slider.className).toContain('z-20');
    expect(slider.className).toContain('opacity-0');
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

    const fill = container.querySelector('.ui-thinking-fill') as HTMLElement;
    expect(fill.className).toContain('transition-[width,background-color]');
    expect(fill.className).toContain('motion-reduce:transition-none');
    expect(fill.querySelector('.ui-thinking-pattern')).toBeTruthy();

    const thumb = container.querySelector('.z-10') as HTMLElement;
    expect(thumb.className).toContain('transition-[left,transform,box-shadow]');
    expect(thumb.className).toContain('motion-reduce:transition-none');

    const ticks = container.querySelectorAll('.ui-thinking-tick');
    expect(ticks).toHaveLength(5);
    expect(container.querySelectorAll('.ui-thinking-tick.opacity-100')).toHaveLength(2);
    expect(ticks[0].className).toContain('opacity-0');
    expect(ticks[4].className).toContain('opacity-100');
    expect(ticks[0].className).toContain('transition-opacity');
    expect(ticks[0].className).toContain('motion-reduce:transition-none');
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
