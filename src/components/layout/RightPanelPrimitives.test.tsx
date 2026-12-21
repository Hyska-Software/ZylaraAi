// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { FileDiff, Files, PanelRight } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { EMPTY_PREFS, usePluginUiPrefs } from '@/lib/plugins/ui/prefs';
import { useUiStore } from '@/lib/store/uiStore';
import {
  RightPanelEmptyState,
  RightPanelFooter,
  RightPanelHeader,
  RightPanelHeading,
  RightPanelIconTile,
  RightPanelSection,
  RightPanelTab,
  RightPanelTabStrip,
} from './RightPanelPrimitives';

beforeEach(() => {
  usePluginUiPrefs.setState({ ...EMPTY_PREFS });
  useUiStore.setState({ layoutMode: 'code' });
});

afterEach(() => cleanup());

describe('RightPanelHeader / RightPanelFooter', () => {
  it('renders the shared hairline chrome and optional corner/drag affordances', () => {
    render(
      <RightPanelHeader reserveChrome draggable data-testid="header">
        <span>Painel</span>
      </RightPanelHeader>,
    );

    const header = screen.getByTestId('header');
    expect(header.tagName).toBe('HEADER');
    expect(header.className).toContain('ui-panel-header');
    expect(header.className).toContain('pr-[100px]');
    expect(header.className).toContain('select-none');
    expect(header.getAttribute('data-tauri-drag-region')).toBe('true');
  });

  it('renders the footer hairline with its content', () => {
    render(
      <RightPanelFooter>
        <span>3 itens</span>
      </RightPanelFooter>,
    );

    const footer = screen.getByText('3 itens').closest('footer');
    expect(footer?.className).toContain('ui-panel-footer');
  });
});

describe('RightPanelIconTile / RightPanelHeading', () => {
  it('renders a tonal tile and a heading with badge and actions', () => {
    const { container } = render(<RightPanelIconTile icon={Files} tone="accent" />);
    const tile = container.firstElementChild as HTMLElement;
    expect(tile.className).toContain('ring-1');
    expect(tile.className).toContain('bg-accent-soft');

    render(
      <RightPanelHeading
        icon={PanelRight}
        tone="accent"
        title="Artefatos"
        badge={<span data-testid="badge">2</span>}
        actions={<button type="button">Fechar</button>}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Artefatos' })).toBeTruthy();
    expect(screen.getByTestId('badge').textContent).toBe('2');
    expect(screen.getByRole('button', { name: 'Fechar' })).toBeTruthy();
  });
});

describe('RightPanelTab / RightPanelTabStrip', () => {
  it('renders a shared 32px tab trigger with active data-state and compact labels', () => {
    const { rerender } = render(
      <RightPanelTab icon={Files} label="Arquivos" selected badge={<span>3</span>} />,
    );

    const tab = screen.getByRole('tab', { name: 'Arquivos' });
    expect(tab.className).toContain('ui-tab-trigger');
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(tab.getAttribute('data-state')).toBe('active');
    expect(tab.getAttribute('title')).toBe('Arquivos');
    expect(screen.getByText('3')).toBeTruthy();

    rerender(<RightPanelTab icon={FileDiff} label="Alterações" compact />);
    const compact = screen.getByRole('tab', { name: 'Alterações' });
    expect(compact.textContent).toBe('');
    expect(compact.className).toContain('px-2');
    expect(compact.getAttribute('aria-selected')).toBe('false');
  });

  it('renders the neutral capsule track and the sliding indicator', () => {
    render(
      <RightPanelTabStrip activeKey="files" role="tablist" aria-label="Conteúdo do painel">
        <RightPanelTab icon={Files} label="Arquivos" selected />
        <RightPanelTab icon={FileDiff} label="Alterações" />
      </RightPanelTabStrip>,
    );

    const track = screen.getByRole('tablist', { name: 'Conteúdo do painel' });
    expect(track.className).toContain('ui-panel-tabs');
    expect(track.className).toContain('bg-surface-hover/64');
    const indicator = track.querySelector('[data-panel-tab-indicator]');
    expect(indicator).not.toBeNull();
    expect(indicator?.getAttribute('aria-hidden')).toBe('true');
    expect(indicator?.className).toContain('ui-tabs-indicator');
  });

  it('preserves the code.tab.strip plugin recipe classes and variant', () => {
    usePluginUiPrefs.setState({
      ...EMPTY_PREFS,
      variants: { 'code.tab.strip:code': 'builtin:segmented' },
    });
    render(
      <RightPanelTabStrip
        activeKey="files"
        recipeComponent="code.tab.strip"
        role="tablist"
        aria-label="Conteúdo do painel"
      >
        <RightPanelTab icon={Files} label="Arquivos" selected />
      </RightPanelTabStrip>,
    );

    const track = screen.getByRole('tablist', { name: 'Conteúdo do painel' });
    expect(track.getAttribute('data-variant')).toBe('segmented');
    expect(track.className).toContain('ui-panel-tabs');
    expect(track.className).toContain('bg-surface');
    expect(track.className).toContain('p-1');
  });
});

describe('RightPanelEmptyState / RightPanelSection', () => {
  it('uses the framed info card and supports danger alerts with actions', () => {
    render(
      <RightPanelEmptyState
        icon={FileDiff}
        title="Falhou"
        description="Tente novamente"
        tone="danger"
        role="alert"
        action={<button type="button">Tentar de novo</button>}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('ui-info-card');
    expect(alert.textContent).toContain('Falhou');
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy();
  });

  it('renders a tokenized content well for the upcoming tab migrations', () => {
    render(<RightPanelSection aria-label="Resumo">Conteúdo</RightPanelSection>);

    const section = screen.getByRole('region', { name: 'Resumo' });
    expect(section.className).toContain('ui-info-card');
    expect(section.className).toContain('rounded-2xl');
  });
});
