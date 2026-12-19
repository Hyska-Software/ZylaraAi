// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Button, buttonSizes, buttonVariants } from './button';
import { IconButton } from './icon-button';

afterEach(() => cleanup());

describe('button design system', () => {
  it('uses a restrained accent blend for the primary action', () => {
    expect(buttonVariants.primary).toContain('bg-button-primary');
    expect(buttonVariants.primary).toContain('hover:bg-button-primary-hover');
    expect(buttonVariants.primary).toContain('active:bg-button-primary-active');
    expect(buttonVariants.primary).not.toContain('bg-accent ');
  });

  it('keeps the semantic variants visually distinct and token-based', () => {
    expect(buttonVariants.secondary).toContain('bg-surface-hover');
    expect(buttonVariants.ghost).toContain('text-foreground-muted');
    expect(buttonVariants.subtle).toContain('bg-accent-soft');
    expect(buttonVariants.danger).toContain('bg-danger');
    expect(buttonVariants.outline).toContain('text-foreground');

    const variants = Object.values(buttonVariants);
    expect(new Set(variants).size).toBe(variants.length);
  });

  it('preserves the compact button heights', () => {
    expect(buttonSizes.sm).toContain('h-8');
    expect(buttonSizes.sm).toContain('rounded-lg');
    expect(buttonSizes.md).toContain('h-9');
    expect(buttonSizes.md).toContain('rounded-xl');
    expect(buttonSizes.icon).toContain('size-9');
    expect(buttonSizes['icon-sm']).toContain('size-8');
  });

  it('keeps the default button neutral and preserves native button behavior', () => {
    render(<Button>Continue</Button>);

    const button = screen.getByRole('button', { name: 'Continue' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.className).toContain('bg-surface-hover');
  });

  it('marks a loading button busy and disables repeated activation', () => {
    render(<Button loading>Save changes</Button>);

    const button = screen.getByRole('button', { name: 'Save changes' });
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
  });

  it('gives icon buttons a required accessible name and a visible pressed state', () => {
    render(
      <IconButton label="Pin item" active>
        <svg aria-hidden="true" />
      </IconButton>,
    );

    const button = screen.getByRole('button', { name: 'Pin item' });
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.className).toContain('bg-accent-soft');
    expect(button.className).toContain('text-accent');
    expect(button.className).toContain('active:bg-accent-soft');
  });

  it('keeps loading icon buttons busy and disabled', () => {
    render(
      <IconButton label="Refresh" loading>
        <svg aria-hidden="true" />
      </IconButton>,
    );

    const button = screen.getByRole('button', { name: 'Refresh' });
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
  });
});
