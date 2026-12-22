// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Button, buttonSizes, buttonVariants } from './button';
import { IconButton } from './icon-button';

afterEach(() => cleanup());

describe('button design system', () => {
  it('uses the token-derived gradient treatment for the primary action', () => {
    expect(buttonVariants.primary).toContain('ui-btn-primary');
    expect(buttonVariants.primary).toContain('text-accent-foreground');
    expect(buttonVariants.primary).not.toContain('bg-linear-to-br');
  });

  it('keeps the semantic variants visually distinct and token-based', () => {
    expect(buttonVariants.secondary).toContain('ui-btn-capsule');
    expect(buttonVariants.secondary).toContain('text-foreground-muted');
    expect(buttonVariants.ghost).toContain('ui-btn-capsule-hover');
    expect(buttonVariants.ghost).toContain('text-foreground-muted');
    expect(buttonVariants.ghost).not.toContain('ui-btn-motion');
    expect(buttonVariants.subtle).toContain('bg-accent-soft');
    expect(buttonVariants.danger).toContain('bg-danger');
    expect(buttonVariants.outline).toContain('ui-btn-capsule-hover');
    expect(buttonVariants.outline).toContain('text-foreground');

    const variants = Object.values(buttonVariants);
    expect(new Set(variants).size).toBe(variants.length);
  });

  it('preserves the compact button heights with capsule radii', () => {
    expect(buttonSizes.sm).toContain('h-8');
    expect(buttonSizes.sm).toContain('rounded-2xl');
    expect(buttonSizes.md).toContain('h-9');
    expect(buttonSizes.md).toContain('rounded-2xl');
    expect(buttonSizes.icon).toContain('size-9');
    expect(buttonSizes.icon).toContain('rounded-2xl');
    expect(buttonSizes['icon-sm']).toContain('size-8');
    expect(buttonSizes['icon-sm']).toContain('rounded-2xl');
  });

  it('uses the neutral context capsule as the default button and preserves native behavior', () => {
    render(<Button>Continue</Button>);

    const button = screen.getByRole('button', { name: 'Continue' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.className).toContain('ui-btn-capsule');
    expect(button.className).toContain('rounded-2xl');
  });

  it('defaults icon buttons to the capsule and keeps ghost available', () => {
    render(
      <>
        <IconButton label="Refresh">
          <svg aria-hidden="true" />
        </IconButton>
        <IconButton label="Quiet" variant="ghost">
          <svg aria-hidden="true" />
        </IconButton>
      </>,
    );

    const refresh = screen.getByRole('button', { name: 'Refresh' });
    expect(refresh.classList.contains('ui-btn-capsule')).toBe(true);
    expect(refresh.className).toContain('rounded-2xl');
    const quiet = screen.getByRole('button', { name: 'Quiet' });
    expect(quiet.classList.contains('ui-btn-capsule')).toBe(false);
    expect(quiet.classList.contains('ui-btn-capsule-hover')).toBe(true);
    expect(quiet.className).not.toContain('ui-btn-motion');
  });

  it('gives background-less buttons the capsule hover treatment with a subtle motion', () => {
    render(
      <>
        <Button variant="ghost">Cancel</Button>
        <Button variant="outline">Details</Button>
      </>,
    );

    const ghost = screen.getByRole('button', { name: 'Cancel' });
    expect(ghost.classList.contains('ui-btn-capsule')).toBe(false);
    expect(ghost.classList.contains('ui-btn-capsule-hover')).toBe(true);
    const outline = screen.getByRole('button', { name: 'Details' });
    expect(outline.classList.contains('ui-btn-capsule-hover')).toBe(true);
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
