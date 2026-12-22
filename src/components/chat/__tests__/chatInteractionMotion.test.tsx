// @vitest-environment jsdom
/**
 * Interaction motion on chat surfaces (DESIGN §11). The animations are
 * class-based, so these tests assert the classes themselves — including that
 * reduced motion removes every transform while keeping the color hover states.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { useAppStore } from '@/lib/store';
import type { ChatMessage } from '@/lib/types';
import { chatInteraction } from '../interactionMotion';
import { CitationChips } from '../CitationChips';
import { MessageItem } from '../MessageItem';
import { WelcomeScreen } from '../WelcomeScreen';

function setReducedMotion(value: boolean): void {
  useAppStore.setState((state) => ({
    settings: { ...state.settings, reduceMotion: value },
  }));
}

function userMessage(): ChatMessage {
  return {
    id: 'm-1',
    conversationId: 'conv-1',
    role: 'user',
    content: 'Olá',
    status: 'complete',
    toolCalls: [],
    citations: [],
    attachments: [],
    createdAt: 1,
  };
}

afterEach(() => {
  cleanup();
  setReducedMotion(false);
});

describe('chatInteraction', () => {
  it('includes hover and press transforms only when motion is allowed', () => {
    const allowed = chatInteraction(false, 'transition-colors duration-150');
    expect(allowed).toContain('hover:-translate-y-px');
    expect(allowed).toContain('active:translate-y-0');
    expect(allowed).toContain('duration-150');

    const pressed = chatInteraction(false, '', { press: true });
    expect(pressed).toContain('active:scale-[0.98]');

    const reduced = chatInteraction(true, 'transition-colors duration-150');
    expect(reduced).toBe('transition-colors duration-150');
    expect(reduced).not.toContain('translate');
    expect(reduced).not.toContain('scale');
  });
});

describe('chat interaction classes', () => {
  it('lifts the user bubble and slides the message actions when motion is allowed', () => {
    setReducedMotion(false);
    const { container } = render(<MessageItem message={userMessage()} isGroupStart isStreaming={false} />);

    const bubble = screen.getByText('Olá');
    expect(bubble.className).toContain('hover:-translate-y-px');

    const actions = container.querySelector('.group\\/message > div:last-child');
    expect(actions?.className).toContain('group-hover/message:translate-y-0');
  });

  it('removes message transforms when motion is reduced', () => {
    setReducedMotion(true);
    const { container } = render(<MessageItem message={userMessage()} isGroupStart isStreaming={false} />);

    expect(screen.getByText('Olá').className).not.toContain('translate');
    const actions = container.querySelector('.group\\/message > div:last-child');
    expect(actions?.className).not.toContain('translate');
  });

  it('uses the capsule hover on citation chips instead of the old lift', () => {
    const chip = () =>
      screen.getByRole('button', { name: /site1\.com/ });

    setReducedMotion(false);
    const { unmount } = render(
      <CitationChips
        citations={[
          { id: 'c-1', title: 'Fonte 1', url: 'https://site1.com/a', siteName: 'site1.com' },
        ]}
      />,
    );
    expect(chip().className).toContain('ui-chat-source-chip');
    expect(chip().className).not.toContain('hover:-translate-y-px');
    unmount();

    setReducedMotion(true);
    render(
      <CitationChips
        citations={[
          { id: 'c-1', title: 'Fonte 1', url: 'https://site1.com/a', siteName: 'site1.com' },
        ]}
      />,
    );
    expect(chip().className).not.toContain('translate');
  });

  it('gives welcome suggestion cards motion only when it is allowed', () => {
    setReducedMotion(false);
    const { unmount } = render(<WelcomeScreen />);
    const card = screen.getByRole('button', { name: /Pesquisar na web/ });
    const iconTile = card.firstElementChild;
    // The card lift is CSS (`.agent-lift`); the icon tile scale is the
    // CSS-assertable part of the same hover feedback.
    expect(card.className).toContain('agent-lift');
    expect(card.className).toContain('agent-reveal');
    expect(card.style.animationDelay).not.toBe('');
    expect(iconTile?.className).toContain('group-hover:scale-105');
    unmount();

    setReducedMotion(true);
    render(<WelcomeScreen />);
    const reducedCard = screen.getByRole('button', { name: /Pesquisar na web/ });
    const reducedTile = reducedCard.firstElementChild;
    expect(reducedCard.className).not.toContain('agent-lift');
    expect(reducedCard.style.animationDelay).toBe('');
    expect(reducedTile?.className).not.toContain('group-hover:scale-105');
  });
});
