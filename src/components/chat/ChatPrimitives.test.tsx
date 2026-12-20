// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { Brain } from 'lucide-react';

import { useAppStore } from '@/lib/store';
import {
  ChatActionDock,
  ChatIconTile,
  TranscriptDivider,
  TypingDots,
} from './ChatPrimitives';

function setReducedMotion(value: boolean): void {
  useAppStore.setState((state) => ({
    settings: { ...state.settings, reduceMotion: value },
  }));
}

afterEach(() => {
  cleanup();
  setReducedMotion(false);
});

describe('ChatIconTile', () => {
  it('renders a tonal tile and hides decorative glyphs from assistive tech', () => {
    const { container } = render(
      <ChatIconTile tone="accent" size="md">
        <Brain aria-hidden />
      </ChatIconTile>,
    );
    const tile = container.firstElementChild as HTMLElement;
    expect(tile.getAttribute('aria-hidden')).toBe('true');
    expect(tile.className).toContain('size-8');
    expect(tile.className).toContain('bg-accent-soft');
    expect(tile.className).toContain('ring-accent/25');
  });

  it('keeps meaningful media exposed when decorative is false', () => {
    render(
      <ChatIconTile decorative={false}>
        <img alt="Gmail" src="https://example.test/gmail.svg" />
      </ChatIconTile>,
    );
    const logo = screen.getByRole('img', { name: 'Gmail' });
    expect(logo.parentElement?.getAttribute('aria-hidden')).toBeNull();
  });
});

describe('TypingDots', () => {
  it('renders three decorative Clesson dots', () => {
    const { container } = render(<TypingDots />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.querySelectorAll('.ui-chat-typing-dot')).toHaveLength(3);
  });
});

describe('ChatActionDock', () => {
  it('keeps the action dock hidden until hover/focus with slide motion only when allowed', () => {
    setReducedMotion(false);
    const { container, unmount } = render(
      <ChatActionDock>
        <button type="button">Copiar</button>
      </ChatActionDock>,
    );
    const dock = container.firstElementChild as HTMLElement;
    expect(dock.getAttribute('data-chat-action-dock')).not.toBeNull();
    expect(dock.className).toContain('ui-chat-action-dock');
    expect(dock.className).toContain('translate-y-1');
    expect(dock.className).toContain('group-hover/message:translate-y-0');
    unmount();

    setReducedMotion(true);
    const reduced = render(
      <ChatActionDock align="end">
        <button type="button">Copiar</button>
      </ChatActionDock>,
    );
    const reducedDock = reduced.container.firstElementChild as HTMLElement;
    expect(reducedDock.className).toContain('self-end');
    expect(reducedDock.className).not.toContain('translate');
  });
});

describe('TranscriptDivider', () => {
  it('renders fading lines and a tonal capsule as an accessible separator', () => {
    const { container } = render(
      <TranscriptDivider
        icon={Brain}
        tone="accent"
        ariaLabel="Evento do transcript"
        title="Evento do transcript · detalhes"
      >
        <span>Evento do transcript</span>
      </TranscriptDivider>,
    );

    const separator = screen.getByRole('separator', { name: 'Evento do transcript' });
    expect(separator.getAttribute('title')).toBe('Evento do transcript · detalhes');
    expect(separator.textContent).toContain('Evento do transcript');
    expect(separator.querySelectorAll('.ui-chat-divider-line')).toHaveLength(2);
    const capsule = container.querySelector('.ui-chat-divider-capsule') as HTMLElement;
    expect(capsule.getAttribute('data-tone')).toBe('accent');
    expect(separator.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('renders a decorative spinner and status attributes while busy', () => {
    render(
      <TranscriptDivider
        icon={Brain}
        busy
        role="status"
        ariaLive="polite"
        ariaBusy
        ariaLabel="Compactando contexto"
      >
        <span>Compactando contexto…</span>
      </TranscriptDivider>,
    );

    const status = screen.getByRole('status', { name: 'Compactando contexto' });
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByRole('separator')).toBeNull();
  });
});
