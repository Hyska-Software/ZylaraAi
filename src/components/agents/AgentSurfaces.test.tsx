// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { Coins, Sparkles } from 'lucide-react';

import {
  AgentAmbientBackdrop,
  AgentEmptyState,
  AgentIconTile,
  AgentSection,
  AgentSkeleton,
  AgentStatTile,
  AgentSurface,
  AgentTab,
} from './AgentSurfaces';
import { Tabs, TabsList } from '@/components/ui';

afterEach(() => cleanup());

describe('AgentSurfaces', () => {
  it('renders the decorative ambient backdrop', () => {
    const { container } = render(<AgentAmbientBackdrop className="extra" />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.className).toContain('pointer-events-none');
    expect(root.className).toContain('extra');
    expect(root.querySelector('.agent-ambient')).not.toBeNull();
    expect(root.querySelector('.agent-grid')).not.toBeNull();
    expect(root.querySelector('.agent-blob-a')).not.toBeNull();
    expect(root.querySelector('.agent-blob-b')).not.toBeNull();
  });

  it('marks icon tiles decorative and applies the tone', () => {
    const { container } = render(
      <AgentIconTile icon={Sparkles} tone="success" size="lg" />,
    );
    const tile = container.firstElementChild as HTMLElement;
    expect(tile.getAttribute('aria-hidden')).toBe('true');
    expect(tile.className).toContain('bg-success-soft');
    expect(tile.className).toContain('size-10');
  });

  it('frames surfaces with the agent-frame utilities and reveal delay', () => {
    const { container } = render(
      <AgentSurface accent delay={120} className="custom">
        content
      </AgentSurface>,
    );
    const surface = container.firstElementChild as HTMLElement;
    expect(surface.className).toContain('agent-frame');
    expect(surface.className).toContain('agent-frame-strong');
    expect(surface.className).toContain('agent-reveal');
    expect(surface.className).toContain('custom');
    expect(surface.style.animationDelay).toBe('120ms');
    expect(screen.getByText('content')).toBeTruthy();
  });

  it('renders a titled section with heading id, action and divider content', () => {
    const { container } = render(
      <AgentSection
        title="Identity"
        description="Who the agent is"
        icon={Sparkles}
        titleId="identity-heading"
        action={<span>action</span>}
        tone="neutral"
      >
        <p>body</p>
      </AgentSection>,
    );
    const heading = screen.getByRole('heading', { name: 'Identity' });
    expect(heading.id).toBe('identity-heading');
    expect(screen.getByText('Who the agent is')).toBeTruthy();
    expect(screen.getByText('action')).toBeTruthy();
    const body = screen.getByText('body').parentElement as HTMLElement;
    expect(body.className).toContain('border-t');
    expect(container.querySelector('.agent-frame')).not.toBeNull();
  });

  it('keeps the tab accessible name equal to the label while the icon stays decorative', () => {
    render(
      <Tabs defaultValue="overview">
        <TabsList aria-label="Sections">
          <AgentTab value="overview" icon={Sparkles}>
            Overview
          </AgentTab>
          <AgentTab value="settings">Settings</AgentTab>
        </TabsList>
      </Tabs>,
    );
    const tab = screen.getByRole('tab', { name: 'Overview' });
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(tab.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Settings' }).getAttribute('aria-selected')).toBe(
      'false',
    );
  });

  it('renders empty states, skeletons and stat tiles', () => {
    const { container } = render(
      <>
        <AgentEmptyState icon={Sparkles}>Nothing here</AgentEmptyState>
        <AgentSkeleton rows={2} />
        <AgentStatTile
          icon={Coins}
          label="Tokens"
          value="12.3k"
          detail="3 turns"
          tone="success"
          delay={60}
        />
      </>,
    );
    expect(screen.getByText('Nothing here').closest('.agent-frame')).not.toBeNull();
    const skeleton = container.querySelector('.agent-skeleton')?.parentElement as HTMLElement;
    expect(skeleton.getAttribute('aria-hidden')).toBe('true');
    expect(skeleton.children).toHaveLength(2);

    const tile = screen.getByText('Tokens').closest('article') as HTMLElement;
    expect(tile.className).toContain('agent-frame');
    expect(tile.style.animationDelay).toBe('60ms');
    expect(within(tile).getByText('12.3k')).toBeTruthy();
    expect(within(tile).getByText('3 turns')).toBeTruthy();
  });
});
