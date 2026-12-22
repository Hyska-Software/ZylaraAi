// @vitest-environment jsdom
import * as React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';
import { SegmentedControl } from './segmented-control';

function rect(x: number, y: number, width: number, height: number): DOMRect {
  return {
    x,
    y,
    width,
    height,
    top: y,
    left: x,
    right: x + width,
    bottom: y + height,
    toJSON: () => ({}),
  } as DOMRect;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Demo() {
  return (
    <Tabs defaultValue="overview">
      <TabsList aria-label="Sections">
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="settings">Settings</TabsTrigger>
        <TabsTrigger value="advanced">Advanced</TabsTrigger>
      </TabsList>
      <TabsContent value="overview">Overview panel</TabsContent>
      <TabsContent value="settings">Settings panel</TabsContent>
      <TabsContent value="advanced">Advanced panel</TabsContent>
    </Tabs>
  );
}

describe('Tabs motion', () => {
  it('slides the indicator to the active tab and enters the panel from the swap direction', async () => {
    const tabRects: Record<string, DOMRect> = {
      Overview: rect(4, 4, 86, 32),
      Settings: rect(96, 4, 80, 32),
      Advanced: rect(182, 4, 92, 32),
    };
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'tablist') return rect(0, 0, 280, 40);
      if (this.getAttribute('data-tabs-indicator') !== null) return rect(0, 0, 0, 0);
      if (this.getAttribute('role') === 'tab' && this.getAttribute('data-state') === 'active') {
        return tabRects[this.textContent?.trim() ?? ''] ?? rect(0, 0, 0, 0);
      }
      return rect(0, 0, 0, 0);
    });

    const user = userEvent.setup();
    render(<Demo />);

    const list = screen.getByRole('tablist', { name: 'Sections' });
    const indicator = list.querySelector<HTMLElement>('[data-tabs-indicator]');
    expect(indicator).toBeTruthy();
    expect(indicator?.getAttribute('aria-hidden')).toBe('true');
    expect(indicator?.className).toContain('ui-tabs-indicator');
    expect(list.className).toContain('relative');
    expect(list.className).toContain('ui-tabs-list');
    expect(list.className).toContain('bg-surface-hover/64');
    expect(list.className).toContain('ring-border/80');
    expect(list.getAttribute('data-orientation')).toBe('horizontal');

    const overviewTab = screen.getByRole('tab', { name: 'Overview' });
    expect(overviewTab.className).toContain('ui-tab-trigger-animated');
    expect(overviewTab.className).toContain('ui-tab-trigger');
    expect(screen.getByText('Overview panel').className).toContain('ui-tab-panel');
    expect(screen.getByText('Overview panel').getAttribute('data-tab-direction')).toBe('none');

    await waitFor(() => {
      expect(indicator?.style.width).toBe('86px');
      expect(indicator?.style.transform).toMatch(/translate3d\(4px, 4px, 0(?:px)?\)/);
    });

    await user.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(await screen.findByText('Settings panel')).toBeTruthy();
    expect(screen.getByText('Settings panel').getAttribute('data-tab-direction')).toBe('right');
    expect(screen.getByRole('tab', { name: 'Settings' }).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => {
      expect(indicator?.style.width).toBe('80px');
      expect(indicator?.style.transform).toMatch(/translate3d\(96px, 4px, 0(?:px)?\)/);
    });

    await user.click(screen.getByRole('tab', { name: 'Advanced' }));
    expect((await screen.findByText('Advanced panel')).getAttribute('data-tab-direction')).toBe('right');
    await user.click(screen.getByRole('tab', { name: 'Overview' }));
    expect((await screen.findByText('Overview panel')).getAttribute('data-tab-direction')).toBe('left');
    await waitFor(() => {
      expect(indicator?.style.transform).toMatch(/translate3d\(4px, 4px, 0(?:px)?\)/);
    });
  });

  it('marks vertical tab lists for orientation-aware separators', () => {
    render(
      <Tabs defaultValue="a" orientation="vertical">
        <TabsList aria-label="Vertical sections">
          <TabsTrigger value="a">A</TabsTrigger>
          <TabsTrigger value="b">B</TabsTrigger>
        </TabsList>
        <TabsContent value="a">Panel A</TabsContent>
        <TabsContent value="b">Panel B</TabsContent>
      </Tabs>,
    );
    const list = screen.getByRole('tablist', { name: 'Vertical sections' });
    expect(list.getAttribute('data-orientation')).toBe('vertical');
    expect(list.className).toContain('ui-tabs-list');
    expect(screen.getByRole('tab', { name: 'A' }).className).toContain('ui-tab-trigger-animated');
  });

  it('omits the sliding pill for the sidebar variant and keeps the accessible trigger', async () => {
    const user = userEvent.setup();
    render(
      <Tabs defaultValue="general">
        <TabsList variant="sidebar" aria-label="Settings">
          <TabsTrigger value="general" variant="sidebar">
            General
          </TabsTrigger>
          <TabsTrigger value="about" variant="sidebar">
            About
          </TabsTrigger>
        </TabsList>
        <TabsContent value="general">General panel</TabsContent>
      </Tabs>,
    );

    const list = screen.getByRole('tablist', { name: 'Settings' });
    expect(list.querySelector('[data-tabs-indicator]')).toBeNull();
    const tab = screen.getByRole('tab', { name: 'General' });
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(tab.className).toContain('ui-tab-trigger-sidebar');
    expect(tab.className).toContain('ui-sidebar-row');
    expect(tab.className).toContain('ui-nav-active');

    const about = screen.getByRole('tab', { name: 'About' });
    expect(about.className).toContain('ui-sidebar-row');
    expect(about.className).not.toContain('ui-nav-active');

    await user.click(about);
    expect(about.getAttribute('aria-selected')).toBe('true');
    expect(about.className).toContain('ui-nav-active');
    expect(tab.className).not.toContain('ui-nav-active');
  });

  it('styles icon-only rail tabs with the context surface and no sliding pill', async () => {
    const user = userEvent.setup();
    render(
      <Tabs defaultValue="files">
        <TabsList variant="rail" aria-label="Rail panels">
          <TabsTrigger value="files" variant="rail" aria-label="Files">
            <svg aria-hidden="true" />
          </TabsTrigger>
          <TabsTrigger value="search" variant="rail" aria-label="Search">
            <svg aria-hidden="true" />
          </TabsTrigger>
        </TabsList>
        <TabsContent value="files">Files panel</TabsContent>
        <TabsContent value="search">Search panel</TabsContent>
      </Tabs>,
    );

    const list = screen.getByRole('tablist', { name: 'Rail panels' });
    expect(list.className).toContain('flex-col');
    expect(list.className).not.toContain('bg-background');
    expect(list.querySelector('[data-tabs-indicator]')).toBeNull();

    const files = screen.getByRole('tab', { name: 'Files' });
    expect(files.getAttribute('data-tab-variant')).toBe('rail');
    expect(files.className).toContain('ui-rail-item');
    expect(files.className).toContain('size-9');
    expect(files.className).not.toContain('ui-tab-trigger-animated');
    expect(files.getAttribute('data-state')).toBe('active');
    expect(files.querySelector('svg')).toBeTruthy();

    const search = screen.getByRole('tab', { name: 'Search' });
    expect(search.className).toContain('ui-rail-item');
    expect(search.getAttribute('data-state')).toBe('inactive');

    await user.click(search);
    expect(search.getAttribute('data-state')).toBe('active');
    expect(files.getAttribute('data-state')).toBe('inactive');
    expect(await screen.findByText('Search panel')).toBeTruthy();
  });

  it('also derives direction for controlled value changes triggered outside the list', async () => {
    function ControlledDemo() {
      const [value, setValue] = React.useState('one');
      return (
        <>
          <button type="button" onClick={() => setValue('three')}>
            Jump to three
          </button>
          <Tabs value={value} onValueChange={setValue}>
            <TabsList aria-label="Controlled">
              <TabsTrigger value="one">One</TabsTrigger>
              <TabsTrigger value="two">Two</TabsTrigger>
              <TabsTrigger value="three">Three</TabsTrigger>
            </TabsList>
            <TabsContent value="one">One panel</TabsContent>
            <TabsContent value="two">Two panel</TabsContent>
            <TabsContent value="three">Three panel</TabsContent>
          </Tabs>
        </>
      );
    }

    const user = userEvent.setup();
    render(<ControlledDemo />);
    await user.click(screen.getByRole('button', { name: 'Jump to three' }));
    const panel = await screen.findByText('Three panel');
    await waitFor(() => expect(panel.getAttribute('data-tab-direction')).toBe('right'));
  });
});

