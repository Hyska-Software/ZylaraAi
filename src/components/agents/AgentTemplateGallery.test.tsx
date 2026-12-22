// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { AgentTemplateGallery } from './AgentTemplateGallery';

afterEach(() => cleanup());

describe('AgentTemplateGallery — Clesson surfaces', () => {
  it('renders template cards on ui-card without legacy frames and reports the pick', () => {
    const onPick = vi.fn();
    render(<AgentTemplateGallery onPick={onPick} />);

    const card = screen.getByRole('button', { name: /^Pesquisador/ });
    expect(card.className).toContain('ui-card');
    expect(card.className).toContain('rounded-2xl');
    expect(card.className).toContain('bg-surface');
    expect(card.className).toContain('agent-reveal');
    expect(card.className).not.toContain('agent-frame');
    expect(card.getAttribute('aria-pressed')).toBe('false');
    expect(document.querySelector('.agent-frame')).toBeNull();

    fireEvent.click(card);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick.mock.calls[0][0].id).toBe('researcher');
  });

  it('marks the selected template with the accent wash and rail', () => {
    render(<AgentTemplateGallery onPick={vi.fn()} selectedId="researcher" />);

    const card = screen.getByRole('button', { name: /^Pesquisador/ });
    expect(card.getAttribute('aria-pressed')).toBe('true');
    expect(card.className).toContain('bg-accent-soft/30');
    expect(card.querySelector('[data-selected-rail]')).not.toBeNull();
    expect(card.className).not.toContain('ring-1');
  });
});
