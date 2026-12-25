// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { FileDiff, Files, PanelRight } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function rect(top: number, height: number, left: number, right: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right,
    bottom: top + height,
    width: right - left,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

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

  it('drops the bottom hairline when hairline is false', () => {
    render(
      <RightPanelHeader hairline={false} data-testid="header">
        <span>Painel</span>
      </RightPanelHeader>,
    );

    const header = screen.getByTestId('header');
    expect(header.className).toContain('ui-panel-header-flush');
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
    expect(tab.className).toContain('h-8');
    expect(tab.className).toContain('rounded-lg');
    expect(tab.className).toContain('px-2.5');
    expect(tab.className).toContain('text-[12px]');
    expect(tab.className).not.toContain('rounded-xl');
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(tab.getAttribute('data-state')).toBe('active');
    expect(tab.getAttribute('title')).toBe('Arquivos');
    expect(screen.getByText('3')).toBeTruthy();

    rerender(<RightPanelTab icon={FileDiff} label="Alterações" compact />);
    const compact = screen.getByRole('tab', { name: 'Alterações' });
    expect(compact.textContent).toBe('');
    expect(compact.className).toContain('px-2');
    expect(compact.className).not.toContain('px-2.5');
    expect(compact.getAttribute('aria-selected')).toBe('false');
  });

  it('renders the transparent tab strip and the sliding indicator', () => {
    render(
      <RightPanelTabStrip activeKey="files" role="tablist" aria-label="Conteúdo do painel">
        <RightPanelTab icon={Files} label="Arquivos" selected />
        <RightPanelTab icon={FileDiff} label="Alterações" />
      </RightPanelTabStrip>,
    );

    const track = screen.getByRole('tablist', { name: 'Conteúdo do painel' });
    expect(track.className).toContain('ui-panel-tabs');
    expect(track.className).toContain('h-10');
    expect(track.className).not.toContain('bg-surface-hover');
    expect(track.className).not.toContain('bg-linear-to-b');
    expect(track.className).not.toContain('ring-1');
    expect(track.className).not.toContain('p-1');
    expect(track.className).not.toContain('rounded-2xl');
    const indicator = track.querySelector('[data-panel-tab-indicator]');
    expect(indicator).not.toBeNull();
    expect(indicator?.getAttribute('aria-hidden')).toBe('true');
    expect(indicator?.className).toContain('ui-tabs-indicator');
  });

  it('forwards an external trackRef alongside the sortable containerRef', () => {
    const externalTrackRef = createRef<HTMLDivElement>();
    const containerRef = createRef<HTMLDivElement>();
    render(
      <RightPanelTabStrip
        activeKey="files"
        containerRef={containerRef}
        trackRef={externalTrackRef}
        role="tablist"
        aria-label="Conteúdo do painel"
      >
        <RightPanelTab icon={Files} label="Arquivos" selected />
      </RightPanelTabStrip>,
    );

    const track = screen.getByRole('tablist', { name: 'Conteúdo do painel' });
    expect(externalTrackRef.current).toBe(track);
    expect(containerRef.current).toBe(track);
  });

  it('keeps the indicator sized to the active tab when layout/order changes or a tab resizes', async () => {
    let activeRect: [number, number] = [8, 88];
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.getAttribute('role') === 'tablist') return rect(0, 40, 0, 400);
      if (this.getAttribute('data-panel-tab-indicator') !== null) return rect(0, 0, 0, 0);
      if (this.getAttribute('role') === 'tab') {
        const label = this.textContent?.trim() ?? '';
        if (label === 'Arquivos') return rect(0, 32, activeRect[0], activeRect[1]);
        if (label === 'Alterações') return rect(0, 32, 96, 192);
      }
      return rect(0, 0, 0, 0);
    });
    const callbacks: ResizeObserverCallback[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          callbacks.push(callback);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );

    const { rerender } = render(
      <RightPanelTabStrip
        activeKey="files"
        layoutKey="Arquivos|Alterações"
        role="tablist"
        aria-label="Conteúdo do painel"
      >
        <RightPanelTab icon={Files} label="Arquivos" selected />
        <RightPanelTab icon={FileDiff} label="Alterações" />
      </RightPanelTabStrip>,
    );
    const strip = screen.getByRole('tablist', { name: 'Conteúdo do painel' });
    const indicator = strip.querySelector<HTMLElement>('[data-panel-tab-indicator]');
    expect(indicator?.style.width).toBe('80px');
    expect(indicator?.style.height).toBe('32px');
    expect(indicator?.style.transform).toMatch(/translate3d\(8px, 0px, 0(?:px)?\)/);

    // Same active key, new order/layout: the tab moved, so the indicator follows it.
    activeRect = [104, 184];
    rerender(
      <RightPanelTabStrip
        activeKey="files"
        layoutKey="Alterações|Arquivos"
        role="tablist"
        aria-label="Conteúdo do painel"
      >
        <RightPanelTab icon={Files} label="Arquivos" selected />
        <RightPanelTab icon={FileDiff} label="Alterações" />
      </RightPanelTabStrip>,
    );
    await waitFor(() =>
      expect(indicator?.style.transform).toMatch(/translate3d\(104px, 0px, 0(?:px)?\)/),
    );
    expect(indicator?.style.width).toBe('80px');

    // A tab resize (panel resize/compact switch) re-measures the active geometry.
    activeRect = [104, 144];
    act(() => {
      callbacks.forEach((callback) => callback([], {} as ResizeObserver));
    });
    await waitFor(() => expect(indicator?.style.width).toBe('40px'));
    expect(indicator?.style.transform).toMatch(/translate3d\(104px, 0px, 0(?:px)?\)/);
  });

  it('measures layout geometry instead of dragged/scaled visual rects during drag and FLIP', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.getAttribute('role') === 'tablist') return rect(0, 40, 0, 400);
      if (this.getAttribute('data-panel-tab-indicator') !== null) return rect(0, 0, 0, 0);
      if (this.getAttribute('role') === 'tab') {
        const label = this.textContent?.trim() ?? '';
        // Visual box shifted/slightly scaled as during drag translate + lift/FLIP.
        if (label === 'Arquivos') return rect(0, 33, 148, 230.5);
        if (label === 'Alterações') return rect(0, 32, 96, 192);
      }
      return rect(0, 0, 0, 0);
    });
    const callbacks: ResizeObserverCallback[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          callbacks.push(callback);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );

    render(
      <RightPanelTabStrip
        activeKey="files"
        layoutKey="Alterações|Arquivos"
        role="tablist"
        aria-label="Conteúdo do painel"
      >
        <RightPanelTab icon={Files} label="Arquivos" selected />
        <RightPanelTab icon={FileDiff} label="Alterações" />
      </RightPanelTabStrip>,
    );
    const strip = screen.getByRole('tablist', { name: 'Conteúdo do painel' });
    const active = screen.getByRole('tab', { name: 'Arquivos' });
    const indicator = strip.querySelector<HTMLElement>('[data-panel-tab-indicator]');
    // jsdom has no layout offsets yet: falls back to the (transformed) visual box.
    expect(indicator?.style.width).toBe('82.5px');

    Object.defineProperties(active, {
      offsetParent: { configurable: true, value: strip },
      offsetLeft: { configurable: true, value: 104 },
      offsetTop: { configurable: true, value: 4 },
      offsetWidth: { configurable: true, value: 80 },
      offsetHeight: { configurable: true, value: 32 },
    });
    act(() => {
      callbacks.forEach((callback) => callback([], {} as ResizeObserver));
    });

    await waitFor(() => expect(indicator?.style.width).toBe('80px'));
    expect(indicator?.style.height).toBe('32px');
    expect(indicator?.style.transform).toMatch(/translate3d\(104px, 4px, 0(?:px)?\)/);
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

  it('drops the framed surface when framed is false', () => {
    render(
      <RightPanelEmptyState
        icon={FileDiff}
        title="Sem terminais"
        description="Abra um terminal para começar"
        framed={false}
        action={<button type="button">Abrir</button>}
      />,
    );

    const title = screen.getByText('Sem terminais');
    expect(title.parentElement?.className).not.toContain('ui-info-card');
    expect(title.parentElement?.className).not.toContain('bg-surface/80');
    expect(title.parentElement?.className).not.toContain('rounded-2xl');
    expect(screen.getByRole('button', { name: 'Abrir' })).toBeTruthy();
  });

  it('renders a tokenized content well for the upcoming tab migrations', () => {
    render(<RightPanelSection aria-label="Resumo">Conteúdo</RightPanelSection>);

    const section = screen.getByRole('region', { name: 'Resumo' });
    expect(section.className).toContain('ui-info-card');
    expect(section.className).toContain('rounded-2xl');
  });
});