describe('SegmentedControl motion', () => {
  function SegmentedDemo() {
    const [value, setValue] = React.useState('alpha');
    return (
      <SegmentedControl
        ariaLabel="Mode"
        value={value}
        onChange={setValue}
        options={[
          { value: 'alpha', label: 'Alpha' },
          { value: 'beta', label: 'Beta' },
          { value: 'gamma', label: 'Gamma' },
        ]}
      />
    );
  }

  it('renders one sliding raised indicator and moves it with the checked option', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'radiogroup') return rect(0, 0, 240, 34);
      if (this.getAttribute('role') === 'radio' && this.getAttribute('data-state') === 'checked') {
        const label = this.textContent?.trim() ?? '';
        if (label.includes('Alpha')) return rect(4, 3, 72, 28);
        if (label.includes('Beta')) return rect(80, 3, 72, 28);
        return rect(156, 3, 72, 28);
      }
      return rect(0, 0, 0, 0);
    });

    const user = userEvent.setup();
    const { container } = render(<SegmentedDemo />);

    const group = screen.getByRole('radiogroup', { name: 'Mode' });
    const indicator = container.querySelector<HTMLElement>('[data-segmented-indicator]');
    expect(indicator).toBeTruthy();
    expect(indicator?.getAttribute('aria-hidden')).toBe('true');
    expect(indicator?.className).toContain('ui-segmented-indicator');
    expect(group.className).toContain('relative');
    expect(group.querySelectorAll('[data-segmented-indicator]')).toHaveLength(1);

    await waitFor(() => {
      expect(indicator?.style.width).toBe('72px');
      expect(indicator?.style.transform).toMatch(/translate3d\(4px, 3px, 0(?:px)?\)/);
    });

    await user.click(screen.getByRole('radio', { name: 'Beta' }));
    await waitFor(() => {
      expect(indicator?.style.transform).toMatch(/translate3d\(80px, 3px, 0(?:px)?\)/);
    });
    expect(screen.getByRole('radio', { name: 'Beta' }).getAttribute('data-state')).toBe('checked');
    expect(screen.getByRole('radio', { name: 'Alpha' }).getAttribute('data-state')).toBe('unchecked');
    // The item remains the checked radio; the indicator is purely decorative.
    expect(screen.getByRole('radio', { name: 'Beta' }).className).toContain('ui-segmented-item');
  });
});
